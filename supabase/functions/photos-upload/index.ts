// supabase/functions/photos-upload/index.ts
// ------------------------------------------------------------------
// 照片上傳 API（後端代理，前端零憑證）
//
//   POST /functions/v1/photos-upload
//   Content-Type: multipart/form-data
//     必要：date (YYYY-MM-DD)、pileNo、file 或 files[]
//     選填：clientFileId（可重複，與 files 依序對應）、capturedAt、seq
//
//   回傳：{ ok, results:[{clientFileId,status,fileId,webViewLink,folderId,
//                        errorCode,message}], summary:{total,success,error} }
//
// 流程：
//   1. 驗證參數與檔案格式／大小（不合格直接 400，不浪費 Google API 呼叫）
//   2. 取得有效 access_token（快取 + 提前 90 秒 + single-flight + 401 重試一次）
//   3. 階層式查詢／建立資料夾（date → pileNo），一律帶 trashed = false
//   4. 組標準檔名並 multipart 上傳（併發 2～3、指數退避、401 刷新重試一次）
//   5. 逐筆回傳結果；單張失敗不影響其他張
//
// 防呆：
//   - files.list 的 q 字串對單引號做跳脫（\'）
//   - 資料夾 ID 快取 20 分鐘；上傳遇 404 清該鍵後重新查建一次
//   - 日誌脫敏：token / secret / authorization 一律不輸出
//   - 環境變數一律 trim()
// ------------------------------------------------------------------

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
};

const SKEW_MS = 90_000;
const TIMEOUT_MS = 10_000;
const MAX_NET_RETRY = 2;

const MAX_FILE_BYTES = 15 * 1024 * 1024;      // 單檔 15MB
const MAX_FILES_PER_REQ = 20;                  // 單次最多 20 張
const ALLOWED_MIME = ["image/jpeg", "image/jpg", "image/png", "image/webp", "image/heic", "image/heif"];
const UPLOAD_CONCURRENCY = 2;                  // 一次 2 張（規格建議 2～3）
const FOLDER_CACHE_TTL = 20 * 60 * 1000;       // 資料夾 ID 快取 20 分鐘

const DEFAULT_ROOT_ID = "1Yo206w458erPjzUeerM5HKD0i4LudG3N"; // 查驗助手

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

function envOr(name: string, fallback: string): string {
  const i = envInfo(name);
  return i.present && i.value ? i.value : fallback;
}

/* ================= 錯誤分類（中文） ================= */
function classify(code: string, desc: string) {
  const c = String(code || "").toLowerCase();
  const d = String(desc || "");
  const dl = d.toLowerCase();

  if (c === "invalid_client") {
    if (/secret/.test(dl)) {
      return { zh: "OAuth 用戶端憑證不符：GOOGLE_CLIENT_SECRET 與 GOOGLE_CLIENT_ID 不屬於同一個用戶端，或 Secret 已被重置。", hint: "client_secret_mismatch" };
    }
    return { zh: "OAuth 用戶端不存在：GOOGLE_CLIENT_ID 有誤（或該用戶端已被刪除）。", hint: "client_id_not_found" };
  }
  if (c === "invalid_grant") {
    if (/expired|expiry/i.test(dl)) {
      return { zh: "Refresh Token 已過期：應用程式若在「測試中（Testing）」模式，Refresh Token 預設 7 天後失效。請重新授權。", hint: "refresh_token_expired" };
    }
    if (/revoked/i.test(dl)) {
      return { zh: "Refresh Token 已被撤銷：使用者可能在 Google 帳號安全性頁面移除了本應用程式的存取權。請重新授權。", hint: "refresh_token_revoked" };
    }
    return { zh: "Refresh Token 無效（invalid_grant）：可能已撤銷、同一組憑證在多處同時刷新、伺服器時間偏差過大，或環境變數前後有空白字元。請重新授權。", hint: "invalid_grant_generic" };
  }
  if (c === "access_denied") {
    return { zh: "授權被拒絕（access_denied）：若應用程式仍在「測試中」模式，只有列在「測試使用者」名單內的 Google 帳號才能完成授權。", hint: "test_user_not_added" };
  }
  if (c === "redirect_uri_mismatch") {
    return { zh: "重新導向 URI 不符（redirect_uri_mismatch）：請確認通訊協定、網域、結尾斜線與路徑都與 Console 登錄值完全相同。", hint: "redirect_uri_mismatch" };
  }
  if (c === "invalid_scope" || /scope/i.test(dl)) {
    return { zh: "授權範圍不足（invalid_scope）：目前的授權不含 Google Drive 寫入權限，舊權杖不會自動取得新權限，必須重新走一次完整授權。", hint: "insufficient_scope" };
  }
  if (c === "rate_limit_exceeded" || c === "user_rate_limit_exceeded") {
    return { zh: "請求過於頻繁（rate limit）：系統已自動指數退避重試，若持續失敗請稍候再試。", hint: "rate_limit" };
  }
  if (c === "unauthorized_client") {
    return { zh: "用戶端未獲授權使用此流程（unauthorized_client）：請確認 OAuth 用戶端類型為「網頁應用程式」，且已啟用 Google Drive API。", hint: "unauthorized_client" };
  }
  return { zh: `Google 授權失敗：${code || "unknown"}${d ? "（" + d.slice(0, 200) + "）" : ""}`, hint: "unknown" };
}

