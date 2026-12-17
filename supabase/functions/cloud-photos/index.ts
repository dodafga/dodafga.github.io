// supabase/functions/cloud-photos/index.ts
// 雲端抓圖查詢 API（後端代理，前端零憑證）
//   POST {action:"search", sheetId, headerWorkItem, inspectionNo, date?, allowOtherSheets?, maxPerLevel?}
//   GET  ?action=image&fileId=xxx&size=thumb|full
//
// 目錄（兩層，已移除「日期」層）：
//   ROOT/{sheetId}_{headerWorkItem}/{inspectionNo}/*.jpg
//
// 降級順序：
//   L1  exact_folder          精準路徑（表資料夾 → 編號資料夾）
//   L1b legacy_date_folder    舊路徑相容（表/日期/編號、V2/日期/編號、日期/編號）
//   L1c legacy_no_date        舊版扁平結構（精準未命中時，掃 ROOT/V2 底下各日期夾）
//   L1d other_date_same_sheet 同表、不限日期（日期差一天也能找到，標註請確認）
//   L2  name_match            同表、放寬編號比對（PL3-7 對 PL_3-7）
//   L3  other_sheet           跨表（僅 allowOtherSheets=true 時）
//
// 查驗日期已退回「純欄位」角色：抓圖不強制要求日期一致，僅作選填過濾。

import { PATH_RULES } from "../_shared/path-rules.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
};
const SKEW_MS = 90_000, TIMEOUT_MS = 10_000, MAX_NET_RETRY = 2;
const FOLDER_CACHE_TTL = 4 * 60 * 1000;
const MAX_IMAGES = 300, MAX_LEGACY_SCAN = 12;
const DEFAULT_ROOT_ID = "1Yo206w458erPjzUeerM5HKD0i4LudG3N";

const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b, null, 2), { status: s, headers: { ...CORS, "Content-Type": "application/json; charset=utf-8" } });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const SECRET_RE = /token|secret|authorization|apikey|api_key|password|credential/i;
function redact(v: any, d = 0): any {
  if (d > 4) return "[deep]";
  if (v == null) return v;
  if (typeof v === "string") return v.length > 200 ? v.slice(0, 200) + "…" : v;
  if (typeof v !== "object") return v;
  if (Array.isArray(v)) return v.slice(0, 20).map((x) => redact(x, d + 1));
  const o: any = {};
  for (const k of Object.keys(v)) o[k] = SECRET_RE.test(k) ? "***" : redact(v[k], d + 1);
  return o;
}
function log(ev: string, data: any = {}) {
  try { console.log(JSON.stringify({ event: ev, ts: new Date().toISOString(), ...redact(data) })); } catch (_) {}
}

function envInfo(n: string) {
  const raw = Deno.env.get(n);
  if (raw == null) return { present: false, rawLen: 0, trimmedLen: 0, hadWhitespace: false, value: "" };
  const t = raw.trim();
  return { present: true, rawLen: raw.length, trimmedLen: t.length, hadWhitespace: raw.length !== t.length, value: t };
}
function env(n: string): string {
  const i = envInfo(n);
  if (!i.present || !i.value) throw new Error(`MISSING_ENV:${n}`);
  return i.value;
}
const envOr = (n: string, f: string) => { const i = envInfo(n); return i.present && i.value ? i.value : f; };

function classify(code: string, desc: string) {
  const c = String(code || "").toLowerCase(), dl = String(desc || "").toLowerCase();
  if (c === "invalid_client") return /secret/.test(dl)
    ? { zh: "OAuth 用戶端憑證不符：GOOGLE_CLIENT_SECRET 與 GOOGLE_CLIENT_ID 不屬於同一個用戶端，或 Secret 已被重置。", hint: "client_secret_mismatch" }
    : { zh: "OAuth 用戶端不存在：GOOGLE_CLIENT_ID 有誤（或該用戶端已被刪除）。", hint: "client_id_not_found" };
  if (c === "invalid_grant") {
    if (/expired|expiry/.test(dl)) return { zh: "Refresh Token 已過期：應用程式若在「測試中（Testing）」模式，Refresh Token 預設 7 天後失效。請重新授權。", hint: "refresh_token_expired" };
    if (/revoked/.test(dl)) return { zh: "Refresh Token 已被撤銷：使用者可能在 Google 帳號安全性頁面移除了本應用程式的存取權。請重新授權。", hint: "refresh_token_revoked" };
    return { zh: "Refresh Token 無效（invalid_grant）：可能已撤銷、同一組憑證在多處同時刷新、伺服器時間偏差過大，或環境變數前後有空白字元。請重新授權。", hint: "invalid_grant_generic" };
  }
  if (c === "access_denied") return { zh: "授權被拒絕（access_denied）：若應用程式仍在「測試中」模式，只有列在「測試使用者」名單內的 Google 帳號才能完成授權。", hint: "test_user_not_added" };
  if (c === "redirect_uri_mismatch") return { zh: "重新導向 URI 不符（redirect_uri_mismatch）：請確認通訊協定、網域、結尾斜線與路徑都與 Console 登錄值完全相同。", hint: "redirect_uri_mismatch" };
  if (c === "invalid_scope" || /scope/.test(dl)) return { zh: "授權範圍不足（invalid_scope）：目前的授權不含 Google Drive 讀取權限，舊權杖不會自動取得新權限，必須重新走一次完整授權。", hint: "insufficient_scope" };
  if (c === "rate_limit_exceeded" || c === "user_rate_limit_exceeded") return { zh: "請求過於頻繁（rate limit）：系統已自動指數退避重試，若持續失敗請稍候再試。", hint: "rate_limit" };
  if (c === "unauthorized_client") return { zh: "用戶端未獲授權使用此流程（unauthorized_client）：請確認 OAuth 用戶端類型為「網頁應用程式」，且已啟用 Google Drive API。", hint: "unauthorized_client" };
  return { zh: `Google 授權失敗：${code || "unknown"}${desc ? "（" + String(desc).slice(0, 200) + "）" : ""}`, hint: "unknown" };
}

