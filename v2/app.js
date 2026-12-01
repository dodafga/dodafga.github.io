/* 查驗助手 v2 · 主程式 */
(function (global) {
  'use strict';
  var S = global.V2Store, U = global.V2UI;
  var $ = U.$, $$ = U.$$;

  var mounted = {};

  var MODULES = {
    records: { node: '#panel-records', mount: function (n) { global.V2Records.mount(n); } },
    photo: { node: '#panel-photo', mount: function (n) { global.V2Photo.mount(n); } },
    forms: { node: '#panel-forms', mount: function (n) { global.V2Forms.mount(n); } },
    data: { node: '#panel-data', mount: function (n) { global.V2Data.mount(n); } }
  };

  function show(name) {
    $$('.tab').forEach(function (b) {
      b.setAttribute('aria-selected', b.dataset.tab === name ? 'true' : 'false');
    });
    Object.keys(MODULES).forEach(function (k) {
      var node = $(MODULES[k].node);
      if (!node) return;
      node.hidden = k !== name;
    });
    try {
      var node = $(MODULES[name].node);
      if (node) MODULES[name].mount(node);
      mounted[name] = true;
    } catch (e) { console.error(e); }
    try { history.replaceState(null, '', '#' + name); } catch (e) {}
  }

  function updateChip() {
    var st = S.stats();
    var total = (st.inspect || 0) + (st.material || 0) + (st.data || 0) + (st.photo || 0) + (st.pile || 0);
    var c = $('#chipCount');
    if (c) c.textContent = String(total);
    var chip = $('#syncChip');
    if (chip) chip.title = '查驗 ' + (st.inspect || 0) + '｜材料 ' + (st.material || 0) + '｜資料 ' + (st.data || 0) +
      '｜照片 ' + (st.photo || 0) + '｜樁位 ' + (st.pile || 0);
  }

  function init() {
    /* 舊資料一次性匯入（只讀舊鍵、不寫回舊鍵） */
    var migrated = 0;
    try { migrated = S.migrateOnce(); } catch (e) { console.error(e); }

    $$('.tab').forEach(function (b) {
      b.addEventListener('click', function () { show(b.dataset.tab); });
    });

    /* 資料變動時同步更新頂部統計，但不重繪目前面板（避免打斷輸入） */
    S.on(function () { updateChip(); });
    document.addEventListener('v2-data-changed', updateChip);

    var initial = (location.hash || '').replace('#', '');
    if (!MODULES[initial]) initial = 'records';
    show(initial);
    updateChip();

    if (migrated > 0) {
      U.toast('已從舊版帶入 ' + migrated + ' 筆既有資料', 'ok', 5000);
    }
    if (S.IS_TEST) {
      var chip = $('#syncChip');
      if (chip) {
        chip.classList.add('test');
        chip.insertAdjacentHTML('afterbegin', '');
        var badge = document.createElement('span');
        badge.className = 'chip test';
        badge.textContent = '測試模式';
        chip.parentNode.insertBefore(badge, chip);
        var sub = $('#sub');
        if (sub) sub.textContent = 'TEST 環境 · 資料寫在 test- 鍵，不與正式資料混用';
      }
      document.title = '[TEST] 查驗助手 v2';
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  global.V2App = { show: show, updateChip: updateChip };
})(window);