/* ================= Token Manager ================= */
type Tok = { access_token: string; expires_at: number; scope: string; obtained_at: number };

let CACHE: Tok | null = null;
let INFLIGHT: Promise<Tok> | null = null;
let RUNTIME_REFRESH: string | null = null;
let REFRESH_COUNT = 0;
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
        log("refresh_token_rotated", {});
      }
      const ttl = Number(j.expires_in || 3600);
      const tok: Tok = {
        access_token: j.access_token,
        expires_at: Date.now() + ttl * 1000,
        scope: String(j.scope || ""),
        obtained_at: Date.now(),
      };
      REFRESH_COUNT++;
      LAST_ERROR = null;
      log("token_refreshed", { expires_in: ttl, attempt });
      return tok;
    }

    const cls = classify(j.error, j.error_description);
    const err: any = new Error(cls.zh);
    err.code = j.error || "unknown";
    err.hint = cls.hint;
    err.status = r.status;
    err.description = j.error_description || "";

    if (j.error === "invalid_grant" || j.error === "invalid_client" || j.error === "unauthorized_client") {
      err.fatal = true;
      LAST_ERROR = { code: err.code, hint: err.hint, at: Date.now() };
      log("token_fatal", { code: err.code, hint: err.hint, status: r.status });
      throw err;
    }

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

async function getAccessToken(force = false): Promise<Tok> {
  if (!force && CACHE && Date.now() < CACHE.expires_at - SKEW_MS) return CACHE;
  if (INFLIGHT) {
    log("token_singleflight_wait", {});
    return INFLIGHT;
  }
  INFLIGHT = exchangeRaw()
    .then((t) => { CACHE = t; return t; })
    .finally(() => { INFLIGHT = null; });
  return INFLIGHT;
}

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

/* ================= 參數清洗 ================= */
const ILLEGAL = /[\/\\:*?"<>|]/g;

function sanitizePileNo(raw: string): string {
  let s = String(raw || "").trim();
  s = s.replace(/\s+/g, "_");          // 空白正規化為底線（避免檔名／路徑含空白）
  s = s.replace(ILLEGAL, "_");         // 路徑／檔名非法字元
  s = s.replace(/_+/g, "_");           // 連續底線收斂
  s = s.replace(/^[._]+|[._]+$/g, ""); // 去頭尾
  return s.slice(0, 60);
}

/** files.list 的 q 字串：單引號需跳脫為 \' */
function qEscape(s: string): string {
  return String(s).replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

function isValidDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + "T00:00:00Z");
  if (isNaN(d.getTime())) return false;
  return d.toISOString().slice(0, 10) === s;
}

/* ================= 資料夾（查詢／建立 + 快取） ================= */
type CacheEntry = { id: string; at: number };
const FOLDER_CACHE = new Map<string, CacheEntry>();