/* ---------- Token Manager ---------- */
type Tok = { access_token: string; expires_at: number; scope: string; obtained_at: number };
let CACHE: Tok | null = null, INFLIGHT: Promise<Tok> | null = null, RUNTIME_REFRESH: string | null = null;
let REFRESH_COUNT = 0, LAST_ERROR: any = null;

async function fetchT(url: string, init: RequestInit, ms = TIMEOUT_MS) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), ms);
  try { return await fetch(url, { ...init, signal: ac.signal }); } finally { clearTimeout(t); }
}

async function exchangeRaw(): Promise<Tok> {
  const rt = RUNTIME_REFRESH || env("GOOGLE_REFRESH_TOKEN");
  const body = new URLSearchParams({
    client_id: env("GOOGLE_CLIENT_ID"), client_secret: env("GOOGLE_CLIENT_SECRET"),
    refresh_token: rt, grant_type: "refresh_token",
  });
  let lastErr: any = null;
  for (let a = 0; a <= MAX_NET_RETRY; a++) {
    let r: Response;
    try {
      r = await fetchT("https://oauth2.googleapis.com/token", {
        method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body,
      });
    } catch (e: any) {
      const to = e?.name === "AbortError";
      lastErr = new Error(to ? "NETWORK:TIMEOUT" : "NETWORK:" + String(e?.message || e));
      lastErr.code = to ? "timeout" : "network"; lastErr.hint = "network";
      log("token_network_error", { attempt: a, timeout: to });
      if (a < MAX_NET_RETRY) { await sleep(400 * Math.pow(2, a)); continue; }
      throw lastErr;
    }
    const j: any = await r.json().catch(() => ({}));
    if (r.ok && j.access_token) {
      if (j.refresh_token && j.refresh_token !== rt) { RUNTIME_REFRESH = j.refresh_token; log("refresh_token_rotated", {}); }
      const ttl = Number(j.expires_in || 3600);
      REFRESH_COUNT++; LAST_ERROR = null;
      log("token_refreshed", { expires_in: ttl, attempt: a });
      return { access_token: j.access_token, expires_at: Date.now() + ttl * 1000, scope: String(j.scope || ""), obtained_at: Date.now() };
    }
    const cls = classify(j.error, j.error_description);
    const err: any = new Error(cls.zh);
    err.code = j.error || "unknown"; err.hint = cls.hint; err.status = r.status; err.description = j.error_description || "";
    if (j.error === "invalid_grant" || j.error === "invalid_client" || j.error === "unauthorized_client") {
      err.fatal = true; LAST_ERROR = { code: err.code, hint: err.hint, at: Date.now() };
      log("token_fatal", { code: err.code, hint: err.hint, status: r.status });
      throw err;
    }
    if ((r.status === 429 || r.status >= 500) && a < MAX_NET_RETRY) {
      const ra = Number(r.headers.get("retry-after") || 0);
      const w = ra > 0 ? Math.min(ra * 1000, 10_000) : 400 * Math.pow(2, a);
      log("token_retry", { attempt: a, status: r.status, wait: w });
      lastErr = err; await sleep(w); continue;
    }
    LAST_ERROR = { code: err.code, hint: err.hint, at: Date.now() };
    throw err;
  }
  throw lastErr;
}

