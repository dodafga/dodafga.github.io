// supabase/functions/drive-token/index.ts
// ------------------------------------------------------------------
// Google Drive 憑證保管與 access_token 換發（Token Manager）
//
// 架構：
//   GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET / GOOGLE_REFRESH_TOKEN
//   只存在 Supabase secrets（伺服器端），永不進前端。
//   前端只帶本來就公開的 publishable key，向本函式要短效 access_token。
//
// 換發流程（每次呼叫 Google API 前都經過 getAccessToken）：
//   1. 記憶體快取 access_token + expires_at
//   2. 提前 90 秒視為即將過期（規格建議 60~120 秒）
//   3. 併發鎖（single-flight）：同時湧入的請求共用同一個刷新 Promise
//   4. grant_type=refresh_token 換新 token；若 Google 回傳新 refresh_token 則更新執行期變數
//   5. Drive API 回 401 → 清快取、強制刷新一次、重試該次呼叫（最多 1 次）
//      invalid_grant / invalid_client → 立即停止重試，記錄告警，回傳明確狀態
//
// 防呆：
//   - 所有 fetch 皆有 8 秒逾時（AbortController）
//   - 網路瞬斷 / 5xx / 429 做短暫指數退避重試；invalid_grant 絕不重試
//   - 日誌脫敏：access_token / refresh_token / client_secret / Authorization 一律不輸出
//   - 環境變數一律 trim()
// ------------------------------------------------------------------

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
};

const DRIVE_SCOPES = [
  "https://www.googleapis.com/auth/drive.file",
  "https://www.googleapis.com/auth/drive",
];

const SKEW_MS = 90_000;      // 提前 90 秒視為即將過期
const TIMEOUT_MS = 8_000;    // 單次 fetch 逾時
const MAX_NET_RETRY = 2;     // 網路 / 5xx / 429 重試次數

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body, null, 2), {
    status,
    headers: { ...CORS, "Content-Type": "application/json; charset=utf-8" },
  });
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

/* ================= 日誌脫敏 ================= */
const SECRET_RE = /token|secret|authorization|apikey|api_key|password|credential/i;

function redact(v: unknown, depth = 0): unknown {
  if (depth > 4) return "[deep]";
  if (v === null || v === undefined) return v;
  if (typeof v === "string") return v.length > 200 ? v.slice(0, 200) + "…" : v;
  if (typeof v !== "object") return v;
  if (Array.isArray(v)) return v.slice(0, 20).map((x) => redact(x, depth + 1));
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(v as Record<string, unknown>)) {
    out[k] = SECRET_RE.test(k) ? "***" : redact((v as any)[k], depth + 1);
  }
  return out;
}

function log(event: string, data: Record<string, unknown> = {}) {
  try {
    console.log(JSON.stringify({ event, ts: new Date().toISOString(), ...(redact(data) as object) }));
  } catch (_) { /* 絕不因日誌失敗而中斷 */ }
}

/* ================= 環境變數 ================= */
function envInfo(name: string) {
  const raw = Deno.env.get(name);
  if (raw === undefined || raw === null) {
    return { name, present: false, rawLen: 0, trimmedLen: 0, hadWhitespace: false, value: "" };
  }
  const trimmed = raw.trim();
  return {
    name,
    present: true,
    rawLen: raw.length,
    trimmedLen: trimmed.length,
    hadWhitespace: raw.length !== trimmed.length,
    value: trimmed,
  };
}

function env(name: string): string {
  const i = envInfo(name);
  if (!i.present || !i.value) throw new Error(`MISSING_ENV:${name}`);
  return i.value;
}

