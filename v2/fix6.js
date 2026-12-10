/* v2/fix6.js — 六項漏洞修補層（overlay，不改壓縮主檔）
 * 1. 非同步競態：全域 requestId + AbortController，切表即中止，回傳雙重驗證
 * 2. 記憶體洩漏：集中 ObjectURL 登錄表，關閉面板／切表／ZIP 完成即 revoke；寫入前壓到 1600px / 0.82
 * 3. 離線佇列：taskId 冪等去重 + 2s/5s/15s/60s 退避 + 5 次上限轉 error
 * 4. 範本結構：交由 modC.js（表頭層 + 單列層）
 * 5. 切表未同步：切表／建表前檢查佇列，提示「已安全保留於本機佇列」
 * 6. Drive 診斷：只顯示憑證存在性與長度、過濾 Bearer；自檢 try/finally 清理
 */
(function (global) {
  "use strict";

  var VERSION = "20261210a";
  var CLOUD_FN = "/functions/v1/cloud-photos";

  function toast(m, k) {
    try { if (global.V2APP && global.V2APP.toast) return global.V2APP.toast(m, k); } catch (e) {}
  }
  function db() {
    try { return global.V2APP && global.V2APP.getDB ? global.V2APP.getDB() : null; } catch (e) { return null; }
  }
  function activeSheetId() {
    var d = db();
    if (!d) return "";
    var sh = (d.sheets || []).filter(function (s) { return s.id === d.activeId; })[0];
    return sh ? String(sh.sheetId || "") : "";
  }

  /* ============================================================
     1. 競態：全域 requestId + AbortController
     ============================================================ */
  var reqSeq = 0;
  var inflight = [];          // {id, sheetId, ctrl, silenced}
  var latestByScope = {};     // scope -> id

  function silenceAll(reason) {
    inflight.forEach(function (r) {
      r.silenced = true;
      try { r.ctrl.abort(); } catch (e) {}
    });
    inflight = [];
    if (reason) { try { console.info("[V2FIX6] abort in-flight:", reason); } catch (e) {} }
  }

  function patchFetch() {
    if (global.__v2fix6Fetch) return;
    global.__v2fix6Fetch = true;
    var orig = global.fetch;
    global.fetch = function (url, opt) {
      var u = String(url || "");
      if (u.indexOf(CLOUD_FN) < 0) return orig.apply(global, arguments);

      opt = opt || {};
      var sid = "";
      try {
        var b = opt.body ? JSON.parse(opt.body) : null;
        sid = b && b.sheetId ? String(b.sheetId) : "";
      } catch (e) {}

      // 新請求若屬於不同表 → 中止並靜音舊請求（不讓舊結果污染新表）
      inflight.forEach(function (r) {
        if (r.sheetId !== sid) { r.silenced = true; try { r.ctrl.abort(); } catch (e) {} }
      });

      var ctrl = (typeof AbortController !== "undefined") ? new AbortController() : null;
      reqSeq++;
      var rec = { id: reqSeq, sheetId: sid, ctrl: ctrl, silenced: false };
      inflight.push(rec);
      latestByScope["cloud"] = rec.id;

      var o2 = {};
      for (var k in opt) if (opt.hasOwnProperty(k)) o2[k] = opt[k];
      if (ctrl) o2.signal = ctrl.signal;

      var p = orig.call(global, url, o2).then(function (r) {
        // 回傳前雙重驗證：requestId 必須仍是最新，且 sheetId 必須等於當前表
        if (rec.silenced || latestByScope["cloud"] !== rec.id) {
          return new Promise(function () {});   // 永不結算 → 呼叫端不會渲染
        }
        if (sid && activeSheetId() && sid !== activeSheetId()) {
          return new Promise(function () {});
        }
        return r;
      }, function (err) {
        if (rec.silenced) return new Promise(function () {});
        throw err;
      });

      p.then(function () {
        inflight = inflight.filter(function (x) { return x.id !== rec.id; });
      }, function () {
        inflight = inflight.filter(function (x) { return x.id !== rec.id; });
      });
      return p;
    };
  }

  /* 切表／建表／切頁 → 立即中止所有雲端查詢 */
  function hookSheetSwitch() {
    document.addEventListener("click", function (ev) {
      var el = ev.target && ev.target.closest ? ev.target.closest("[data-act]") : null;
      if (!el) return;
      var act = el.getAttribute("data-act");
      if (act === "nav" || act === "sheet-new" || act === "page") {
        silenceAll("switch:" + act);
        try { if (global.V2ROBUST && global.V2ROBUST.cancelScope) global.V2ROBUST.cancelScope("single"); } catch (e) {}
        try { if (global.V2ROBUST && global.V2ROBUST.cancelScope) global.V2ROBUST.cancelScope("batch"); } catch (e) {}
      }
    }, true);

    // 表識別碼輸入變更（cpSheetId）→ 視為切表
    document.addEventListener("input", function (ev) {
      var t = ev.target;
      if (t && t.id === "cpSheetId") silenceAll("sheetId-edit");
    }, true);
  }

  /* ============================================================
     2. 記憶體：集中 ObjectURL 登錄表
     ============================================================ */
  var urlReg = [];
  function patchObjectUrl() {
    if (global.__v2fix6Url) return;
    global.__v2fix6Url = true;
    var origCreate = URL.createObjectURL;
    var origRevoke = URL.revokeObjectURL;
    URL.createObjectURL = function (blob) {
      var u = origCreate.call(URL, blob);
      urlReg.push(u);
      if (urlReg.length > 120) {           // 上限保護：超過就釋放最舊的
        var old = urlReg.splice(0, 40);
        old.forEach(function (x) { try { origRevoke.call(URL, x); } catch (e) {} });
      }
      return u;
    };
    URL.revokeObjectURL = function (u) {
      urlReg = urlReg.filter(function (x) { return x !== u; });
      try { return origRevoke.call(URL, u); } catch (e) {}
    };
  }
  function revokeAllUrls() {
    var n = urlReg.length;
    urlReg.forEach(function (u) { try { URL.revokeObjectURL(u); } catch (e) {} });
    urlReg = [];
    try { if (global.V2ROBUST && global.V2ROBUST.revokeAll) global.V2ROBUST.revokeAll(); } catch (e) {}
    return n;
  }

  /* 寫入／上傳前壓到 1600px、JPEG 0.82 */
  function patchCompress() {
    var R = global.V2ROBUST;
    if (!R || R.__v2fix6) return;
    R.__v2fix6 = true;
    R.MAX_EDGE = 1600;
    R.MAX_EDGE_THUMB = 1200;
    var orig = R.compressDataUrl;
    R.compressDataUrl = function (dataUrl, maxEdge, quality) {
      var me = Math.min(maxEdge || 1600, 1600);
      var q = Math.min(quality || 0.82, 0.82);
      return orig.call(R, dataUrl, me, q);
    };
  }

  /* 關閉面板 / 切表 / ZIP 完成 → 釋放 */
  function hookRevoke() {
    var CP = global.V2CLOUDPICK;
    if (CP && CP.closePanel && !CP.__v2fix6) {
      var orig = CP.closePanel;
      CP.closePanel = function () {
        try { orig.apply(CP, arguments); } catch (e) {}
        revokeAllUrls();
      };
      CP.__v2fix6 = true;
    }
    // ZIP 下載完成後釋放（攔截 a[download] 點擊）
    document.addEventListener("click", function (ev) {
      var a = ev.target && ev.target.closest ? ev.target.closest("a[download]") : null;
      if (a) setTimeout(revokeAllUrls, 4000);
    }, true);
  }

  /* ============================================================
     3. 離線佇列：taskId 冪等 + 退避 + 上限
     ============================================================ */
  var BACKOFF = [2000, 5000, 15000, 60000];
  var MAX_TRY = 5;

  function taskIdOf(item) {
    if (!item) return "";
    if (item.taskId) return item.taskId;
    var sid = item.sheetId || item.sheetNo || "";
    var no = item.no || item.inspectNo || "";
    var pid = item.photoId || item.id || item.name || "";
    return String(sid) + "_" + String(no) + "_" + String(pid);
  }

  function patchQueue() {
    var R = global.V2ROBUST;
    if (!R || R.__v2fix6q) return;
    R.__v2fix6q = true;

    var origEnqueue = R.enqueue;
    R.enqueue = function (item) {
      if (!item) return R.queueSize();
      item.taskId = taskIdOf(item);
      item.attempt = item.attempt || 0;
      item.state = item.state || "pending";
      var q = [];
      try { q = JSON.parse(localStorage.getItem("v2-sync-queue-v1") || "[]"); } catch (e) { q = []; }
      // 冪等：同 taskId 已存在 → 不重複入列
      if (q.some(function (x) { return x && x.taskId === item.taskId; })) {
        return q.length;
      }
      return origEnqueue.call(R, item);
    };

    // 徽章：超過上限顯示「待手動重試」
    var origBadge = R.updateSyncBadge;
    R.updateSyncBadge = function () {
      try { origBadge.call(R); } catch (e) {}
      var el = document.getElementById("cloudBadge");
      if (!el) return;
      var q = [];
      try { q = JSON.parse(localStorage.getItem("v2-sync-queue-v1") || "[]"); } catch (e) { q = []; }
      var errN = q.filter(function (x) { return x && x.state === "error"; }).length;
      if (errN > 0) {
        el.textContent = "⚠ " + errN + " 筆待手動重試";
        el.className = "cloud-badge bad";
        el.title = "已重試 " + MAX_TRY + " 次仍失敗，請到相機頁按「↻ 重試上傳」";
      }
    };
  }

  /* 退避序列對外提供（robustboot 會讀 V2ROBUSTBOOT.BACKOFF） */
  function patchBackoff() {
    var B = global.V2ROBUSTBOOT;
    if (B) { B.BACKOFF = BACKOFF.slice(); B.MAX_TRY = MAX_TRY; }
  }

  /* ============================================================
     5. 切表未同步提示
     ============================================================ */
  function pendingCount() {
    try {
      var q = JSON.parse(localStorage.getItem("v2-sync-queue-v1") || "[]");
      return (q || []).length;
    } catch (e) { return 0; }
  }
  function hookPendingNotice() {
    document.addEventListener("click", function (ev) {
      var el = ev.target && ev.target.closest ? ev.target.closest("[data-act]") : null;
      if (!el) return;
      var act = el.getAttribute("data-act");
      if (act !== "nav" && act !== "sheet-new") return;
      var n = pendingCount();
      if (n > 0) {
        toast("⏳ 目前表單尚有 " + n + " 項背景同步中，已安全保留於本機佇列", "");
      }
    }, true);
  }

  /* ============================================================
     6. Drive 診斷：憑證只顯示存在性與長度、過濾 Bearer、自檢 try/finally
     ============================================================ */
  function maskSecrets(s) {
    return String(s == null ? "" : s)
      .replace(/Bearer\s+[A-Za-z0-9._\-]+/gi, "Bearer <已隱藏>")
      .replace(/ya29\.[A-Za-z0-9._\-]+/g, "<token 已隱藏>")
      .replace(/1\/\/[A-Za-z0-9._\-]+/g, "<refresh_token 已隱藏>")
      .replace(/eyJ[A-Za-z0-9._\-]{20,}/g, "<jwt 已隱藏>");
  }
  function credInfo() {
    var out = [];
    function probe(name, v) {
      var s = v == null ? "" : String(v);
      out.push(name + "：" + (s ? "存在（長度 " + s.length + "）" : "不存在"));
    }
    try {
      probe("access_token", global.GDRIVE_TOKEN || (global.V2GDRIVE && global.V2GDRIVE.token));
      probe("refresh_token", global.GDRIVE_REFRESH || (global.V2GDRIVE && global.V2GDRIVE.refresh));
      probe("client_id", global.GDRIVE_CLIENT_ID);
    } catch (e) {}
    return out.join("\n");
  }
  function patchDriveCheck() {
    var D = global.V2DRIVE;
    if (!D || D.__v2fix6) return;
    D.__v2fix6 = true;

    var origDiag = D.diagnose;
    D.diagnose = function () {
      var p = origDiag ? origDiag.apply(D, arguments) : Promise.resolve({});
      return Promise.resolve(p).then(function (r) {
        var txt = typeof r === "string" ? r : JSON.stringify(r || {});
        return { ok: true, sanitized: maskSecrets(txt), creds: credInfo() };
      }).catch(function (e) {
        return { ok: false, sanitized: maskSecrets(e && e.message || e), creds: credInfo() };
      });
    };

    // 自檢上傳：try/finally 保證清理
    var origUpload = D.uploadOne;
    if (origUpload) {
      D.uploadOne = function (photo, no, opt) {
        var isDiag = opt && opt.diag;
        if (!isDiag) return origUpload.apply(D, arguments);
        var created = null;
        return Promise.resolve()
          .then(function () { return origUpload.apply(D, arguments); })
          .then(function (r) { created = r; return r; })
          .finally(function () {
            try {
              if (created && created.fileId && D.trashFile) D.trashFile(created.fileId);
            } catch (e) {}
          });
      };
    }
  }

  /* ============================================================
     boot
     ============================================================ */
  function boot() {
    patchFetch();
    patchObjectUrl();
    patchCompress();
    patchQueue();
    patchBackoff();
    patchDriveCheck();
    hookSheetSwitch();
    hookRevoke();
    hookPendingNotice();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
  // 主檔較晚載入時補掛
  var tries = 0;
  var iv = setInterval(function () {
    tries++;
    patchCompress(); patchQueue(); patchBackoff(); patchDriveCheck(); hookRevoke();
    if (tries > 40) clearInterval(iv);
  }, 250);

  global.V2FIX6 = {
    version: VERSION,
    silenceAll: silenceAll,
    revokeAllUrls: revokeAllUrls,
    taskIdOf: taskIdOf,
    BACKOFF: BACKOFF,
    MAX_TRY: MAX_TRY,
    maskSecrets: maskSecrets,
    credInfo: credInfo,
    pendingCount: pendingCount,
    urlCount: function () { return urlReg.length; }
  };
})(typeof window !== "undefined" ? window : this);