async function getAccessToken(force = false): Promise<Tok> {
  if (!force && CACHE && Date.now() < CACHE.expires_at - SKEW_MS) return CACHE;
  if (INFLIGHT) { log("token_singleflight_wait", {}); return INFLIGHT; }
  INFLIGHT = exchangeRaw().then((t) => { CACHE = t; return t; }).finally(() => { INFLIGHT = null; });
  return INFLIGHT;
}

async function driveFetch(path: string, init: RequestInit = {}, retry401 = true) {
  let tok = await getAccessToken();
  const mk = (t: Tok) => ({ ...init, headers: { ...(init.headers || {}), Authorization: "Bearer " + t.access_token } });
  let r = await fetchT("https://www.googleapis.com" + path, mk(tok));
  if (r.status === 401 && retry401) {
    log("drive_401_force_refresh", { path });
    CACHE = null; tok = await getAccessToken(true);
    r = await fetchT("https://www.googleapis.com" + path, mk(tok));
  }
  return r;
}

/* ---------- 正規化（與上傳同一套） ---------- */
const ILLEGAL = /[\/\\:*?"<>|]/g;
function normSeg(raw: string): string {
  let s = String(raw || "").trim();
  s = s.replace(/\s+/g, "_").replace(ILLEGAL, "_").replace(/_+/g, "_").replace(/^[._]+|[._]+$/g, "");
  return s.slice(0, 60);
}
const normSheetId = normSeg, normWorkItem = normSeg, normNo = normSeg;
const tokenOf = (s: string) => String(s || "").toUpperCase().replace(/[^0-9A-Z\u4e00-\u9fff]/g, "");

/** 表資料夾名稱：{sheetId}_{headerWorkItem}；工項為空時只用 sheetId */
function sheetKeyOf(sheetId: string, workItem: string): string {
  return workItem ? `${sheetId}_${workItem}` : sheetId;
}
/** 舊路徑的日期資料夾名稱（YYYY-MM-DD） */
const isLegacyDateFolder = (n: string) => /^\d{4}-\d{2}-\d{2}$/.test(String(n || ""));

function normDate(raw: string): string {
  const s = String(raw || "").trim();
  if (!s) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  const ok = (y: number, mo: number, d: number) => mo >= 1 && mo <= 12 && d >= 1 && d <= 31;
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(s);
  if (m && ok(+m[1], +m[2], +m[3])) return `${m[1]}-${pad(+m[2])}-${pad(+m[3])}`;
  m = /^(\d{2,3})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(s);
  if (m && ok(+m[1] + 1911, +m[2], +m[3])) return `${+m[1] + 1911}-${pad(+m[2])}-${pad(+m[3])}`;
  m = /^(\d{4})(\d{2})(\d{2})$/.exec(s);
  if (m && ok(+m[1], +m[2], +m[3])) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{3})(\d{2})(\d{2})$/.exec(s);
  if (m && ok(+m[1] + 1911, +m[2], +m[3])) return `${+m[1] + 1911}-${m[2]}-${m[3]}`;
  return "";
}
function isValidDate(s: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + "T00:00:00Z");
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}
const qEscape = (s: string) => String(s).replace(/\\/g, "\\\\").replace(/'/g, "\\'");

/* ---------- 目錄快取 ---------- */
const FOLDER_CACHE = new Map<string, { id: string; at: number }>();
function cacheGet(k: string) {
  const e = FOLDER_CACHE.get(k);
  if (!e) return "";
  if (Date.now() - e.at > FOLDER_CACHE_TTL) { FOLDER_CACHE.delete(k); return ""; }
  return e.id;
}
const cacheSet = (k: string, id: string) => FOLDER_CACHE.set(k, { id, at: Date.now() });
const cacheDel = (k: string) => FOLDER_CACHE.delete(k);

/* ---------- Drive 查詢 ---------- */
type DriveFile = { id: string; name: string; mimeType?: string; size?: string; createdTime?: string; webViewLink?: string };

async function driveList(path: string): Promise<any> {
  const r = await driveFetch(path);
  if (!r.ok) {
    const t = (await r.text()).slice(0, 200);
    const e: any = new Error(`Drive API ${r.status}：${t}`);
    e.status = r.status; throw e;
  }
  return r.json();
}
const FOLDER_MIME = "application/vnd.google-apps.folder";
const DRIVE_OPTS = "&supportsAllDrives=true&includeItemsFromAllDrives=true";

async function findFolderExact(name: string, parentId: string): Promise<string> {
  const q = `name = '${qEscape(name)}' and '${qEscape(parentId)}' in parents and mimeType = '${FOLDER_MIME}' and trashed = false`;
  const j = await driveList(`/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id,name)&pageSize=10${DRIVE_OPTS}`);
  const f = (j && j.files) || [];
  return f.length ? String(f[0].id) : "";
}
async function findFolderContains(kw: string, parentId: string) {
  const q = `name contains '${qEscape(kw)}' and '${qEscape(parentId)}' in parents and mimeType = '${FOLDER_MIME}' and trashed = false`;
  const j = await driveList(`/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id,name)&pageSize=20${DRIVE_OPTS}`);
  return ((j && j.files) || []).map((f: any) => ({ id: String(f.id), name: String(f.name || "") }));
}
async function listSubFolders(parentId: string, max = 60) {
  const q = `'${qEscape(parentId)}' in parents and mimeType = '${FOLDER_MIME}' and trashed = false`;
  const j = await driveList(`/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id,name)&pageSize=${max}&orderBy=name${DRIVE_OPTS}`);
  return ((j && j.files) || []).map((f: any) => ({ id: String(f.id), name: String(f.name || "") }));
}
async function listImages(folderId: string, max = MAX_IMAGES): Promise<DriveFile[]> {
  const out: DriveFile[] = [];
  let token = "", guard = 0;
  do {
    const q = `'${qEscape(folderId)}' in parents and trashed = false and mimeType contains 'image/'`;
    const path = `/drive/v3/files?q=${encodeURIComponent(q)}` +
      `&fields=nextPageToken,files(id,name,mimeType,size,createdTime,webViewLink)` +
      `&pageSize=100&orderBy=name${DRIVE_OPTS}` + (token ? `&pageToken=${encodeURIComponent(token)}` : "");
    const j = await driveList(path);
    for (const f of (j && j.files) || []) {
      out.push({ id: String(f.id), name: String(f.name || ""), mimeType: String(f.mimeType || ""),
        size: f.size ? String(f.size) : "", createdTime: String(f.createdTime || ""), webViewLink: String(f.webViewLink || "") });
      if (out.length >= max) return out;
    }
    token = String((j && j.nextPageToken) || "");
    guard++;
  } while (token && guard < 10);
  return out;
}

/** 列出資料夾底下的圖片（含其子資料夾一層，因為照片實際放在「編號」子夾內） */
async function listImagesDeep(folderId: string, max = MAX_IMAGES): Promise<DriveFile[]> {
  const out: DriveFile[] = [];
  const seen = new Set<string>();
  const add = (arr: DriveFile[]) => {
    for (const f of arr) {
      if (seen.has(f.id)) continue;
      seen.add(f.id);
      out.push(f);
      if (out.length >= max) return;
    }
  };
  add(await listImages(folderId, max));
  if (out.length >= max) return out;
  let subs: { id: string; name: string }[] = [];
  try { subs = await listSubFolders(folderId, 60); } catch (_) { subs = []; }
  for (const s of subs) {
    if (out.length >= max) break;
    try { add(await listImages(s.id, max - out.length)); } catch (_) { /* 略過單一子夾錯誤 */ }
  }
  return out;
}

/* ---------- 主程式 ---------- */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const started = Date.now();
  const url = new URL(req.url);
  const action = String(url.searchParams.get("action") || "").toLowerCase();

  /* 圖片代理 */
  if (req.method === "GET" && action === "image") {
    const fileId = String(url.searchParams.get("fileId") || "").trim();
    const size = String(url.searchParams.get("size") || "thumb").toLowerCase();
    if (!fileId) return json({ ok: false, error: "缺少 fileId", errorCode: "bad_file_id" }, 400);
    try {
      const full = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`;

      // 縮圖：先取 metadata 的 thumbnailLink（Google 簽章網址，免 Authorization），失敗才退回原圖
      if (size !== "full") {
        try {
          const meta = await driveList(
            `/drive/v3/files/${encodeURIComponent(fileId)}?fields=thumbnailLink,mimeType&supportsAllDrives=true`,
          );
          const tl = String((meta && meta.thumbnailLink) || "");
          if (tl) {
            const big = tl.replace(/=s\d+(-c)?$/, "=s640");
            const rt = await fetchT(big, {}, 15_000);
            if (rt.ok) {
              return new Response(rt.body, {
                status: 200,
                headers: {
                  ...CORS,
                  "Content-Type": rt.headers.get("content-type") || "image/jpeg",
                  "Cache-Control": "private, max-age=600",
                },
              });
            }
          }
        } catch (_) { /* 退回原圖 */ }
      }

      const target = full;
      let tok = await getAccessToken();
      let r = await fetchT(target, { headers: { Authorization: "Bearer " + tok.access_token } }, 20_000);
      if (r.status === 401) { CACHE = null; tok = await getAccessToken(true); r = await fetchT(target, { headers: { Authorization: "Bearer " + tok.access_token } }, 20_000); }
      if (!r.ok) { log("image_proxy_fail", { fileId, size, status: r.status }); return json({ ok: false, error: `取圖失敗（HTTP ${r.status}）`, errorCode: "image_fetch_failed" }, 502); }
      return new Response(r.body, { status: 200, headers: { ...CORS, "Content-Type": r.headers.get("content-type") || "image/jpeg", "Cache-Control": "private, max-age=600" } });
    } catch (e: any) {
      log("image_proxy_error", { fileId, size, message: String(e?.message || e) });
      return json({ ok: false, error: String(e?.message || e), errorCode: "image_proxy_error" }, 502);
    }
  }

  /* 雲端相簿：直接讀 TimeCamera App 的歸檔結構
     TimeCamera / 工程名稱 / 查驗 or 施工 / 分項工程 / 日期 or 未歸檔 / *.jpg
     路徑規則來自 shared/path-rules.json（與 App 同一份定義） */
  if (req.method === "POST" && action === "list") {
    let body: any = {};
    try { body = await req.json(); } catch (_) { body = {}; }
    const fProject = String(body.project || "").trim();
    const fCategory = String(body.category || "").trim();
    const fSubitem = String(body.subitem || "").trim();
    const fDate = String(body.date || "").trim();
    const maxItems = Math.max(1, Math.min(500, Number(body.max || 300)));
    try {
      const rootId = envOr("ROOT_FOLDER_ID", DEFAULT_ROOT_ID);
      let tcId = envOr("TIMECAMERA_FOLDER_ID", "");
      if (!tcId) {
        const q = `name = '${qEscape(PATH_RULES.rootFolder)}' and mimeType = '${FOLDER_MIME}' and trashed = false`;
        const j = await driveList(`/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id,name)&pageSize=10${DRIVE_OPTS}`);
        const f = (j && j.files) || [];
        tcId = f.length ? String(f[0].id) : "";
      }
      if (!tcId) {
        return json({ ok: true, root: { id: "", name: PATH_RULES.rootFolder }, folders: [], items: [], total: 0,
          message: `找不到 Google Drive 的「${PATH_RULES.rootFolder}」資料夾（請先用 TimeCamera App 上傳一張照片）` });
      }
      const sbUrl = envOr("SUPABASE_URL", "https://ohwzrcrmdmqnxbxjfuus.supabase.co");
      const thumbBase = `${sbUrl}/functions/v1/cloud-photos?action=image&size=thumb&fileId=`;
      const fullBase = `${sbUrl}/functions/v1/cloud-photos?action=image&size=full&fileId=`;
      const items: any[] = [];
      const folders: any[] = [];
      const seen = new Set<string>();
      const pushImg = (f: DriveFile, path: string[]) => {
        if (seen.has(f.id) || items.length >= maxItems) return;
        seen.add(f.id);
        items.push({
          fileId: f.id, fileName: f.name, folderPath: path, folderPathText: path.join(" / "),
          projectName: path[0] || "", category: path[1] || "", subitem: path[2] || "", dateFolder: path[3] || "",
          thumbUrl: thumbBase + encodeURIComponent(f.id), viewUrl: fullBase + encodeURIComponent(f.id),
          webViewLink: f.webViewLink || `https://drive.google.com/file/d/${f.id}/view`,
          mimeType: f.mimeType || "", size: f.size || "", createdTime: f.createdTime || "",
        });
      };
      const walk = async (folderId: string, path: string[], depth: number) => {
        if (items.length >= maxItems) return;
        const imgs = await listImages(folderId, Math.min(200, maxItems - items.length));
        imgs.forEach((f) => pushImg(f, path));
        if (depth >= 4) return;
        let subs: { id: string; name: string }[] = [];
        try { subs = await listSubFolders(folderId, 100); } catch (_) { subs = []; }
        for (const s of subs) {
          if (items.length >= maxItems) break;
          const np = path.concat([s.name]);
          if (depth === 3) folders.push({ id: s.id, path: np, pathText: np.join(" / ") });
          await walk(s.id, np, depth + 1);
        }
      };
      await walk(tcId, [], 0);
      // 篩選（依共用路徑規則）
      const filtered = items.filter((it) => {
        if (fProject && it.projectName !== fProject) return false;
        if (fCategory && it.category !== fCategory) return false;
        if (fSubitem && it.subitem !== fSubitem) return false;
        if (fDate && it.dateFolder !== fDate.replace(/-/g, "")) return false;
        return true;
      });
      filtered.sort((a, b) => String(b.createdTime || "").localeCompare(String(a.createdTime || "")));
      log("list_done", { total: filtered.length, folders: folders.length, ms: Date.now() - started });
      return json({
        ok: true,
        root: { id: tcId, name: PATH_RULES.rootFolder },
        rules: { categories: PATH_RULES.categories, projects: PATH_RULES.projects.map((p: any) => p.name), subitems: PATH_RULES.subitems },
        folders, items: filtered, total: filtered.length,
        message: filtered.length ? "" : "查無照片",
        ms: Date.now() - started,
      });
    } catch (e: any) {
      const code = e?.hint || e?.code || (e?.status ? `http_${e.status}` : "unknown");
      log("list_failed", { code, message: String(e?.message || e) });
      return json({ ok: false, error: String(e?.message || e), errorCode: code, items: [], folders: [], total: 0 }, e?.fatal ? 401 : 502);
    }
  }

  if (req.method !== "POST") return json({ ok: false, error: "只接受 POST（查詢）或 GET?action=image（取圖）", errorCode: "method_not_allowed" }, 405);

  let body: any = {};
  try { body = await req.json(); } catch (e: any) { return json({ ok: false, error: "無法解析 JSON：" + String(e?.message || e), errorCode: "bad_json" }, 400); }
  const act = String(body.action || "search").toLowerCase();
  if (act !== "search") return json({ ok: false, error: `不支援的 action：${act}`, errorCode: "bad_action" }, 400);

  const rawSheetId = String(body.sheetId || "").trim();
  const rawDate = String(body.date || "").trim();
  const rawWorkItem = String(body.headerWorkItem || "").trim();
  const rawNo = String(body.inspectionNo || "").trim();
  const allowOtherSheets = body.allowOtherSheets === true;
  const maxPerLevel = Math.max(1, Math.min(200, Number(body.maxPerLevel || 100)));

  const sheetId = normSheetId(rawSheetId);
  const workItem = normWorkItem(rawWorkItem);
  const inspectionNo = normNo(rawNo);
  const rawNoTrim = rawNo.replace(/\s+/g, "");
  const noToken = tokenOf(rawNo);

  // 日期已改為「選填過濾」：有給才做舊路徑相容查詢，格式錯也不擋（僅忽略）
  const dateRaw = normDate(rawDate);
  const date = dateRaw && isValidDate(dateRaw) ? dateRaw : "";

  if (!sheetId) return json({ ok: false, error: "sheetId（表識別）不可為空", errorCode: "bad_sheet_id" }, 400);
  if (!inspectionNo) return json({ ok: false, error: "inspectionNo（查驗編號）不可為空", errorCode: "bad_inspection_no" }, 400);

  const rootId = envOr("ROOT_FOLDER_ID", DEFAULT_ROOT_ID);
  const sheetKey = sheetKeyOf(sheetId, workItem);
  const levels: any[] = [];
  const results: any[] = [];
  const seen = new Set<string>();
  const sbUrl = envOr("SUPABASE_URL", "https://ohwrzcrmdmqnxbxjfuus.supabase.co");
  const thumbBase = `${sbUrl}/functions/v1/cloud-photos?action=image&size=thumb&fileId=`;
  const fullBase = `${sbUrl}/functions/v1/cloud-photos?action=image&size=full&fileId=`;

  function push(f: DriveFile, matchedBy: string, folderName: string, note: string) {
    if (seen.has(f.id)) return;
    seen.add(f.id);
    results.push({
      fileId: f.id, fileName: f.name, matchedBy,
      thumbUrl: thumbBase + encodeURIComponent(f.id),
      viewUrl: fullBase + encodeURIComponent(f.id),
      webViewLink: f.webViewLink || `https://drive.google.com/file/d/${f.id}/view`,
      mimeType: f.mimeType || "", size: f.size || "", createdTime: f.createdTime || "",
      folderName, dateFolder: folderName, note,
    });
  }

  let sheetFolderId = "", targetFolderId = "", legacyDateFolderId = "";

  try {
    /* 找表資料夾：{sheetId}_{headerWorkItem} */
    const ckSheet = rootId + "/" + sheetKey;
    sheetFolderId = cacheGet(ckSheet);
    if (!sheetFolderId) {
      sheetFolderId = await findFolderExact(sheetKey, rootId);
      if (!sheetFolderId) {
        const cands = await findFolderContains(sheetId, rootId);
        if (cands.length) {
          const pref = cands.filter((c) => c.name.indexOf(sheetId) === 0);
          sheetFolderId = (pref[0] || cands[0]).id;
        }
      }
      if (sheetFolderId) cacheSet(ckSheet, sheetFolderId);
    }
    if (!sheetFolderId) {
      // 舊資料沒有「表資料夾」，不提早 return，繼續往下跑舊路徑相容（L1b / L1c / L2 / L3）
      log("search_no_sheet_folder", { sheetId, workItem, sheetKey, inspectionNo });
      levels.push({ level: "L1", matchedBy: "exact_folder", count: 0, note: "找不到這張表的資料夾，改查舊路徑" });
    }

    /* L1 精準路徑：表資料夾 → 編號資料夾（無日期層） */
    if (sheetFolderId) {
      const ckNo = sheetFolderId + "/" + inspectionNo;
      targetFolderId = cacheGet(ckNo);
      if (!targetFolderId) {
        targetFolderId = await findFolderExact(inspectionNo, sheetFolderId);
        if (!targetFolderId) {
          const alt = inspectionNo.replace(/_/g, "");
          if (alt && alt !== inspectionNo) targetFolderId = await findFolderExact(alt, sheetFolderId);
        }
        if (targetFolderId) cacheSet(ckNo, targetFolderId);
      }
      if (targetFolderId) {
        const imgs = await listImages(targetFolderId, maxPerLevel);
        imgs.forEach((f) => push(f, "exact_folder", inspectionNo, ""));
        levels.push({ level: "L1", matchedBy: "exact_folder", count: imgs.length });
      } else {
        levels.push({ level: "L1", matchedBy: "exact_folder", count: 0, note: "找不到編號資料夾" });
      }
    }

    /* L1b 舊路徑相容：
       (a) 表資料夾 → 日期資料夾 → 編號資料夾
       (b) 舊版結構 ROOT/V2/<日期>/<編號>（drive.js V2_FOLDER）
       (c) 最原始結構 ROOT/<日期>/<編號>
       只在有給日期時嘗試，找不到就跳過。 */
    if (results.length < maxPerLevel && date) {
      let n = 0;
      const tried: any[] = [];

      /* (a) 表資料夾 → 日期 → 編號 */
      if (sheetFolderId) {
        const ckLegacyDate = sheetFolderId + "/" + date;
        legacyDateFolderId = cacheGet(ckLegacyDate);
        if (!legacyDateFolderId) {
          legacyDateFolderId = await findFolderExact(date, sheetFolderId);
          if (legacyDateFolderId) cacheSet(ckLegacyDate, legacyDateFolderId);
        }
        if (legacyDateFolderId) {
          let legacyNoId = await findFolderExact(inspectionNo, legacyDateFolderId);
          if (!legacyNoId) {
            const alt = inspectionNo.replace(/_/g, "");
            if (alt && alt !== inspectionNo) legacyNoId = await findFolderExact(alt, legacyDateFolderId);
          }
          if (legacyNoId) {
            const imgs = await listImages(legacyNoId, maxPerLevel - results.length);
            imgs.forEach((f) => { push(f, "legacy_date_folder", date, `舊路徑（表/日期/${date}/編號）`); n++; });
            tried.push({ where: `表/${date}`, count: imgs.length });
          }
        }
      }

      /* (b) ROOT/V2/<日期>/<編號> */
      if (results.length < maxPerLevel && n === 0) {
        const ckV2 = rootId + "/__V2__";
        let v2Id = cacheGet(ckV2);
        if (!v2Id) {
          v2Id = await findFolderExact("V2", rootId);
          if (v2Id) cacheSet(ckV2, v2Id);
        }
        if (v2Id) {
          const dupId = await findFolderExact(date, v2Id);
          if (dupId) {
            let noId = await findFolderExact(inspectionNo, dupId);
            if (!noId) {
              const alt = inspectionNo.replace(/_/g, "");
              if (alt && alt !== inspectionNo) noId = await findFolderExact(alt, dupId);
            }
            if (noId) {
              const imgs = await listImages(noId, maxPerLevel - results.length);
              imgs.forEach((f) => { push(f, "legacy_flat_date", date, `舊版結構（V2/日期/${date}/編號）`); n++; });
              tried.push({ where: `V2/${date}`, count: imgs.length });
            }
          }
        }
      }

      /* (c) ROOT/<日期>/<編號>（最原始結構） */
      if (results.length < maxPerLevel && n === 0) {
        const ckFlat = rootId + "/" + date;
        let flatId = cacheGet(ckFlat);
        if (!flatId) {
          flatId = await findFolderExact(date, rootId);
          if (flatId) cacheSet(ckFlat, flatId);
        }
        if (flatId) {
          let noId = await findFolderExact(inspectionNo, flatId);
          if (!noId) {
            const alt = inspectionNo.replace(/_/g, "");
            if (alt && alt !== inspectionNo) noId = await findFolderExact(alt, flatId);
          }
          if (noId) {
            const imgs = await listImages(noId, maxPerLevel - results.length);
            imgs.forEach((f) => { push(f, "legacy_flat_date", date, `最原始結構（日期/${date}/編號）`); n++; });
            tried.push({ where: date, count: imgs.length });
          }
        }
      }

      levels.push({ level: "L1b", matchedBy: "legacy_date_folder", count: n, tried });
    }

    /* L1c 舊版扁平結構（精準比對未命中時也試）：ROOT/V2 → 所有日期子夾 → 比對編號 */
    if (results.length === 0) {
      let n = 0;
      const ckV2 = rootId + "/__V2__";
      let v2Id = cacheGet(ckV2);
      if (!v2Id) {
        v2Id = await findFolderExact("V2", rootId);
        if (v2Id) cacheSet(ckV2, v2Id);
      }
      if (v2Id) {
        const dayFolders = await listSubFolders(v2Id, 60);
        for (const d of dayFolders) {
          if (results.length >= maxPerLevel) break;
          if (!isLegacyDateFolder(d.name)) continue;
          let noId = await findFolderExact(inspectionNo, d.id);
          if (!noId) {
            const alt = inspectionNo.replace(/_/g, "");
            if (alt && alt !== inspectionNo) noId = await findFolderExact(alt, d.id);
          }
          if (noId) {
            const imgs = await listImages(noId, maxPerLevel - results.length);
            imgs.forEach((f) => { push(f, "legacy_date_folder", d.name, `舊版結構（V2/${d.name}/編號），日期不同請確認`); n++; });
          }
        }
      }
      if (n || v2Id) levels.push({ level: "L1c", matchedBy: "legacy_no_date", count: n });
    }

    /* L1d 同表、不限日期（規格第三層）：在表資料夾底下掃各子夾的編號子夾
       因應「查驗日期與拍照日期差一天」的情況，命中時標註「日期不同，請確認」 */
    if (results.length === 0 && sheetFolderId) {
      let n = 0;
      const subs = await listSubFolders(sheetFolderId, 60);
      for (const d of subs) {
        if (results.length >= maxPerLevel) break;
        let noId = await findFolderExact(inspectionNo, d.id);
        if (!noId) {
          const alt = inspectionNo.replace(/_/g, "");
          if (alt && alt !== inspectionNo) noId = await findFolderExact(alt, d.id);
        }
        if (noId) {
          const imgs = await listImages(noId, maxPerLevel - results.length);
          imgs.forEach((f) => { push(f, "other_date_same_sheet", d.name, `同表但日期為 ${d.name}，日期不同請確認`); n++; });
        }
      }
      levels.push({ level: "L1d", matchedBy: "other_date_same_sheet", count: n });
    }

    /* L2 同表、放寬編號比對（含舊日期子夾） */
    if (results.length < maxPerLevel && sheetFolderId) {
      const all = await listImagesDeep(sheetFolderId, MAX_IMAGES);
      let n = 0;
      for (const f of all) {
        if (results.length >= maxPerLevel) break;
        if (noToken && tokenOf(f.name).indexOf(noToken) >= 0) { push(f, "name_match", "", ""); n++; }
      }
      levels.push({ level: "L2", matchedBy: "name_match", count: n });
    } else levels.push({ level: "L2", matchedBy: "name_match", count: 0, note: sheetFolderId ? "已達上限，略過" : "無表資料夾" });

    /* L3 跨表（需明確開啟） */
    if (allowOtherSheets && results.length < maxPerLevel) {
      const allSheets = await listSubFolders(rootId, 100);
      let n = 0;
      for (const s of allSheets) {
        if (s.id === sheetFolderId) continue;
        if (results.length >= maxPerLevel) break;
        let imgs: DriveFile[] = [];
        try { imgs = await listImagesDeep(s.id, 200); } catch (_) { continue; }
        for (const f of imgs) {
          if (results.length >= maxPerLevel) break;
          if (noToken && tokenOf(f.name).indexOf(noToken) >= 0) { push(f, "other_sheet", s.name, `來自其他表（${s.name}），請確認`); n++; }
        }
      }
      levels.push({ level: "L3", matchedBy: "other_sheet", count: n });
    }

    log("search_done", { sheetId, sheetKey, date, inspectionNo, total: results.length, levels: levels.map((l) => `${l.level}:${l.count}`).join(","), ms: Date.now() - started });

    return json({
      ok: true,
      query: { sheetId, sheetKey, date, headerWorkItem: workItem, inspectionNo, rawNoTrim, allowOtherSheets },
      folder: { sheetFolderId, targetFolderId, dateFolderId: legacyDateFolderId },
      results, levels,
      message: results.length ? "" : "查無照片",
      ms: Date.now() - started,
    });
  } catch (e: any) {
    const code = e?.hint || e?.code || (e?.status ? `http_${e.status}` : "unknown");
    log("search_failed", { code, status: e?.status || 0, message: String(e?.message || e) });
    return json({
      ok: false, error: String(e?.message || e), errorCode: code, fatal: !!e?.fatal,
      query: { sheetId, sheetKey, date, headerWorkItem: workItem, inspectionNo, rawNoTrim },
      results: [], levels, ms: Date.now() - started,
    }, e?.fatal ? 401 : 502);
  }
});
