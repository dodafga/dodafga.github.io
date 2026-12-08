/* v2/drive.js — V2 的 Google Drive 存檔層（2026-12-08 後端 API 版）
 * ------------------------------------------------------------------
 * 架構改變（對應「照片上傳 API 與後端流程」規格）：
 *   前端不再直接呼叫 Google Drive API 上傳照片，
 *   改為把檔案 POST 到後端 Edge Function `photos-upload`：
 *
 *     POST {SUPABASE_URL}/functions/v1/photos-upload
 *     multipart/form-data
 *       date      YYYY-MM-DD
 *       pileNo    樁號（後端會清洗非法字元）
 *       files[]   影像檔
 *       clientFileIdsJson  ["id1","id2",...]（逐筆對應）
 *
 *   後端負責：驗證 → 換 token → 查建資料夾（date → pileNo）→ 上傳 → 逐筆回報
 *   前端只負責：收集資料、顯示進度、把成功／失敗狀態寫回紀錄。
 *
 *   憑證（CLIENT_SECRET / REFRESH_TOKEN）永遠不進瀏覽器。
 *
 * 保留的公開介面（cam.js 不需改動）：
 *   V2DRIVE.uploadMany(recs, folderNo, opts)
 *   V2DRIVE.uploadOne(rec, folderNo)
 *   V2DRIVE.trashFile(rec)
 *   V2DRIVE.diagnose()
 *   V2DRIVE.ensureFolder(name, parentId)   ← 仍走前端 Drive（僅診斷用）
 *   V2DRIVE.clearFolderCache()
 *   V2DRIVE.friendly(e)
 * ------------------------------------------------------------------ */
