/* robustboot.js — 穩健層與各模組的接線
 * 1. 待同步佇列接上實際 Drive 補傳（照片）
 * 2. 恢復連線時自動補傳
 * 3. 開機時若有殘留待同步，提示並嘗試補傳
 * 4. 暫時性錯誤退避重試 2s → 5s → 15s → 30s（上限 4 次）
 * 5. 權限／Token 失效導向 Drive 診斷
 */
(function (global) {
  "use strict";

  function toast(m, k) { global.V2APP && global.V2APP.toast(m, k); }

  var BACKOFF = [2000, 5000, 15000, 30000];
  var _retryTimer = null;
  function backoffDelay(attempt) {
    var i = Math.max(0, Math.min(BACKOFF.length - 1, (attempt || 0)));
    return BACKOFF[i];
  }
  function isAuthError(msg) {
    var m = String(msg || "").toLowerCase();
    return m.indexOf("401") >= 0 || m.indexOf("403") >= 0 || m.indexOf("invalid_grant") >= 0 ||
      m.indexOf("token") >= 0 || m.indexOf("unauthor") >= 0 || m.indexOf("permission") >= 0 ||
      m.indexOf("forbidden") >= 0 || m.indexOf("scope") >= 0;
  }
  function scheduleRetry(delay) {
    if (_retryTimer) return;
    _retryTimer = setTimeout(function () { _retryTimer = null; retryQueue(); }, delay);
  }
  function retryQueue() {
    var R = global.V2ROBUST;
    if (!R) return Promise.resolve(0);
    if (navigator.onLine === false) return Promise.resolve(0);
    if (R.isLocked("retryQueue")) return Promise.resolve(0);
    var q = (function () {
      try { return JSON.parse(localStorage.getItem("v2-sync-queue-v1") || "[]") || []; } catch (e) { return []; }
    })();
    if (!q.length) return Promise.resolve(0);
    R.lock("retryQueue");
    var done = 0;
    var chain = Promise.resolve();
    q.forEach(function (item) {
      chain = chain.then(function () {
        if (!item || item.kind !== "photo" || !item.id) return;
        return R.blobGet(item.id).then(function (rec) {
          if (!rec || !rec.dataUrl) { R.dequeue(item.id); return; }
          var sh = null, d = global.V2APP && global.V2APP.getDB ? global.V2APP.getDB() : null;
          if (d && d.sheets) {
            for (var i = 0; i < d.sheets.length; i++) {
              if (d.sheets[i].id === item.sheetId) { sh = d.sheets[i]; break; }
            }
          }
          if (!sh) { R.dequeue(item.id); return; }
          var photo = { id: item.id, name: item.name, dataUrl: rec.dataUrl, w: rec.w, h: rec.h, sheetNo: item.no };
          if (!global.V2DRIVE || !global.V2DRIVE.uploadMany) return;
          return global.V2DRIVE.uploadMany([photo], item.no, {
            concurrency: 1,
            sheetId: sh.sheetId || "",
            headerWorkItem: (sh.project && sh.project.item) || ""
          }).then(function (r) {
            var one = (r && r.results || [])[0];
            if (one && one.ok) {
              R.dequeue(item.id);
              done++;
              try {
                var st = global.CAM && global.CAM.state ? global.CAM.state() : null;
                if (st && st.photos) {
                  st.photos.forEach(function (p) {
                    if (p.id === item.id) { p.pending = false; p.driveId = one.fileId || ""; p.webViewLink = one.webViewLink || ""; }
                  });
                }
              } catch (e) {}
            }
          }).catch(function (err) {
            var msg = err && err.message ? err.message : String(err || "");
            if (isAuthError(msg)) {
              toast("⚠ 雲端權限失效，請到「🔧 Drive 診斷」重新授權", "bad");
              return;
            }
            item.attempt = (item.attempt || 0) + 1;
            if (item.attempt > BACKOFF.length) {
              toast("⚠ 已重試 " + BACKOFF.length + " 次仍失敗，已保留於待同步佇列，可稍後再補傳", "bad");
              return;
            }
            var q2 = (function () {
              try { return JSON.parse(localStorage.getItem("v2-sync-queue-v1") || "[]") || []; } catch (e) { return []; }
            })();
            q2.forEach(function (x) { if (x && x.id === item.id) x.attempt = item.attempt; });
            try { localStorage.setItem("v2-sync-queue-v1", JSON.stringify(q2)); } catch (e) {}
            scheduleRetry(backoffDelay(item.attempt - 1));
          });
        }).catch(function () {});
      });
    });
    return chain.then(function () {
      R.unlock("retryQueue");
      R.updateSyncBadge();
      if (done > 0) {
        toast("☁ 已自動補傳 " + done + " 張待同步照片");
        try { global.V2APP && global.V2APP.render && global.V2APP.render(); } catch (e) {}
      }
      var left = R.queueSize();
      if (left > 0 && navigator.onLine !== false) {
        var maxAttempt = 0;
        try {
          (JSON.parse(localStorage.getItem("v2-sync-queue-v1") || "[]") || []).forEach(function (x) {
            if (x && (x.attempt || 0) > maxAttempt) maxAttempt = x.attempt || 0;
          });
        } catch (e) {}
        if (maxAttempt <= BACKOFF.length) scheduleRetry(backoffDelay(maxAttempt));
      }
      return done;
    });
  }

  function boot() {
    var R = global.V2ROBUST;
    if (!R) return;
    R.setRetryHandler(retryQueue);
    R.updateSyncBadge();
    setTimeout(function () {
      if (R.queueSize() > 0) {
        toast("⏳ 有 " + R.queueSize() + " 筆待同步，嘗試補傳…");
        retryQueue();
      }
    }, 4000);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();

  global.V2ROBUSTBOOT = { retryQueue: retryQueue, BACKOFF: BACKOFF };
})(typeof window !== "undefined" ? window : this);