/* ================= 錯誤分類（中文） ================= */
function classify(code: string, desc: string) {
  const c = String(code || "").toLowerCase();
  const d = String(desc || "");
  const dl = d.toLowerCase();

  if (c === "invalid_client") {
    if (/secret/.test(dl)) {
      return {
        zh: "OAuth 用戶端憑證不符：GOOGLE_CLIENT_SECRET 與 GOOGLE_CLIENT_ID 不屬於同一個用戶端，或 Secret 已被重置。請到 Google Cloud Console → API 和服務 → 憑證，重新確認這一組 ID/Secret。",
        hint: "client_secret_mismatch",
      };
    }
    return {
      zh: "OAuth 用戶端不存在：GOOGLE_CLIENT_ID 有誤（或該用戶端已被刪除）。請確認 Client ID 完整且屬於本專案。",
      hint: "client_id_not_found",
    };
  }

  if (c === "invalid_grant") {
    if (/expired|expiry/i.test(dl)) {
      return {
        zh: "Refresh Token 已過期：應用程式若在「測試中（Testing）」模式，Refresh Token 預設 7 天後失效。請重新授權，或把應用程式發布為正式版。",
        hint: "refresh_token_expired",
      };
    }
    if (/revoked/i.test(dl)) {
      return {
        zh: "Refresh Token 已被撤銷：使用者可能在 Google 帳號安全性頁面移除了本應用程式的存取權。請重新授權。",
        hint: "refresh_token_revoked",
      };
    }
    return {
      zh: "Refresh Token 無效（invalid_grant）：可能原因為 (1) 已在 Google 帳號安全性頁面撤銷授權、(2) 同一組憑證在多處同時刷新導致舊 token 失效、(3) 伺服器系統時間偏差過大、(4) 環境變數前後有空白字元。請重新授權取得新的 Refresh Token。",
      hint: "invalid_grant_generic",
    };
  }

  if (c === "access_denied") {
    return {
      zh: "授權被拒絕（access_denied）：若應用程式仍在「測試中（Testing）」模式，只有列在「測試使用者」名單內的 Google 帳號才能完成授權。請到 Google Cloud Console → OAuth 同意畫面 → 測試使用者，把要用的 Gmail 加入名單。",
      hint: "test_user_not_added",
    };
  }

  if (c === "redirect_uri_mismatch") {
    return {
      zh: "重新導向 URI 不符（redirect_uri_mismatch）：程式送出的 redirect_uri 與 Google Cloud Console「已授權的重新導向 URI」不完全一致。請確認通訊協定（https://）、網域、結尾斜線與路徑都相同，且測試與正式網址都要分別登錄。",
      hint: "redirect_uri_mismatch",
    };
  }

  if (c === "invalid_scope" || /scope/i.test(dl)) {
    return {
      zh: "授權範圍不足（invalid_scope）：目前的授權不含 Google Drive 寫入權限。舊權杖不會自動取得新權限，必須重新走一次完整授權流程。",
      hint: "insufficient_scope",
    };
  }

  if (c === "rate_limit_exceeded" || c === "user_rate_limit_exceeded") {
    return {
      zh: "請求過於頻繁（rate limit）：請稍候再試。系統已自動加入指數退避重試。",
      hint: "rate_limit",
    };
  }

  if (c === "unauthorized_client") {
    return {
      zh: "用戶端未獲授權使用此流程（unauthorized_client）：請確認 OAuth 用戶端類型為「網頁應用程式」，且已啟用 Google Drive API。",
      hint: "unauthorized_client",
    };
  }

  return { zh: `Google 授權失敗：${code || "unknown"}${d ? "（" + d.slice(0, 200) + "）" : ""}`, hint: "unknown" };
}

/* ================= Token Manager ================= */
type Tok = {
  access_token: string;
  expires_at: number;
  scope: string;
  email: string;
  obtained_at: number;
};

let CACHE: Tok | null = null;
let INFLIGHT: Promise<Tok> | null = null;
let RUNTIME_REFRESH: string | null = null;   // Google 若輪替 refresh_token，更新執行期變數
let REFRESH_COUNT = 0;
let LAST_REFRESH_AT = 0;
let LAST_ERROR: { code: string; hint: string; at: number } | null = null;

