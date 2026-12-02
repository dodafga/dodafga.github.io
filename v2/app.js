/* 查驗助手 v2 · 主程式
 *
 * 設計原則（依使用者要求）：
 *   1. v2 不重寫任何 UI，也不建立自己的資料層。
 *      每個頁籤用 iframe 載入「原查驗助手」的對應頁面，
 *      因此版面、欄位、按鈕位置、用語、儲存行為、產出格式都與原版完全相同。
 *   2. 同源 iframe 與外殼共用同一份 localStorage，資料完全一致，
 *      不會產生第二份資料、不做任何遷移、不清理任何既有資料。
 *   3. 「查驗單」「相片表」都來自原版 /make/ 同一頁，各自用獨立 iframe，
 *      只顯示對應區塊（blkForm / blkPhoto），內容與原版完全一致。
 *      用獨立 iframe 而非共用，是為了避免切換頁籤時 iframe 被搬移重載、
 *      導致區塊過濾失效。
 */
(function (global) {
  'use strict';

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  var PANES = {
    records:    { src: '../progress/', label: '主紀錄表' },
    photo:      { src: '../drive/',    label: '照片歸檔' },
    form:       { src: '../make/',     label: '查驗單', only: 'blkForm' },
    phototable: { src: '../make/',     label: '相片表', only: 'blkPhoto' },
    data:       { src: '../progress/', label: '資料表' }
  };

  /* 以「頁籤名稱」為鍵：每個頁籤各自一個 iframe，互不干擾 */
  var frames = {};

  /* 原版頁面自帶 <header>（品牌列＋導覽）。v2 外殼已有自己的頁籤，
     因此 iframe 載入後把原版 header 隱藏，只保留內容，避免雙重導覽。
     只改「顯示」，不動原版任何程式與資料。 */
  function hideOrigHeader(f) {
    try {
      var d = f.contentDocument;
      if (!d) return;
      var h = d.querySelector('header');
      if (h && h.style.display !== 'none') h.style.display = 'none';
      var m = d.querySelector('main');
      if (m && !m.dataset.v2pad) { m.dataset.v2pad = '1'; m.style.paddingTop = '10px'; }
    } catch (e) { }
  }

  /* 只顯示原版 /make/ 的某一個區塊（查驗單 blkForm / 相片表 blkPhoto）。
     這是「顯示過濾」，原版程式、資料、按鈕行為完全不受影響。 */
  function showOnlyBlock(f, blockId) {
    try {
      var d = f.contentDocument;
      if (!d) return false;
      var blocks = d.querySelectorAll('.blocks > section.card');
      if (!blocks.length) return false;
      var found = false;
      for (var i = 0; i < blocks.length; i++) {
        var el = blocks[i];
        var keep = (el.id === blockId);
        if (keep) found = true;
        el.style.display = keep ? '' : 'none';
      }
      if (found) {
        var wrap = d.querySelector('.wrap');
        if (wrap) wrap.style.paddingTop = '4px';
      }
      /* 相片表頁籤的關鍵：原版唯一的「下載」按鈕 #btnForm 位於 blkForm 的 .actions 內。
         若把 blkForm 整個隱藏，相片表就沒有下載按鈕（原本的 bug）。
         因此 blkForm 保留可見，但只露出 .actions 裡的下載鈕，其餘欄位與標題全部隱藏。 */
      if (blockId === 'blkPhoto') {
        var form = d.getElementById('blkForm');
        if (form) {
          form.style.display = '';
          var head = form.querySelector('.card-h');
          if (head) head.style.display = 'none';
          var body = form.querySelector('.card-b');
          if (body) {
            Array.prototype.forEach.call(body.children, function (ch) {
              var isActions = ch.classList && ch.classList.contains('actions');
              ch.style.display = isActions ? '' : 'none';
            });
          }
          /* 「填入範例」「清除」會改到已隱藏的查驗單欄位，相片表頁籤不需要，隱藏 */
          ['btnSample', 'btnClear'].forEach(function (id) {
            var b = d.getElementById(id);
            if (b) b.style.display = 'none';
          });
        }
      }
      return found;
    } catch (e) { return false; }
  }

  /* 手機上加入照片後，清單會長在視窗下方（原版頁面很長），使用者看不到任何變化，
     誤以為「加入照片沒反應」。這裡只做「捲動到清單」的顯示輔助，不動原版程式與資料。 */
  function watchPhotoList(f) {
    try {
      var d = f.contentDocument;
      if (!d || d.__v2watch) return;
      d.__v2watch = 1;
      var plist = d.getElementById('plist');
      if (!plist) return;
      var last = plist.children.length;
      var mo = new MutationObserver(function () {
        var n = plist.children.length;
        if (n > last) {
          last = n;
          try { plist.scrollIntoView({ block: 'start', behavior: 'smooth' }); } catch (e) { }
        } else { last = n; }
      });
      mo.observe(plist, { childList: true });
    } catch (e) { }
  }

  /* 相片表頁籤：把 v2/photo-only.js 注入 iframe，讓原版那顆下載鈕
     改成「只產出相片表」。注入的只是攔截器，原版 make.js 完全不動。 */
  function injectPhotoOnly(f) {
    try {
      var d = f.contentDocument;
      if (!d || d.__v2poInjected) return;
      d.__v2poInjected = 1;
      var s = d.createElement('script');
      s.src = '../v2/photo-only.js?v=20261202f';
      s.onload = function () {
        try {
          var w = f.contentWindow;
          if (w && w.V2PhotoOnly) w.V2PhotoOnly.install(w);
        } catch (e) { }
      };
      d.body.appendChild(s);
    } catch (e) { }
  }

  function frameFor(name, cfg) {
    if (frames[name]) return frames[name];
    var f = document.createElement('iframe');
    f.className = 'origframe';
    f.setAttribute('title', cfg.label);
    f.setAttribute('loading', 'eager');
    f.src = cfg.src;
    f.addEventListener('load', function () {
      hideOrigHeader(f);
      if (cfg.only) showOnlyBlock(f, cfg.only);
      if (name === 'phototable') { watchPhotoList(f); injectPhotoOnly(f); }
    });
    frames[name] = f;
    return f;
  }

  function mount(name) {
    var pane = $('#pane-' + name);
    var cfg = PANES[name];
    if (!pane || !cfg) return;
    var f = frameFor(name, cfg);
    if (f.parentNode !== pane) pane.appendChild(f);
    var open = $('#openRaw');
    if (open) open.href = cfg.src;
    if (cfg.only) {
      /* 若 iframe 已載入完成，立即套用；否則等 load 事件 */
      if (!showOnlyBlock(f, cfg.only)) {
        setTimeout(function () { showOnlyBlock(f, cfg.only); }, 150);
        setTimeout(function () { showOnlyBlock(f, cfg.only); }, 600);
      }
      if (name === 'phototable') { watchPhotoList(f); injectPhotoOnly(f); }
    }
  }

  function show(name) {
    if (!PANES[name]) name = 'records';
    $$('.tab').forEach(function (b) {
      b.setAttribute('aria-selected', b.dataset.tab === name ? 'true' : 'false');
    });
    Object.keys(PANES).forEach(function (k) {
      var p = $('#pane-' + k);
      if (p) p.hidden = (k !== name);
    });
    mount(name);
    try { history.replaceState(null, '', '#' + name); } catch (e) { }
  }

  function init() {
    $$('.tab').forEach(function (b) {
      b.addEventListener('click', function () { show(b.dataset.tab); });
    });
    var initial = (location.hash || '').replace('#', '');
    if (!PANES[initial]) initial = 'records';
    show(initial);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  global.V2App = { show: show };
})(window);
