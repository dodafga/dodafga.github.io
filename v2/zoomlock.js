/* ============================================================
   zoomlock.js — v2 全站頁面縮放鎖定（共用模組）
   ------------------------------------------------------------
   目的：擋掉「頁面」縮放，但保留 App 內自己的縮放（相機 1~5 倍、
        確認照片大圖的雙指放大、相簿大圖放大）。

   做法：
     1. viewport meta 加上 user-scalable=no / maximum-scale=1
     2. iOS Safari：gesturestart / gesturechange / gestureend 一律擋
     3. 雙擊放大：touchend 偵測 300ms 內第二次點擊 → preventDefault
     4. 雙指捏合：document touchmove 多指時 preventDefault
     5. CSS：html/body touch-action:manipulation；
        相機、確認、相簿、暫存區面板 touch-action:none

   例外：任何元素（或其祖先）帶 data-zoomable 屬性時，
        不在該元素內攔截雙擊與捏合，讓 App 自己的縮放生效。
   ============================================================ */
(function () {
  "use strict";
  if (window.__zoomLock) return;
  window.__zoomLock = true;

  /* ---------- 1. viewport meta ---------- */
  function lockViewport() {
    var m = document.querySelector('meta[name="viewport"]');
    if (!m) {
      m = document.createElement("meta");
      m.setAttribute("name", "viewport");
      document.head.appendChild(m);
    }
    /* 重新組一個乾淨的 viewport，不從舊字串拼（避免殘留逗號） */
    var old = m.getAttribute("content") || "";
    var keep = [];
    old.split(",").forEach(function (part) {
      var kv = part.trim();
      if (!kv) return;
      if (/^(user-scalable|maximum-scale|minimum-scale|initial-scale|width)\s*=/i.test(kv)) return;
      keep.push(kv);
    });
    var c = "width=device-width,initial-scale=1.0,maximum-scale=1.0,minimum-scale=1.0,user-scalable=no";
    if (keep.length) c += "," + keep.join(",");
    m.setAttribute("content", c);
  }
  lockViewport();

  /* ---------- 2. CSS 注入 ---------- */
  function injectCss() {
    if (document.getElementById("zoomlockCss")) return;
    var s = document.createElement("style");
    s.id = "zoomlockCss";
    s.textContent =
      "html,body{touch-action:manipulation;-webkit-text-size-adjust:100%;text-size-adjust:100%}" +
      "html,body{overscroll-behavior:none}" +
      /* 相機全螢幕、確認大圖、相簿大圖、暫存區面板：完全禁止瀏覽器手勢 */
      ".camfs,.camrv,.alblb,.camfs-sheet{touch-action:none;-webkit-touch-callout:none}" +
      /* 可縮放的區域由 App 自己處理 */
      "[data-zoomable]{touch-action:none}";
    document.head.appendChild(s);
  }
  if (document.head) injectCss();
  else document.addEventListener("DOMContentLoaded", injectCss);

  /* ---------- 工具：是否在可縮放區內 ---------- */
  function inZoomable(el) {
    while (el && el !== document.documentElement) {
      if (el.getAttribute && el.getAttribute("data-zoomable") !== null) return true;
      el = el.parentNode;
    }
    return false;
  }

  /* ---------- 3. iOS Safari 手勢縮放 ---------- */
  ["gesturestart", "gesturechange", "gestureend"].forEach(function (t) {
    document.addEventListener(t, function (e) {
      if (inZoomable(e.target)) return;
      e.preventDefault();
    }, { passive: false });
  });

  /* ---------- 4. 雙指捏合（多指 touchmove） ---------- */
  document.addEventListener("touchmove", function (e) {
    if (e.touches && e.touches.length > 1) {
      if (inZoomable(e.target)) return;
      e.preventDefault();
    }
  }, { passive: false });

  /* ---------- 5. 雙擊放大 ---------- */
  var lastTap = 0, lastX = 0, lastY = 0;
  document.addEventListener("touchend", function (e) {
    if (!e.changedTouches || e.changedTouches.length !== 1) return;
    if (e.touches && e.touches.length) return;
    if (inZoomable(e.target)) return;
    var t = e.changedTouches[0];
    var now = Date.now();
    var dx = Math.abs(t.clientX - lastX), dy = Math.abs(t.clientY - lastY);
    if (now - lastTap < 320 && dx < 30 && dy < 30) {
      e.preventDefault();
      lastTap = 0;
    } else {
      lastTap = now; lastX = t.clientX; lastY = t.clientY;
    }
  }, { passive: false });

  /* ---------- 6. 桌面瀏覽器 Ctrl+滾輪縮放（順手擋掉） ---------- */
  document.addEventListener("wheel", function (e) {
    if (e.ctrlKey) e.preventDefault();
  }, { passive: false });

  /* ---------- 7. 動態出現的圖層補上 touch-action ---------- */
  function patch(el) {
    if (!el || el.nodeType !== 1) return;
    var cls = el.className;
    if (typeof cls === "string" &&
        /(^|\s)(camfs|camrv|alblb|camfs-sheet)(\s|$)/.test(cls)) {
      el.style.touchAction = "none";
    }
  }
  if (window.MutationObserver) {
    new MutationObserver(function (muts) {
      for (var i = 0; i < muts.length; i++) {
        var added = muts[i].addedNodes;
        for (var j = 0; j < added.length; j++) patch(added[j]);
      }
    }).observe(document.documentElement, { childList: true, subtree: true });
  }
})();