function cacheGet(key: string): string {
  const e = FOLDER_CACHE.get(key);
  if (!e) return "";
  if (Date.now() - e.at > FOLDER_CACHE_TTL) { FOLDER_CACHE.delete(key); return ""; }
  return e.id;
}

function cacheSet(key: string, id: string) {
  FOLDER_CACHE.set(key, { id, at: Date.now() });
}

function cacheDel(key: string) {
  FOLDER_CACHE.delete(key);
}

async function findFolder(name: string, parentId: string): Promise<string> {
  const q =
    `name = '${qEscape(name)}' and '${qEscape(parentId)}' in parents ` +
    `and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
  const path =
    `/drive/v3/files?q=${encodeURIComponent(q)}` +
    `&fields=files(id,name)&pageSize=10&supportsAllDrives=true&includeItemsFromAllDrives=true`;
  const r = await driveFetch(path);
  if (!r.ok) {
    const t = (await r.text()).slice(0, 200);
    const e: any = new Error(`Drive API ${r.status}：${t}`);
    e.status = r.status;
    throw e;
  }
  const j = await r.json();
  const files = (j && j.files) || [];
  return files.length ? String(files[0].id) : "";
}

async function createFolder(name: string, parentId: string): Promise<string> {
  const r = await driveFetch("/drive/v3/files?fields=id,name&supportsAllDrives=true", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name,
      mimeType: "application/vnd.google-apps.folder",
      parents: [parentId],
    }),
  });
  if (!r.ok) {
    const t = (await r.text()).slice(0, 200);
    const e: any = new Error(`Drive API ${r.status}：${t}`);
    e.status = r.status;
    throw e;
  }
  const j = await r.json();
  return String(j.id);
}

/** 先查再建；同名資料夾已存在就沿用（Google Drive 允許同名並存，以 id 為準） */
async function ensureFolder(name: string, parentId: string): Promise<string> {
  const key = parentId + "/" + name;
  const hit = cacheGet(key);
  if (hit) return hit;

  const found = await findFolder(name, parentId);
  if (found) { cacheSet(key, found); return found; }

  const created = await createFolder(name, parentId);
  cacheSet(key, created);
  log("folder_created", { name, parentId, id: created });
  return created;
}

/* ================= 上傳 ================= */
function pad2(n: number) { return String(n).padStart(2, "0"); }

/** 4 碼隨機碼（小寫英數），確保跨批次同秒上傳也不會撞名 */
function rand4(): string {
  const A = "abcdefghijklmnopqrstuvwxyz0123456789";
  let s = "";
  for (let i = 0; i < 4; i++) s += A[Math.floor(Math.random() * A.length)];
  return s;
}

function buildFileName(date: string, pileNo: string, when: Date, dup: number): string {
  const hh = pad2(when.getHours());
  const mm = pad2(when.getMinutes());
  const ss = pad2(when.getSeconds());
  const suffix = dup > 0 ? "-" + (dup + 1) : "";
  return `${date}_${pileNo}_${hh}${mm}${ss}_${rand4()}${suffix}.jpg`;
}

async function uploadToFolder(
  bytes: Uint8Array,
  mime: string,
  fileName: string,
  folderId: string,
): Promise<{ id: string; name: string; webViewLink: string }> {
  const boundary = "----v2photo" + Date.now() + Math.random().toString(36).slice(2, 8);
  const meta = JSON.stringify({ name: fileName, parents: [folderId], mimeType: mime });

  const enc = new TextEncoder();
  const head = enc.encode(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n` +
    `--${boundary}\r\nContent-Type: ${mime}\r\n\r\n`,
  );
  const tail = enc.encode(`\r\n--${boundary}--`);

  const body = new Uint8Array(head.length + bytes.length + tail.length);
  body.set(head, 0);
  body.set(bytes, head.length);
  body.set(tail, head.length + bytes.length);

  const r = await driveFetch(
    "/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink,size&supportsAllDrives=true",
    {
      method: "POST",
      headers: { "Content-Type": `multipart/related; boundary=${boundary}` },
      body,
    },
  );

  if (!r.ok) {
    const t = (await r.text()).slice(0, 300);
    const e: any = new Error(`Drive API ${r.status}：${t}`);
    e.status = r.status;
    throw e;
  }
  const j = await r.json();
  return {
    id: String(j.id),
    name: String(j.name || fileName),
    webViewLink: String(j.webViewLink || `https://drive.google.com/file/d/${j.id}/view`),
  };
}

