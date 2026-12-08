/* v2/drive.js — V2 的 Google Drive 存檔層（2026-12-08 強化版）
 * ------------------------------------------------------------------
 * 路徑規則：
 *   查驗助手 / V2 / <紀錄表編號> / <日期 YYYY-MM-DD> / <檔名>.jpg
 *
 * 本次強化（對應「Google Drive 串接四項檢查」）：
 *   ① 資料夾防重複建立：先 files.list 依 name + parents + mimeType 查詢，
 *      查不到才建立；查到的 folderId 快取在記憶體 + localStorage。
 *   ② 批次上傳控制並行數（預設 2），429 / 5xx 走指數退避重試，
 *      每張照片的成功／失敗狀態獨立回傳。
 *   ③ 憑證全部留在伺服器端（Supabase Edge Function），前端零憑證。
 *   ④ 錯誤訊息一律轉成看得懂的中文，並帶 hint 供 UI 判斷。
 *
 * 依賴：assets/gdrive.js、assets/gdrive-token.js、assets/gdrive-photo.js
 * ------------------------------------------------------------------ */
(function (global) {
  "use strict";

  var APP_ROOT_ID = "1Yo206w458erPjzUeerM5HKD0i4LudG3N"; // 查驗助手
  var V2_FOLDER = "V2";
  var TRASH_FOLDER = "_已刪除暫存";
  var PHOTO = null;
  var ready = false;
  var connecting = null;

  /* ---------- 並行與重試參數 ---------- */
  var CONCURRENCY = 2;          // 一次最多 2 張（手機記憶體友善）
  var MAX_RETRY = 4;            // 429 / 5xx 最多重試 4 次
  var BASE_DELAY = 700;         // 指數退避基準 700ms → 0.7/1.4/2.8/5.6s

  /* ---------- 資料夾 ID 快取 ---------- */
  var FOLDER_CACHE_KEY = "v2-drive-folders-v1";
  var folderMem = null;

  function loadFolderCache() {
    if (folderMem) return folderMem;
    folderMem = {};
    try {
      var raw = localStorage.getItem(FOLDER_CACHE_KEY);
      if (raw) folderMem = JSON.parse(raw) || {};
    } catch (e) { folderMem = {}; }
    return folderMem;
  }

  function saveFolderCache() {
    try { localStorage.setItem(FOLDER_CACHE_KEY, JSON.stringify(folderMem || {})); } catch (e) {}
  }

  function cacheKey(name, parentId) {
    return String(parentId || "root") + "|" + String(name || "");
  }

  function getCachedFolder(name, parentId) {
    var c = loadFolderCache();
    return c[cacheKey(name, parentId)] || "";
  }

  function setCachedFolder(name, parentId, id) {
    if (!id) return;
    var c = loadFolderCache();
    c[cacheKey(name, parentId)] = id;
    saveFolderCache();
  }

  function clearFolderCache() {
    folderMem = {};
    try { localStorage.removeItem(FOLDER_CACHE_KEY); } catch (e) {}
  }

  function mod() {
    if (PHOTO) return PHOTO;
    PHOTO = global.GDrivePhoto || null;
    return PHOTO;
  }

  function configure() {
    var P = mod();
    if (!P) return false;
    if (P.setParentRoot) P.setParentRoot("查驗助手");
    if (P.setPhotoRoot) P.setPhotoRoot(V2_FOLDER);
    if (P.setParentId) P.setParentId(APP_ROOT_ID);
    return true;
  }

  /* ---------- 錯誤訊息中文化 ---------- */
  function friendly(e) {
    var m = e && e.message ? String(e.message) : String(e || "");
    var code = (e && e.code) || "";
    var hint = (e && e.hint) || "";

    if (hint === "test_user_not_added" || /access_denied|測試使用者|test user/i.test(m)) {
      return { zh: "授權被拒絕：應用程式仍在「測試中」模式，只有「測試使用者」名單內的 Google 帳號能授權。請到 Google Cloud Console → OAuth 同意畫面 → 測試使用者，把這個 Gmail 加入。", hint: "test_user_not_added" };
    }
    if (hint === "redirect_uri_mismatch" || /redirect_uri_mismatch/i.test(m)) {
      return { zh: "重新導向網址不符：程式送出的 redirect_uri 與 Google Cloud Console 登錄的不一致（含 https://、結尾斜線、路徑都要完全相同）。", hint: "redirect_uri_mismatch" };
    }
    if (hint === "refresh_token_expired" || /invalid_grant.*expir|7 天|七天/i.test(m)) {
      return { zh: "Refresh Token 已過期：測試模式的授權預設 7 天失效。請按「重新授權」取得新的權杖。", hint: "refresh_token_expired" };
    }
    if (hint === "refresh_token_revoked" || /revoked|已撤銷/i.test(m)) {
      return { zh: "Refresh Token 已被撤銷：可能有人在 Google 帳號安全性頁面移除了本應用程式的存取權。請按「重新授權」。", hint: "refresh_token_revoked" };
    }
    if (hint === "invalid_grant_generic" || /invalid_grant/i.test(m)) {
      return { zh: "Refresh Token 無效：可能已撤銷、或在多處同時刷新、或伺服器時間偏差過大。請按「重新授權」。", hint: "invalid_grant" };
    }
    if (hint === "client_secret_mismatch" || /invalid_client.*secret|client secret is invalid/i.test(m)) {
      return { zh: "OAuth 憑證不符：GOOGLE_CLIENT_SECRET 與 GOOGLE_CLIENT_ID 不屬於同一個用戶端，或 Secret 已被重置。", hint: "client_secret_mismatch" };
    }
    if (hint === "client_id_not_found" || /invalid_client/i.test(m)) {
      return { zh: "OAuth 用戶端不存在：GOOGLE_CLIENT_ID 有誤或該用戶端已被刪除。", hint: "client_id_not_found" };
    }
    if (hint === "insufficient_scope" || /insufficient|invalid_scope|權限不足/i.test(m)) {
      return { zh: "授權範圍不足：目前的授權不含 Google Drive 寫入權限。舊權杖不會自動取得新權限，必須重新走一次完整授權。", hint: "insufficient_scope" };
    }
    if (hint === "rate_limit" || /rate limit|429|too many/i.test(m)) {
      return { zh: "Google 請求過於頻繁（速率限制）：系統已自動重試，若持續失敗請稍候再試。", hint: "rate_limit" };
    }
    if (/storageQuota|quota/i.test(m)) {
      return { zh: "Google Drive 空間不足，請清理後再試。", hint: "quota" };
    }
    if (/SERVICE_DISABLED|has not been used|not enabled/i.test(m)) {
      return { zh: "Google Drive API 尚未啟用：請到 Google Cloud Console → API 和服務 → 啟用 Google Drive API。", hint: "api_disabled" };
    }
    if (/Drive API 403|\b403\b/.test(m)) {
      return { zh: "權限不足或 Drive API 未啟用（403）：" + m.replace(/^Drive API 403：/, ""), hint: "forbidden" };
    }
    if (/Drive API 401|\b401\b|授權已過期/.test(m)) {
      return { zh: "授權已過期，請重新連線 Google Drive。", hint: "unauthorized" };
    }
    if (/Drive API 404|\b404\b/.test(m)) {
      return { zh: "找不到目標資料夾或檔案（404），請重試。", hint: "not_found" };
    }
    if (/Failed to fetch|NetworkError|network error|網路錯誤/i.test(m)) {
      return { zh: "網路錯誤，請確認連線後重試。", hint: "network" };
    }
    if (/MISSING_ENV|TOKEN_FETCH_FAILED|無法取得 Google 存取權杖/i.test(m)) {
      return { zh: "伺服器端 Google 憑證未設定或失效：" + m, hint: "server_config" };
    }
    return { zh: m || "未知錯誤", hint: code || "unknown" };
  }

  function wrapErr(e) {
    var f = friendly(e);
    var err = new Error(f.zh);
    err.hint = f.hint;
    err.code = (e && e.code) || f.hint;
    err.raw = e;
    return err;
  }

  /* ---------- 連線 ---------- */
  function connect() {
    if (connecting) return connecting;
    if (!configure()) return Promise.reject(wrapErr(new Error("Drive 模組未載入")));
    var G = global.GDrive;
    if (!G) return Promise.reject(wrapErr(new Error("Drive 模組未載入")));
    var fn = G.silentConnect || G.connect;
    if (typeof fn !== "function") return Promise.reject(wrapErr(new Error("Drive 模組不支援連線")));
    connecting = fn.call(G)
      .then(function () { ready = true; return true; })
      .catch(function (e) { connecting = null; throw wrapErr(e); });
    return connecting;
  }

  function isReady() { return ready; }

  /* ---------- 資料夾：先查再建（防重複） ---------- */
  function ensureFolder(name, parentId) {
    var P = mod();
    if (!P || !P.ensureNamedFolder) return Promise.reject(wrapErr(new Error("Drive 模組未載入")));
    var cached = getCachedFolder(name, parentId);
    if (cached) return Promise.resolve(cached);
    return P.ensureNamedFolder(name, parentId).then(function (id) {
      setCachedFolder(name, parentId, id);
      return id;
    }).catch(function (e) { throw wrapErr(e); });
  }

  /* ---------- 工具 ---------- */
  function dataUrlToBlob(dataUrl) {
    var p = String(dataUrl).split(",");
    var mime = (p[0].match(/:(.*?);/) || [])[1] || "image/jpeg";
    var bin = atob(p[1] || "");
    var u8 = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return new Blob([u8], { type: mime });
  }

  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  function isRetryable(e) {
    // 致命錯誤（invalid_grant / invalid_client / 權杖撤銷）：絕不重試
    if (e && (e.fatal === true || e.code === "invalid_grant" || e.code === "invalid_client")) return false;
    var st = e && e.status;
    if (st === 429 || st === 500 || st === 502 || st === 503 || st === 504) return true;
    var m = e && e.message ? String(e.message) : "";
    return /429|rate limit|too many|Failed to fetch|NetworkError|network error/i.test(m);
  }

  /* ---------- 上傳一張（含指數退避重試） ---------- */
  function uploadOne(rec, folderNo, attempt) {
    var P = mod();
    if (!P || !rec || !rec.dataUrl) return Promise.resolve({ ok: false, skipped: true, reason: "沒有照片內容" });
    var n = attempt || 0;
    var no = String(folderNo || rec.sheetNo || "").trim();
    var date = rec.date || "";

    return connect().then(function () {
      return ensureFolder(V2_FOLDER, APP_ROOT_ID).then(function (v2Id) {
        var p = no ? ensureFolder(no, v2Id) : Promise.resolve(v2Id);
        return p.then(function (noId) {
          return ensureFolder(date || "_no-date", noId).then(function (dayId) {
            var meta = { name: rec.name || (rec.id + ".jpg"), parents: [dayId] };
            var form = new FormData();
            form.append("metadata", new Blob([JSON.stringify(meta)], { type: "application/json" }));
            form.append("file", dataUrlToBlob(rec.dataUrl), meta.name);
            return P.uploadMultipart(form, "id,name,webViewLink,size").then(function (j) {
              return {
                ok: true,
                id: j.id,
                name: j.name,
                webViewLink: j.webViewLink || ("https://drive.google.com/file/d/" + j.id + "/view"),
                path: "查驗助手/V2/" + (no ? no + "/" : "") + date + "/" + j.name
              };
            });
          });
        });
      });
    }).catch(function (e) {
      if (n < MAX_RETRY && isRetryable(e)) {
        var wait = BASE_DELAY * Math.pow(2, n) + Math.floor(Math.random() * 300);
        return sleep(wait).then(function () { return uploadOne(rec, folderNo, n + 1); });
      }
      var w = wrapErr(e);
      return { ok: false, error: w.message, hint: w.hint, retries: n };
    });
  }

  /* ---------- 批次上傳：控制並行數，逐筆回報狀態 ---------- */
  function uploadMany(recs, folderNo, opts) {
    var arr = (recs || []).slice();
    if (!arr.length) return Promise.resolve({ total: 0, ok: 0, fail: 0, results: [] });

    opts = opts || {};
    var limit = Math.max(1, Math.min(3, Number(opts.concurrency || CONCURRENCY)));
    var onProgress = typeof opts.onProgress === "function" ? opts.onProgress : function () {};

    var results = new Array(arr.length);
    var cursor = 0;
    var doneCount = 0;

    function worker() {
      if (cursor >= arr.length) return Promise.resolve();
      var idx = cursor++;
      var rec = arr[idx];
      return uploadOne(rec, folderNo).then(function (r) {
        results[idx] = r;
        if (r && r.ok) {
          rec.driveId = r.id;
          rec.driveName = r.name;
          rec.driveLink = r.webViewLink;
          rec.drivePath = r.path;
          rec.driveError = "";
        } else {
          rec.driveError = (r && r.error) || "上傳失敗";
        }
        doneCount++;
        onProgress({ done: doneCount, total: arr.length, index: idx, result: r });
        return worker();
      });
    }

    var workers = [];
    for (var i = 0; i < limit; i++) workers.push(worker());

    return Promise.all(workers).then(function () {
      var ok = 0, fail = 0;
      for (var k = 0; k < results.length; k++) {
        if (results[k] && results[k].ok) ok++; else fail++;
      }
      var out = { total: arr.length, ok: ok, fail: fail, results: results };
      global.V2DRIVE_LAST = out;
      return out;
    });
  }

  /* ---------- 軟刪除隔離 ---------- */
  function trashFile(rec) {
    var P = mod();
    if (!P || !rec || !rec.driveId) return Promise.resolve(false);
    return connect().then(function () {
      return ensureFolder(V2_FOLDER, APP_ROOT_ID).then(function (v2Id) {
        return ensureFolder(TRASH_FOLDER, v2Id).then(function (trashId) {
          var body = { addParents: [trashId], name: "[DELETED]_" + (rec.name || "photo.jpg") };
          return P.updateFile(rec.driveId, body).then(function () { return true; });
        });
      });
    }).catch(function () { return false; });
  }

  /* ---------- 診斷（給設定頁用） ---------- */
  function diagnose() {
    var out = { steps: [], ok: false };
    function step(name, ok, detail) { out.steps.push({ name: name, ok: !!ok, detail: detail || "" }); }

    var G = global.GDrive, T = global.GDriveToken;
    step("Drive 模組載入", !!G, G ? "已載入" : "缺少 assets/gdrive.js");
    step("Token 模組載入", !!T, T ? "已載入" : "缺少 assets/gdrive-token.js");

    if (!T || !T.getToken) { out.summary = "Token 模組未載入，無法診斷"; return Promise.resolve(out); }

    return T.getToken().then(function (tok) {
      step("取得 access token", !!tok, tok ? "成功（長度 " + String(tok).length + "）" : "失敗");
      return G.api("/drive/v3/about?fields=user(emailAddress,displayName),storageQuota(limit,usage)", { silent: true });
    }).then(function (j) {
      var u = (j && j.user) || {};
      step("Drive about.get", true, (u.emailAddress || "未知帳號"));
      var q = (j && j.storageQuota) || {};
      if (q.limit) {
        var used = Number(q.usage || 0), lim = Number(q.limit || 0);
        step("儲存空間", used < lim, Math.round(used / 1048576) + " MB / " + Math.round(lim / 1048576) + " MB");
      }
      return G.api("/drive/v3/files?pageSize=1&fields=files(id,name)", { silent: true });
    }).then(function () {
      step("files.list", true, "可讀取檔案清單");
      return ensureFolder(V2_FOLDER, APP_ROOT_ID);
    }).then(function (id) {
      step("資料夾查詢／建立", !!id, "V2 folderId=" + id);
      out.ok = out.steps.every(function (s) { return s.ok; });
      out.summary = out.ok ? "全部通過" : "有步驟失敗，請看明細";
      return out;
    }).catch(function (e) {
      var w = wrapErr(e);
      step("Drive API 呼叫", false, w.message);
      out.ok = false;
      out.summary = w.message;
      out.hint = w.hint;
      return out;
    });
  }

  global.V2DRIVE = {
    connect: connect,
    isReady: isReady,
    uploadOne: uploadOne,
    uploadMany: uploadMany,
    trashFile: trashFile,
    diagnose: diagnose,
    ensureFolder: ensureFolder,
    clearFolderCache: clearFolderCache,
    friendly: friendly,
    TRASH_FOLDER: TRASH_FOLDER,
    folder: V2_FOLDER,
    rootId: APP_ROOT_ID,
    pathLabel: "查驗助手 / " + V2_FOLDER,
    CONCURRENCY: CONCURRENCY
  };
})(typeof window !== "undefined" ? window : this);
