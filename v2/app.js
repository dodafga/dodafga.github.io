/* 查驗助手 v2 · 主程式
 *
 * 設計原則（依使用者要求）：
 *   1. v2 不重寫任何 UI，也不建立自己的資料層。
 *      每個頁籤用 iframe 載入「原查驗助手」的對應頁面，
 *      因此版面、欄位、按鈕位置、用語、儲存行為、產出格式都與原版完全相同。
 *   2. 同源 iframe 與外殼共用同一份 localStorage，資料完全一致，
 *      不會產生第二份資料、不做任何遷移、不清理任何既有資料。
 *   3. 同一個原版頁面只載入一次（例如 /progress/ 由「主紀錄表」與「資料表」共用），
 *      避免同一頁跑兩份程式造成重複同步。
 */
(function (global) {
  'use strict';

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  var PANES = {
    records: { src: '../progress/', label: '主紀錄表' },
    photo: { src: '../drive/', label: '照片歸檔' },
    forms: { src: '../make/', label: '表單製作' },
    data: { src: '../progress/', label: '資料表' }
  };

  /* 以 src 為鍵共用同一個 iframe：同一個原版頁面只載入一次 */
  var frames = {};

  function frameFor(src, label) {
    if (frames[src]) return frames[src];
    var f = document.createElement('iframe');
    f.className = 'origframe';
    f.setAttribute('title', label);
    f.setAttribute('loading', 'eager');
    f.src = src;
    frames[src] = f;
    return f;
  }

  function mount(name) {
    var pane = $('#pane-' + name);
    var cfg = PANES[name];
    if (!pane || !cfg) return;
    var f = frameFor(cfg.src, cfg.label);
    if (f.parentNode !== pane) pane.appendChild(f);
    var open = $('#openRaw');
    if (open) open.href = cfg.src;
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