async function fetchT(url: string, init: RequestInit, ms = TIMEOUT_MS): Promise<Response> {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: ac.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function exchangeRaw(): Promise<Tok> {
  const rt = RUNTIME_REFRESH || env("GOOGLE_REFRESH_TOKEN");
  const body = new URLSearchParams({
    client_id: env("GOOGLE_CLIENT_ID"),
    client_secret: env("GOOGLE_CLIENT_SECRET"),
    refresh_token: rt,
    grant_type: "refresh_token",
  });

  let lastErr: any = null;

  for (let attempt = 0; attempt <= MAX_NET_RETRY; attempt++) {
    let r: Response;
    try {
      r = await fetchT("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body,
      });
    } catch (e: any) {
      const isTimeout = e?.name === "AbortError";
      lastErr = new Error(isTimeout ? "NETWORK:TIMEOUT" : "NETWORK:" + String(e?.message || e));
      (lastErr as any).code = isTimeout ? "timeout" : "network";
      (lastErr as any).hint = "network";
      log("token_network_error", { attempt, timeout: isTimeout });
      if (attempt < MAX_NET_RETRY) { await sleep(400 * Math.pow(2, attempt)); continue; }
      throw lastErr;
    }

    const j: any = await r.json().catch(() => ({}));

    if (r.ok && j.access_token) {
      if (j.refresh_token && j.refresh_token !== rt) {
        RUNTIME_REFRESH = j.refresh_token;
        log("refresh_token_rotated", { note: "Google 回傳新的 refresh_token，已更新執行期變數" });
      }
      const ttl = Number(j.expires_in || 3600);
      const tok: Tok = {
        access_token: j.access_token,
        expires_at: Date.now() + ttl * 1000,
        scope: String(j.scope || ""),
        email: "",
        obtained_at: Date.now(),
      };
      REFRESH_COUNT++;
      LAST_REFRESH_AT = Date.now();
      LAST_ERROR = null;
      log("token_refreshed", { expires_in: ttl, scope: tok.scope, attempt });
      return tok;
    }

    const cls = classify(j.error, j.error_description);
    const err: any = new Error(cls.zh);
    err.code = j.error || "unknown";
    err.hint = cls.hint;
    err.status = r.status;
    err.description = j.error_description || "";

    // 致命錯誤：絕不重試
    if (j.error === "invalid_grant" || j.error === "invalid_client" || j.error === "unauthorized_client") {
      err.fatal = true;
      LAST_ERROR = { code: err.code, hint: err.hint, at: Date.now() };
      log("token_fatal", { code: err.code, hint: err.hint, status: r.status });
      throw err;
    }

    // 可重試：429 / 5xx
    if ((r.status === 429 || r.status >= 500) && attempt < MAX_NET_RETRY) {
      const ra = Number(r.headers.get("retry-after") || 0);
      const wait = ra > 0 ? Math.min(ra * 1000, 10_000) : 400 * Math.pow(2, attempt);
      log("token_retry", { attempt, status: r.status, wait });
      lastErr = err;
      await sleep(wait);
      continue;
    }

    LAST_ERROR = { code: err.code, hint: err.hint, at: Date.now() };
    throw err;
  }

  throw lastErr;
}

/** 取得有效 access_token。force=true 時忽略快取強制刷新。 */
async function getAccessToken(force = false): Promise<Tok> {
  if (!force && CACHE && Date.now() < CACHE.expires_at - SKEW_MS) {
    return CACHE;
  }
  if (INFLIGHT) {
    // 併發鎖：其他請求等待同一個刷新完成
    log("token_singleflight_wait", {});
    return INFLIGHT;
  }
  INFLIGHT = exchangeRaw()
    .then((t) => { CACHE = t; return t; })
    .finally(() => { INFLIGHT = null; });
  return INFLIGHT;
}

/** 呼叫 Google API；遇 401 清快取、強制刷新一次、重試一次。 */
async function driveFetch(path: string, init: RequestInit = {}, retry401 = true): Promise<Response> {
  let tok = await getAccessToken();
  const mk = (t: Tok) => ({
    ...init,
    headers: { ...(init.headers || {}), Authorization: "Bearer " + t.access_token },
  });

  let r = await fetchT("https://www.googleapis.com" + path, mk(tok));

  if (r.status === 401 && retry401) {
    log("drive_401_force_refresh", { path });
    CACHE = null;
    tok = await getAccessToken(true);
    r = await fetchT("https://www.googleapis.com" + path, mk(tok));
  }
  return r;
}

function scopeHasDriveWrite(scope: string) {
  const s = String(scope || "");
  return DRIVE_SCOPES.some((x) => s.split(/\s+/).includes(x));
}