function isRetryable(e: any): boolean {
  if (e && (e.fatal === true || e.code === "invalid_grant" || e.code === "invalid_client")) return false;
  const st = e && e.status;
  if (st === 429 || st === 500 || st === 502 || st === 503 || st === 504) return true;
  const m = e && e.message ? String(e.message) : "";
  return /429|rate limit|too many|timeout|network/i.test(m);
}

function errCodeOf(e: any): string {
  if (e && e.hint) return String(e.hint);
  if (e && e.code) return String(e.code);
  const st = e && e.status;
  if (st === 401) return "unauthorized";
  if (st === 403) return "forbidden";
  if (st === 404) return "not_found";
  if (st === 429) return "rate_limit";
  if (st >= 500) return "server_error";
  return "unknown";
}

/* ================= 主程式 ================= */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });

  const started = Date.now();

  if (req.method !== "POST") {
    return json({ ok: false, error: "只接受 POST", errorCode: "method_not_allowed" }, 405);
  }

  /* ---------- Step 1：解析與驗證 ---------- */
  let form: FormData;
  try {
    form = await req.formData();
  } catch (e: any) {
    return json({
      ok: false,
      error: "無法解析 multipart/form-data：" + String(e?.message || e),
      errorCode: "bad_multipart",
    }, 400);
  }

  const rawDate = String(form.get("date") || "").trim();
  const rawPile = String(form.get("pileNo") || "").trim();
  const rawSheetId = String(form.get("sheetId") || "").trim();
  const rawWorkItem = String(form.get("headerWorkItem") || "").trim();

  if (!isValidDate(rawDate)) {
    return json({
      ok: false,
      error: `date 格式錯誤：需為 YYYY-MM-DD（收到「${rawDate}」）`,
      errorCode: "bad_date",
    }, 400);
  }
  if (!rawPile) {
    return json({ ok: false, error: "pileNo（樁號）不可為空", errorCode: "bad_pile_no" }, 400);
  }

  const pileNo = sanitizePileNo(rawPile);
  if (!pileNo) {
    return json({
      ok: false,
      error: `pileNo 清洗後為空（原始值「${rawPile}」全為非法字元）`,
      errorCode: "bad_pile_no",
    }, 400);
  }

  // 收集檔案（支援 file 與 files[]）
  const files: File[] = [];
  for (const [k, v] of form.entries()) {
    if ((k === "file" || k === "files" || k === "files[]") && v instanceof File) files.push(v);
  }
  if (!files.length) {
    return json({ ok: false, error: "沒有收到任何檔案（file 或 files[]）", errorCode: "no_file" }, 400);
  }
  if (files.length > MAX_FILES_PER_REQ) {
    return json({
      ok: false,
      error: `單次最多 ${MAX_FILES_PER_REQ} 張（收到 ${files.length} 張），請分批送出`,
      errorCode: "too_many_files",
    }, 400);
  }

  // clientFileId 對應（可為單一字串或重複欄位）
  const clientIds: string[] = [];
  for (const [k, v] of form.entries()) {
    if (k === "clientFileId" || k === "clientFileIds" || k === "clientFileIds[]") {
      if (typeof v === "string") clientIds.push(v);
    }
  }
  const clientIdsJson = String(form.get("clientFileIdsJson") || "");
  if (clientIdsJson) {
    try {
      const arr = JSON.parse(clientIdsJson);
      if (Array.isArray(arr)) { clientIds.length = 0; arr.forEach((x) => clientIds.push(String(x))); }
    } catch (_) { /* 忽略，退回重複欄位 */ }
  }

  const capturedAtRaw = String(form.get("capturedAt") || "").trim();
  const seqRaw = String(form.get("seq") || "").trim();

  // 逐檔驗證 MIME 與大小
  const results: any[] = new Array(files.length);
  const accepted: { idx: number; file: File; bytes: Uint8Array; mime: string }[] = [];

  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    const cid = clientIds[i] || f.name || `file-${i}`;
    const mime = String(f.type || "").toLowerCase();

    if (!ALLOWED_MIME.includes(mime)) {
      results[i] = {
        clientFileId: cid,
        status: "error",
        errorCode: "bad_mime",
        message: `檔案格式不支援（${mime || "未知"}）：僅接受 JPEG / PNG / WebP / HEIC`,
      };
      continue;
    }
    if (f.size > MAX_FILE_BYTES) {
      results[i] = {
        clientFileId: cid,
        status: "error",
        errorCode: "file_too_large",
        message: `檔案過大（${(f.size / 1048576).toFixed(1)} MB）：單檔上限 ${MAX_FILE_BYTES / 1048576} MB`,
      };
      continue;
    }
    if (f.size === 0) {
      results[i] = { clientFileId: cid, status: "error", errorCode: "empty_file", message: "檔案為空" };
      continue;
    }

    const buf = new Uint8Array(await f.arrayBuffer());
    accepted.push({ idx: i, file: f, bytes: buf, mime: mime === "image/jpg" ? "image/jpeg" : mime });
  }

  if (!accepted.length) {
    return json({
      ok: false,
      results,
      summary: { total: files.length, success: 0, error: files.length },
      error: "所有檔案都未通過驗證",
      errorCode: "all_invalid",
    }, 400);
  }

  /* ---------- Step 2：取得 access_token ---------- */
  let tok: Tok;
  try {
    tok = await getAccessToken();
  } catch (e: any) {
    const code = errCodeOf(e);
    log("upload_token_failed", { code, fatal: !!e?.fatal });
    for (const a of accepted) {
      results[a.idx] = {
        clientFileId: clientIds[a.idx] || a.file.name,
        status: "error",
        errorCode: code,
        message: String(e?.message || e),
      };
    }
    return json({
      ok: false,
      results,
      summary: { total: files.length, success: 0, error: files.length },
      error: String(e?.message || e),
      errorCode: code,
      fatal: !!e?.fatal,
    }, 502);
  }

  /* ---------- Step 3：階層式資料夾（表 → 編號；已移除日期層） ---------- */
  // 目錄：ROOT/{sheetId}_{headerWorkItem}/{inspectionNo}/*.jpg
  // 日期不再當資料夾，只保留在檔名裡（方便辨識與排序）。
  const rootId = envOr("ROOT_FOLDER_ID", DEFAULT_ROOT_ID);

  const sheetId = sanitizePileNo(rawSheetId);
  const workItem = sanitizePileNo(rawWorkItem);
  const sheetKey = workItem ? `${sheetId}_${workItem}` : sheetId;

  let sheetFolderId = "";
  let pileFolderId = "";
  try {
    if (!sheetKey) {
      // 沒有表識別時退回舊版結構 ROOT/V2/<日期>/<樁號>（與 drive.js V2_FOLDER 一致）
      const v2Root = await ensureFolder("V2", rootId);
      sheetFolderId = await ensureFolder(rawDate, v2Root);
      pileFolderId = await ensureFolder(pileNo, sheetFolderId);
    } else {
      sheetFolderId = await ensureFolder(sheetKey, rootId);
      pileFolderId = await ensureFolder(pileNo, sheetFolderId);
    }
  } catch (e: any) {
    const code = errCodeOf(e);
    log("upload_folder_failed", { code, date: rawDate, pileNo });
    for (const a of accepted) {
      results[a.idx] = {
        clientFileId: clientIds[a.idx] || a.file.name,
        status: "error",
        errorCode: code,
        message: "建立資料夾失敗：" + String(e?.message || e),
      };
    }
    return json({
      ok: false,
      results,
      summary: { total: files.length, success: 0, error: files.length },
      error: String(e?.message || e),
      errorCode: code,
    }, 502);
  }

  /* ---------- Step 4：上傳（併發控制 + 退避重試） ---------- */
  const baseTime = capturedAtRaw ? new Date(capturedAtRaw) : new Date();
  const base = isNaN(baseTime.getTime()) ? new Date() : baseTime;
  const seqNum = Number(seqRaw || 0);

  let dupCounter = 0;
  const usedNames = new Set<string>();

  async function doOne(a: { idx: number; file: File; bytes: Uint8Array; mime: string }) {
    const cid = clientIds[a.idx] || a.file.name || `file-${a.idx}`;
    const when = new Date(base.getTime() + (seqNum + a.idx) * 1000);

    let fileName = buildFileName(rawDate, pileNo, when, 0);
    while (usedNames.has(fileName)) {
      dupCounter++;
      fileName = buildFileName(rawDate, pileNo, when, dupCounter);
    }
    usedNames.add(fileName);

    let attempt = 0;
    let folder = pileFolderId;

    while (true) {
      try {
        const up = await uploadToFolder(a.bytes, a.mime, fileName, folder);
        results[a.idx] = {
          clientFileId: cid,
          status: "success",
          fileId: up.id,
          name: up.name,
          webViewLink: up.webViewLink,
          folderId: folder,
          sheetFolderId,
          pileFolderId: folder,
          retries: attempt,
        };
        log("upload_ok", { date: rawDate, pileNo, sheetKey, folderId: folder, ms: Date.now() - started, retries: attempt });
        return;
      } catch (e: any) {
        // 404：資料夾可能被刪除或移入垃圾桶 → 清快取、重新查建一次
        if (e && e.status === 404 && attempt === 0) {
          log("upload_folder_404_recreate", { date: rawDate, pileNo, sheetKey });
          cacheDel(rootId + "/" + (sheetKey || rawDate));
          cacheDel(sheetFolderId + "/" + pileNo);
          try {
            if (!sheetKey) {
              const v2Root = await ensureFolder("V2", rootId);
              sheetFolderId = await ensureFolder(rawDate, v2Root);
            } else {
              sheetFolderId = await ensureFolder(sheetKey, rootId);
            }
            folder = await ensureFolder(pileNo, sheetFolderId);
            pileFolderId = folder;
            attempt++;
            continue;
          } catch (e2: any) {
            e = e2;
          }
        }

        if (attempt < MAX_NET_RETRY && isRetryable(e)) {
          const wait = 700 * Math.pow(2, attempt) + Math.floor(Math.random() * 300);
          log("upload_retry", { attempt, status: e?.status || 0, wait });
          await sleep(wait);
          attempt++;
          continue;
        }

        const code = errCodeOf(e);
        results[a.idx] = {
          clientFileId: cid,
          status: "error",
          errorCode: code,
          message: String(e?.message || e),
          retries: attempt,
        };
        log("upload_fail", { date: rawDate, pileNo, code, status: e?.status || 0, retries: attempt });
        return;
      }
    }
  }

  // 併發池
  let cursor = 0;
  async function worker() {
    while (cursor < accepted.length) {
      const a = accepted[cursor++];
      await doOne(a);
    }
  }
  const workers: Promise<void>[] = [];
  for (let i = 0; i < Math.min(UPLOAD_CONCURRENCY, accepted.length); i++) workers.push(worker());
  await Promise.all(workers);

  /* ---------- Step 5：回傳 ---------- */
  let success = 0, error = 0;
  for (const r of results) {
    if (r && r.status === "success") success++; else error++;
  }

  const ok = error === 0;
  log("upload_done", {
    date: rawDate, pileNo, sheetKey, total: files.length, success, error,
    ms: Date.now() - started, folderId: pileFolderId,
  });

  return json({
    ok,
    results,
    summary: { total: files.length, success, error },
    folder: {
      sheetFolderId,
      pileFolderId,
      sheetKey,
      path: `${sheetKey || "V2/" + rawDate}/${pileNo}`,
    },
    ms: Date.now() - started,
  }, ok ? 200 : 207);
});