(function (global) {
  "use strict";

  var APP_ROOT_ID = "1Yo206w458erPjzUeerM5HKD0i4LudG3N"; // 查驗助手
  var V2_FOLDER = "V2";
  var TRASH_FOLDER = "_已刪除暫存";

  var SUPABASE_URL = "https://ohwrzcrmdmqnxbxjfuus.supabase.co";
  var PUBLISHABLE_KEY = "sb_publishable_QRBZ59wj7F4iTJTCraJzHQ_SvL8AbMv";
  var UPLOAD_URL = SUPABASE_URL + "/functions/v1/photos-upload";

  var PHOTO = null;
  var ready = false;
  var connecting = null;

  /* ---------- 並行與重試參數 ---------- */
  var CONCURRENCY = 2;          // 一次最多 2 張
  var MAX_RETRY = 3;            // 429 / 5xx / 網路 最多重試 3 次
  var BASE_DELAY = 700;         // 指數退避基準 700ms

  /* ---------- 資料夾 ID 快取（僅前端 Drive 診斷用） ---------- */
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
    if (hint === "invalid_grant_generic" || hint === "invalid_grant" || /invalid_grant/i.test(m)) {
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
    if (hint === "bad_date") return { zh: m, hint: "bad_date" };
    if (hint === "bad_pile_no") return { zh: m, hint: "bad_pile_no" };
    if (hint === "bad_mime") return { zh: m, hint: "bad_mime" };
    if (hint === "file_too_large") return { zh: m, hint: "file_too_large" };
    if (hint === "too_many_files") return { zh: m, hint: "too_many_files" };
    if (hint === "no_file") return { zh: m, hint: "no_file" };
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

  /* ---------- 連線（僅前端 Drive 診斷用） ---------- */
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

  /* ---------- 資料夾：先查再建（僅前端 Drive 診斷用） ---------- */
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
    if (e && (e.fatal === true || e.code === "invalid_grant" || e.code === "invalid_client")) return false;
    var st = e && e.status;
    if (st === 429 || st === 500 || st === 502 || st === 503 || st === 504) return true;
    var m = e && e.message ? String(e.message) : "";
    return /429|rate limit|too many|Failed to fetch|NetworkError|network error|timeout/i.test(m);
  }

  /* ---------- 呼叫後端上傳 API ---------- */
  function postUpload(date, pileNo, items) {
    var form = new FormData();
    form.append("date", date);
    form.append("pileNo", pileNo);

    var ids = [];
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      var blob = dataUrlToBlob(it.dataUrl);
      var fname = it.name || ("photo_" + i + ".jpg");
      form.append("files", blob, fname);
      ids.push(String(it.clientFileId || it.id || fname));
    }
    form.append("clientFileIdsJson", JSON.stringify(ids));

    return fetch(UPLOAD_URL, {
      method: "POST",
      headers: {
        "apikey": PUBLISHABLE_KEY,
        "Authorization": "Bearer " + PUBLISHABLE_KEY
      },
      body: form
    }).then(function (r) {
      return r.text().then(function (txt) {
        var j = null;
        try { j = JSON.parse(txt); } catch (e) { j = null; }
        if (!j) {
          var err = new Error("後端回應無法解析（HTTP " + r.status + "）：" + String(txt).slice(0, 200));
          err.status = r.status;
          throw err;
        }
        if (!r.ok && !j.results) {
          var e2 = new Error(j.error || ("HTTP " + r.status));
          e2.status = r.status;
          e2.code = j.errorCode || "";
          e2.hint = j.errorCode || "";
          e2.fatal = !!j.fatal;
          throw e2;
        }
        return j;
      });
    });
  }

  /* ---------- 上傳一張（單張走同一支 API） ---------- */
  function uploadOne(rec, folderNo) {
    if (!rec || !rec.dataUrl) return Promise.resolve({ ok: false, skipped: true, reason: "沒有照片內容" });
    var no = String(folderNo || rec.sheetNo || "").trim();
    var date = rec.date || "";
    if (!date) return Promise.resolve({ ok: false, error: "缺少拍攝日期（date）", hint: "bad_date" });
    if (!no) return Promise.resolve({ ok: false, error: "缺少樁號（pileNo）", hint: "bad_pile_no" });

    var item = {
      id: rec.id,
      clientFileId: rec.id,
      name: rec.name || (rec.id + ".jpg"),
      dataUrl: rec.dataUrl
    };

    return postUpload(date, no, [item]).then(function (j) {
      var r0 = (j.results && j.results[0]) || null;
      if (r0 && r0.status === "success") {
        var basePath = (j.folder && j.folder.path)
          ? ("查驗助手/V2/" + j.folder.path)
          : ("查驗助手/V2/" + date + "/" + no);
        return {
          ok: true,
          id: r0.fileId,
          name: r0.name,
          webViewLink: r0.webViewLink,
          path: basePath + "/" + r0.name
        };
      }
      return {
        ok: false,
        error: (r0 && r0.message) || j.error || "上傳失敗",
        hint: (r0 && r0.errorCode) || j.errorCode || "unknown"
      };
    }).catch(function (e) {
      var w = wrapErr(e);
      return { ok: false, error: w.message, hint: w.hint };
    });
  }

  /* ---------- 批次上傳：分批送後端，逐筆回報 ---------- */
  function uploadMany(recs, folderNo, opts) {
    var arr = (recs || []).slice();
    if (!arr.length) return Promise.resolve({ total: 0, ok: 0, fail: 0, results: [] });

    opts = opts || {};
    var batchSize = Math.max(1, Math.min(3, Number(opts.concurrency || CONCURRENCY)));
    var onProgress = typeof opts.onProgress === "function" ? opts.onProgress : function () {};

    var no = String(folderNo || (arr[0] && arr[0].sheetNo) || "").trim();
    var results = new Array(arr.length);
    var doneCount = 0;

    // 依日期分組（同一批必須同 date，因為 API 一次只收一個 date）
    var groups = {};
    var order = [];
    for (var i = 0; i < arr.length; i++) {
      var d = arr[i].date || "";
      if (!groups[d]) { groups[d] = []; order.push(d); }
      groups[d].push(i);
    }

    function report(idx, r) {
      results[idx] = r;
      var rec = arr[idx];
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
    }

    function sendBatch(date, idxs, attempt) {
      var n = attempt || 0;
      var items = idxs.map(function (idx) {
        var rec = arr[idx];
        return {
          id: rec.id,
          clientFileId: rec.id,
          name: rec.name || (rec.id + ".jpg"),
          dataUrl: rec.dataUrl
        };
      });

      return postUpload(date, no, items).then(function (j) {
        var rs = j.results || [];
        // 後端會清洗樁號（空白→底線、非法字元→底線），顯示路徑要用後端回傳的實際資料夾
        var basePath = (j.folder && j.folder.path)
          ? ("查驗助手/V2/" + j.folder.path)
          : ("查驗助手/V2/" + date + "/" + no);
        for (var k = 0; k < idxs.length; k++) {
          var r0 = rs[k];
          if (r0 && r0.status === "success") {
            report(idxs[k], {
              ok: true,
              id: r0.fileId,
              name: r0.name,
              webViewLink: r0.webViewLink,
              path: basePath + "/" + r0.name
            });
          } else {
            report(idxs[k], {
              ok: false,
              error: (r0 && r0.message) || j.error || "上傳失敗",
              hint: (r0 && r0.errorCode) || j.errorCode || "unknown"
            });
          }
        }
      }).catch(function (e) {
        if (n < MAX_RETRY && isRetryable(e)) {
          var wait = BASE_DELAY * Math.pow(2, n) + Math.floor(Math.random() * 300);
          return sleep(wait).then(function () { return sendBatch(date, idxs, n + 1); });
        }
        var w = wrapErr(e);
        for (var k = 0; k < idxs.length; k++) {
          report(idxs[k], { ok: false, error: w.message, hint: w.hint });
        }
      });
    }

    // 逐日期、逐批（每批 batchSize 張）循序送出
    var chain = Promise.resolve();
    order.forEach(function (date) {
      var idxs = groups[date];
      for (var s = 0; s < idxs.length; s += batchSize) {
        (function (chunk) {
          chain = chain.then(function () { return sendBatch(date, chunk, 0); });
        })(idxs.slice(s, s + batchSize));
      }
    });

    return chain.then(function () {
      var ok = 0, fail = 0;
      for (var k = 0; k < results.length; k++) {
        if (results[k] && results[k].ok) ok++; else fail++;
      }
      var out = { total: arr.length, ok: ok, fail: fail, results: results };
      global.V2DRIVE_LAST = out;
      return out;
    });
  }

  /* ---------- 軟刪除隔離（仍走前端 Drive：移動到 _已刪除暫存） ---------- */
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

  /* ---------- 診斷 ---------- */
  function diagnose() {
    var out = { steps: [], ok: false };
    function step(name, ok, detail) { out.steps.push({ name: name, ok: !!ok, detail: detail || "" }); }

    step("上傳 API 端點", true, UPLOAD_URL);

    // 1. 後端健康檢查（送一個故意缺 date 的請求，看是否回結構化錯誤）
    return fetch(UPLOAD_URL, {
      method: "POST",
      headers: { "apikey": PUBLISHABLE_KEY, "Authorization": "Bearer " + PUBLISHABLE_KEY },
      body: (function () { var f = new FormData(); f.append("pileNo", "diag"); return f; })()
    }).then(function (r) {
      return r.text().then(function (t) {
        var j = null;
        try { j = JSON.parse(t); } catch (e) {}
        var reachable = !!j && (j.errorCode === "bad_date" || j.errorCode === "no_file" || j.ok === true);
        step("後端可達", reachable, reachable ? "已回應（HTTP " + r.status + "）" : "回應異常：" + String(t).slice(0, 120));
        return j;
      });
    }).then(function () {
      // 2. 前端 Drive 模組（軟刪除用）
      var G = global.GDrive, T = global.GDriveToken;
      step("Drive 模組載入", !!G, G ? "已載入" : "缺少 assets/gdrive.js");
      step("Token 模組載入", !!T, T ? "已載入" : "缺少 assets/gdrive-token.js");
      out.ok = out.steps.every(function (s) { return s.ok; });
      out.summary = out.ok ? "全部通過" : "有步驟失敗，請看明細";
      return out;
    }).catch(function (e) {
      var w = wrapErr(e);
      step("後端可達", false, w.message);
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
    uploadUrl: UPLOAD_URL,
    pathLabel: "查驗助手 / " + V2_FOLDER,
    CONCURRENCY: CONCURRENCY
  };
})(typeof window !== "undefined" ? window : this);