async function aboutMe(tok: Tok) {
  const r = await driveFetch("/drive/v3/about?fields=user(emailAddress,displayName),storageQuota(limit,usage)");
  if (!r.ok) return { ok: false, status: r.status, text: (await r.text()).slice(0, 200) };
  const j = await r.json();
  return { ok: true, user: j.user || {}, quota: j.storageQuota || {} };
}

/* ================= 主程式 ================= */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });

  const started = Date.now();
  let action = "token";
  let payload: any = {};

  try {
    if (req.method === "POST") {
      const txt = await req.text();
      if (txt) {
        try {
          payload = JSON.parse(txt);
          if (payload && payload.action) action = String(payload.action);
        } catch (_) { /* 非 JSON 視為 token 請求 */ }
      }
    } else {
      const u = new URL(req.url);
      if (u.searchParams.get("action")) action = String(u.searchParams.get("action"));
    }
  } catch (_) { /* ignore */ }

  /* ---------- 診斷：環境變數 + 快取狀態（不洩漏值） ---------- */
  if (action === "diag") {
    const names = ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GOOGLE_REFRESH_TOKEN"];
    const items = names.map((n) => {
      const i = envInfo(n);
      return {
        name: n,
        present: i.present,
        rawLen: i.rawLen,
        trimmedLen: i.trimmedLen,
        hadWhitespace: i.hadWhitespace,
        looksValid: i.present && i.trimmedLen > 0 && !/\s/.test(i.value),
      };
    });
    const idOk = /\.apps\.googleusercontent\.com$/.test(envInfo("GOOGLE_CLIENT_ID").value);
    const rtOk = envInfo("GOOGLE_REFRESH_TOKEN").value.startsWith("1//");
    return json({
      ok: items.every((x) => x.present && x.trimmedLen > 0),
      env: items,
      checks: {
        clientIdFormat: idOk,
        refreshTokenFormat: rtOk,
        allTrimmed: items.every((x) => !x.hadWhitespace),
      },
      tokenManager: {
        skewSeconds: SKEW_MS / 1000,
        timeoutMs: TIMEOUT_MS,
        maxNetRetry: MAX_NET_RETRY,
        cachePresent: !!CACHE,
        cacheExpiresInSec: CACHE ? Math.max(0, Math.round((CACHE.expires_at - Date.now()) / 1000)) : 0,
        refreshCount: REFRESH_COUNT,
        lastRefreshAt: LAST_REFRESH_AT ? new Date(LAST_REFRESH_AT).toISOString() : "",
        inflight: !!INFLIGHT,
        refreshTokenRotated: !!RUNTIME_REFRESH,
        lastError: LAST_ERROR,
      },
      note: "只回報長度、格式與快取狀態，不回傳任何憑證內容。",
    });
  }

  /* ---------- 產生授權網址（access_type=offline + prompt=consent） ---------- */
  if (action === "authurl") {
    try {
      const clientId = env("GOOGLE_CLIENT_ID");
      const redirectUri = String(payload.redirect_uri || "https://dodafga.github.io/oauth/");
      const scope = String(payload.scope || DRIVE_SCOPES[0]);
      const u = new URL("https://accounts.google.com/o/oauth2/v2/auth");
      u.searchParams.set("client_id", clientId);
      u.searchParams.set("redirect_uri", redirectUri);
      u.searchParams.set("response_type", "code");
      u.searchParams.set("scope", scope);
      u.searchParams.set("access_type", "offline");
      u.searchParams.set("prompt", "consent");
      u.searchParams.set("include_granted_scopes", "true");
      u.searchParams.set("state", String(payload.state || "v2"));
      return json({
        ok: true,
        url: u.toString(),
        redirect_uri: redirectUri,
        scope,
        note: "請把 redirect_uri 原樣登錄到 Google Cloud Console → 憑證 → 已授權的重新導向 URI。",
      });
    } catch (e: any) {
      return json({ ok: false, error: String(e?.message || e) }, 500);
    }
  }

  /* ---------- 健康檢查 ---------- */
  if (action === "status") {
    try {
      const tok = await getAccessToken();
      const a = await aboutMe(tok);
      return json({
        ok: true,
        email: a.ok ? (a as any).user?.emailAddress || "" : "",
        scope: tok.scope,
        scopeHasDriveWrite: scopeHasDriveWrite(tok.scope),
        driveReachable: a.ok,
        driveError: a.ok ? "" : `Drive API ${(a as any).status}`,
        expires_in: Math.max(0, Math.round((tok.expires_at - Date.now()) / 1000)),
        cacheHit: tok.obtained_at < started,
        ms: Date.now() - started,
      });
    } catch (e: any) {
      return json({
        ok: false,
        error: String(e?.message || e),
        code: e?.code || "",
        hint: e?.hint || "",
        fatal: !!e?.fatal,
        description: e?.description || "",
      }, 500);
    }
  }

  /* ---------- 完整自檢：換發 → about.get → files.list → 建資料夾 → 上傳 → 清理 ---------- */
  /* ---------- 診斷測試物清理（_diag_check_ / _selftest_） ---------- */
  async function cleanupDiagArtifacts(tok: Tok): Promise<{ ok: boolean; count: number; detail: string }> {
    let count = 0;
    const errors: string[] = [];
    for (const prefix of ["_diag_check_", "_selftest_"]) {
      let pageToken = "";
      for (let guard = 0; guard < 10; guard++) {
        const q = encodeURIComponent(`name contains '${prefix}' and trashed = false`);
        const url = `/drive/v3/files?q=${q}&pageSize=100&fields=nextPageToken,files(id,name,mimeType)` +
          (pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : "");
        const r = await driveFetch(url);
        if (!r.ok) { errors.push(`list ${prefix} HTTP ${r.status}`); break; }
        const j: any = await r.json();
        const files: any[] = j.files || [];
        for (const f of files) {
          const dr = await driveFetch(`/drive/v3/files/${f.id}`, { method: "DELETE" });
          if (dr.ok || dr.status === 204) count++;
          else errors.push(`del ${f.name} HTTP ${dr.status}`);
        }
        pageToken = j.nextPageToken || "";
        if (!pageToken) break;
      }
    }
    return { ok: errors.length === 0, count, detail: errors.slice(0, 3).join("；") || "無錯誤" };
  }

  if (action === "cleanup") {
    try {
      const tok = await getAccessToken();
      const r = await cleanupDiagArtifacts(tok);
      return json({ ok: r.ok, count: r.count, detail: r.detail, ms: Date.now() - started });
    } catch (e: any) {
      return json({ ok: false, count: 0, detail: String(e?.message || e), ms: Date.now() - started });
    }
  }

  if (action === "selftest") {
    const steps: any[] = [];
    const step = (name: string, ok: boolean, detail: string, extra: any = {}) =>
      steps.push({ name, ok, detail, ...extra });

    // 1. 環境變數
    const names = ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GOOGLE_REFRESH_TOKEN"];
    const envOk = names.every((n) => { const i = envInfo(n); return i.present && i.trimmedLen > 0; });
    const noWs = names.every((n) => !envInfo(n).hadWhitespace);
    step("環境變數", envOk && noWs,
      envOk ? (noWs ? "三個變數皆已讀到，無多餘空白" : "已讀到，但有前後空白（已自動 trim）") : "有變數未設定");

    // 2. refresh_token 換 access_token
    let tok: Tok | null = null;
    try {
      CACHE = null;
      tok = await getAccessToken(true);
      step("refresh_token 換發", true, `成功（效期 ${Math.round((tok.expires_at - Date.now()) / 1000)} 秒）`);
    } catch (e: any) {
      step("refresh_token 換發", false, String(e?.message || e), { code: e?.code || "", hint: e?.hint || "", fatal: !!e?.fatal });
      return json({ ok: false, steps, summary: "換發失敗：" + String(e?.message || e), ms: Date.now() - started });
    }

    // 3. scope
    step("Drive 寫入權限", scopeHasDriveWrite(tok.scope), tok.scope || "（未回報 scope）");

    // 4. about.get
    const a = await aboutMe(tok);
    if (a.ok) {
      const u = (a as any).user || {};
      const q = (a as any).quota || {};
      step("Drive about.get", true, u.emailAddress || "未知帳號");
      if (q.limit) {
        step("儲存空間", Number(q.usage || 0) < Number(q.limit || 0),
          Math.round(Number(q.usage || 0) / 1048576) + " MB / " + Math.round(Number(q.limit || 0) / 1048576) + " MB");
      }
    } else {
      step("Drive about.get", false, `HTTP ${(a as any).status}`);
    }

    // 5. files.list
    const lr = await driveFetch("/drive/v3/files?pageSize=1&fields=files(id,name)");
    step("files.list", lr.ok, lr.ok ? "可讀取檔案清單" : `HTTP ${lr.status}`);

    // 6. 建立資料夾
    let folderId = "";
    const d = new Date();
    const ymd = d.getUTCFullYear() + String(d.getUTCMonth() + 1).padStart(2, "0") + String(d.getUTCDate()).padStart(2, "0");
    const DIAG_PREFIX = "_diag_check_" + ymd;
    const fname = DIAG_PREFIX + "_" + Date.now();
    try {
      const cr = await driveFetch("/drive/v3/files?fields=id,name", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: fname, mimeType: "application/vnd.google-apps.folder" }),
      });
      if (cr.ok) {
        const cj = await cr.json();
        folderId = cj.id;
        step("建立資料夾", true, `folderId=${folderId}`);
      } else {
        step("建立資料夾", false, `HTTP ${cr.status}：${(await cr.text()).slice(0, 160)}`);
      }
    } catch (e: any) {
      step("建立資料夾", false, String(e?.message || e));
    }

    // 7. 單檔上傳
    let fileId = "";
    if (folderId) {
      try {
        const boundary = "----v2selftest" + Date.now();
        const meta = JSON.stringify({ name: DIAG_PREFIX + "_selftest.txt", parents: [folderId] });
        const bodyStr =
          `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n` +
          `--${boundary}\r\nContent-Type: text/plain\r\n\r\nv2 selftest ${new Date().toISOString()}\r\n` +
          `--${boundary}--`;
        const ur = await driveFetch("/upload/drive/v3/files?uploadType=multipart&fields=id,name,size", {
          method: "POST",
          headers: { "Content-Type": `multipart/related; boundary=${boundary}` },
          body: bodyStr,
        });
        if (ur.ok) {
          const uj = await ur.json();
          fileId = uj.id;
          step("單檔上傳", true, `${uj.name}（${uj.size || 0} bytes）`);
        } else {
          step("單檔上傳", false, `HTTP ${ur.status}：${(await ur.text()).slice(0, 160)}`);
        }
      } catch (e: any) {
        step("單檔上傳", false, String(e?.message || e));
      }
    }

    // 8. 清理測試資料夾（含本次與任何殘留的 _diag_check_ / _selftest_ 測試物）
    const cleaned = await cleanupDiagArtifacts(tok);
    step("清理測試資料", cleaned.ok,
      cleaned.ok ? `已清除 ${cleaned.count} 個測試項目（前綴 ${DIAG_PREFIX}）` : cleaned.detail);

    const ok = steps.every((s) => s.ok);
    return json({
      ok,
      steps,
      summary: ok ? "全部通過：Google Drive 串接正常，可以上傳照片。" : "有步驟失敗，請看明細。",
      ms: Date.now() - started,
    });
  }

  /* ---------- 預設：換 access token ---------- */
  try {
    const tok = await getAccessToken();
    let email = "";
    try {
      const a = await aboutMe(tok);
      if (a.ok) email = (a as any).user?.emailAddress || "";
    } catch (_) { /* 取不到 email 不影響換發 */ }

    return json({
      ok: true,
      access_token: tok.access_token,
      expires_in: Math.max(0, Math.round((tok.expires_at - Date.now()) / 1000)),
      scope: tok.scope,
      scopeHasDriveWrite: scopeHasDriveWrite(tok.scope),
      email,
      cached: tok.obtained_at < started,
      ms: Date.now() - started,
    });
  } catch (e: any) {
    return json({
      ok: false,
      error: String(e?.message || e),
      code: e?.code || "",
      hint: e?.hint || "",
      fatal: !!e?.fatal,
      description: e?.description || "",
    }, 500);
  }
});
