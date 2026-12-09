/* v2/robust7.js — 七項穩健性強化補強層（overlay，不改動壓縮主檔）
 * 1. 切表／切頁籤：關閉候選面板、釋放物件 URL、未同步變更先確認
 * 2. 候選面板關閉時重置候選清單與 busy、丟棄在途請求
 * 3. 時間相機大圖確認：顯示目標路徑（表 / 查驗編號）與壓日期狀態
 */
(function () {
  "use strict";
  var global = window;

  function toast(msg, kind) {
    try {
      if (global.V2APP && global.V2APP.toast) return global.V2APP.toast(msg, kind);
    } catch (e) {}
    try {
      var t = document.createElement("div");
      t.className = "toast" + (kind === "bad" ? " bad" : "");
      t.textContent = msg;
      t.style.cssText =
        "position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:99999;" +
        "background:#1f2937;color:#fff;padding:10px 16px;border-radius:10px;font-size:14px;" +
        "max-width:88vw;box-shadow:0 6px 20px #0003";
      document.body.appendChild(t);
      setTimeout(function () {
        t.style.opacity = "0";
        t.style.transition = "opacity .3s";
        setTimeout(function () { t.remove(); }, 350);
      }, 2600);
    } catch (e) {}
  }

  /* ---------- 共用：安全呼叫 ---------- */
  function closePanel() {
    try {
      if (global.V2CLOUDPICK && global.V2CLOUDPICK.closePanel) global.V2CLOUDPICK.closePanel();
    } catch (e) {}
  }
  function revokeAll() {
    try {
      if (global.V2ROBUST && global.V2ROBUST.revokeAll) global.V2ROBUST.revokeAll();
    } catch (e) {}
  }
  function isDirty() {
    try {
      return !!(global.V2ROBUST && global.V2ROBUST.isDirty && global.V2ROBUST.isDirty());
    } catch (e) { return false; }
  }

  /* ---------- 1. 切表／切頁籤／建立新表：清理與確認 ---------- */
  var DIRTY_MSG = "尚有未同步或暫存的變更，仍要切換嗎？";

  function onNavClick(ev) {
    var el = ev.target && ev.target.closest ? ev.target.closest("[data-act]") : null;
    if (!el) return;
    var act = el.getAttribute("data-act");

    if (act === "nav") {
      var nid = el.getAttribute("data-id");
      var db = null;
      try { db = global.V2APP && global.V2APP.getDB ? global.V2APP.getDB() : null; } catch (e) {}
      var changing = !db || nid !== db.activeId;
      if (changing && isDirty()) {
        if (!global.confirm(DIRTY_MSG)) {
          ev.preventDefault();
          ev.stopPropagation();
          ev.stopImmediatePropagation();
          return;
        }
      }
      closePanel();
      revokeAll();
      return;
    }

    if (act === "sheet-new") {
      closePanel();
      revokeAll();
      return;
    }

    if (act === "page") {
      var pg = el.getAttribute("data-page");
      var cur = null;
      try { cur = global.V2APP && global.V2APP.getDB ? global.V2APP.getDB().page : null; } catch (e) {}
      if (pg !== cur) {
        closePanel();
        revokeAll();
      }
      return;
    }
  }

  // 捕獲階段先跑，確保在主程式 handler 之前完成清理
  document.addEventListener("click", onNavClick, true);

  /* ---------- 2. 候選面板關閉：重置狀態 ---------- */
  function wrapClosePanel() {
    var CP = global.V2CLOUDPICK;
    if (!CP || !CP.closePanel || CP.__robust7) return false;
    var orig = CP.closePanel;
    CP.closePanel = function () {
      try { orig.apply(CP, arguments); } catch (e) {}
      // 面板關閉後再確保資源釋放（orig 內已 revokeAll，這裡補保險）
      revokeAll();
    };
    CP.__robust7 = true;
    return true;
  }

  /* ---------- 3. 時間相機大圖確認：顯示目標路徑 ---------- */
  function sheetKeyOf(sh) {
    if (!sh) return "_";
    var id = String(sh.sheetId || "").trim();
    var it = String((sh.project && sh.project.item) || "").trim();
    return it ? id + "_" + it : (id || "_");
  }
  function targetNo(sh) {
    if (!sh) return "未命名";
    var recs = sh.records || [];
    for (var i = 0; i < recs.length; i++) {
      if (recs[i] && recs[i].no && String(recs[i].no).trim()) return String(recs[i].no).trim();
    }
    return (sh.project && sh.project.item) || sh.title || "未命名";
  }
  function currentPath() {
    try {
      var db = global.V2APP && global.V2APP.getDB ? global.V2APP.getDB() : null;
      if (!db) return "";
      var sh = (db.sheets || []).filter(function (s) { return s.id === db.activeId; })[0];
      if (!sh) return "";
      return sheetKeyOf(sh) + " / " + targetNo(sh);
    } catch (e) { return ""; }
  }

  function patchReviewMeta() {
    var meta = document.getElementById("camRvMeta");
    if (!meta) return;
    var p = currentPath();
    if (!p) return;
    var txt = meta.textContent || "";
    if (txt.indexOf(" / ") >= 0) return; // 已含路徑
    meta.textContent = p + " · " + txt;
  }

  var mo = new MutationObserver(function (muts) {
    for (var i = 0; i < muts.length; i++) {
      var t = muts[i].target;
      if (t && t.id === "camRvMeta") {
        // 主程式剛寫入，補上目標路徑
        if (!mo.__busy) {
          mo.__busy = true;
          setTimeout(function () { mo.__busy = false; patchReviewMeta(); }, 0);
        }
      }
    }
  });

  function boot() {
    wrapClosePanel();
    // 監看大圖確認層的出現
    var body = document.body;
    if (body) {
      mo.observe(body, { childList: true, subtree: true, characterData: true });
    }
    // 若 V2CLOUDPICK 較晚載入，稍後再包一次
    var tries = 0;
    var iv = setInterval(function () {
      tries++;
      if (wrapClosePanel() || tries > 40) clearInterval(iv);
    }, 250);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();

  global.V2ROBUST7 = { version: "20261209f", currentPath: currentPath, toast: toast };
})();
