/* 查驗助手 v2 · 以「查驗紀錄表」為主體
 * 每張查驗紀錄表 = 一個工項，各自擁有：
 *   1. 表頭（可自訂欄位，可固定）
 *   2. 查驗資料表（查驗項目 / 查驗標準值 / 查驗實際值）
 *   3. 材料管控表（材料名稱 / 單位 / 數量 / 合計）
 * 資料只存在本機 localStorage（v2- 前綴），不上傳、不與原版混用。
 */
(function () {
  'use strict';

  var KEY = 'v2-sheets-v1';

  /* ---------------- 工具 ---------------- */
  function $(id) { return document.getElementById(id); }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function todayISO() {
    var d = new Date();
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  }

  var toastEl = null, toastT = null;
  function toast(msg, kind) {
    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.id = 'toast';
      document.body.appendChild(toastEl);
    }
    toastEl.textContent = msg;
    toastEl.className = 'on' + (kind ? ' ' + kind : '');
    clearTimeout(toastT);
    toastT = setTimeout(function () { toastEl.className = ''; }, 2400);
  }

  /* ---------------- 資料層 ---------------- */
  function blankDB() { return { v: 2, activeId: null, sheets: [] }; }

  function load() {
    try {
      var raw = localStorage.getItem(KEY);
      if (!raw) return blankDB();
      var db = JSON.parse(raw);
      if (!db || !Array.isArray(db.sheets)) return blankDB();
      db.sheets.forEach(normSheet);
      return db;
    } catch (e) { return blankDB(); }
  }
  function normSheet(s) {
    if (!s.id) s.id = uid();
    if (typeof s.title !== 'string') s.title = '未命名查驗紀錄表';
    if (typeof s.locked !== 'boolean') s.locked = false;
    if (!Array.isArray(s.header)) s.header = [];
    if (!Array.isArray(s.dataCols)) s.dataCols = [];
    if (!Array.isArray(s.matCols)) s.matCols = [];
    if (!s.dataVals || typeof s.dataVals !== 'object') s.dataVals = {};
    if (!s.matVals || typeof s.matVals !== 'object') s.matVals = {};
    s.header.forEach(function (r) { if (!r.id) r.id = uid(); });
    s.dataCols.forEach(function (r) { if (!r.id) r.id = uid(); });
    s.matCols.forEach(function (r) { if (!r.id) r.id = uid(); });
    /* 數量改為可多筆（合計用）；相容舊版單一字串 */
    s.matCols.forEach(function (m) {
      var v = s.matVals[m.id];
      if (typeof v === 'string') {
        s.matVals[m.id] = v.trim() ? [{ id: uid(), v: v }] : [];
      } else if (!Array.isArray(v)) {
        s.matVals[m.id] = [];
      } else {
        v.forEach(function (e) {
          if (!e || typeof e !== 'object') return;
          if (!e.id) e.id = uid();
          if (typeof e.v !== 'string') e.v = String(e.v == null ? '' : e.v);
        });
      }
    });
    return s;
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(db)); return true; }
    catch (e) { toast('儲存失敗：瀏覽器空間可能已滿', 'bad'); return false; }
  }

  /* ---------------- 材料數量 / 合計 ---------------- */
  function matEntries(sh, mid) {
    var a = sh.matVals[mid];
    if (!Array.isArray(a)) { a = []; sh.matVals[mid] = a; }
    return a;
  }
  function numOf(s) {
    var n = parseFloat(String(s == null ? '' : s).replace(/[,\s]/g, ''));
    return isFinite(n) ? n : 0;
  }
  function fmtNum(n) {
    if (!isFinite(n)) return '0';
    return String(Math.round(n * 1000) / 1000);
  }
  function matTotal(sh, mid) {
    return matEntries(sh, mid).reduce(function (a, e) { return a + numOf(e.v); }, 0);
  }
  /* 依單位分計（不同單位不可相加） */
  function matUnitTotals(sh) {
    var groups = {}, order = [];
    sh.matCols.forEach(function (m) {
      var u = (m.unit || '').trim() || '（未填單位）';
      if (!groups[u]) { groups[u] = 0; order.push(u); }
      groups[u] += matTotal(sh, m.id);
    });
    return order.map(function (u) { return { unit: u, total: groups[u] }; });
  }
  function updateMatTotals(sh) {
    sh.matCols.forEach(function (m) {
      var el = document.querySelector('[data-tot="' + m.id + '"]');
      if (el) el.textContent = fmtNum(matTotal(sh, m.id));
    });
    var sum = document.getElementById('matSum');
    if (sum) sum.innerHTML = matSumHTML(sh);
  }
  function matSumHTML(sh) {
    var t = matUnitTotals(sh);
    if (!t.length) return '';
    return '本表合計：' + t.map(function (x) {
      return '<b>' + esc(x.unit) + ' ' + fmtNum(x.total) + '</b>';
    }).join('　·　');
  }

  var db = load();

  function activeSheet() {
    if (!db.sheets.length) return null;
    var s = db.sheets.filter(function (x) { return x.id === db.activeId; })[0];
    if (!s) { s = db.sheets[0]; db.activeId = s.id; }
    return s;
  }

  /* ---------------- 導覽 ---------------- */
  function renderNav() {
    var nav = $('sheetNav');
    var h = '';
    db.sheets.forEach(function (s) {
      h += '<a class="navchip' + (s.id === db.activeId ? ' on' : '') + '" href="#sheet-' + esc(s.id) + '" data-act="nav" data-id="' + esc(s.id) + '">'
        + (s.locked ? '🔒 ' : '📋 ') + esc(s.title || '未命名') + '</a>';
    });
    h += '<button type="button" class="navchip add" data-act="sheet-new">＋ 新表</button>';
    nav.innerHTML = h;
  }

  /* ---------------- 主畫面 ---------------- */
  function render() {
    renderNav();
    var main = $('main');
    var sh = activeSheet();

    if (!sh) {
      main.innerHTML =
        '<section class="card empty-card">'
        + '<div class="empty-ico">📋</div>'
        + '<h2>還沒有查驗紀錄表</h2>'
        + '<p class="muted">每一張查驗紀錄表代表一個工項，各自擁有自己的表頭、查驗資料表與材料管控表。</p>'
        + '<button type="button" class="btn primary" data-act="sheet-new">＋ 建立第一張查驗紀錄表</button>'
        + '</section>';
      return;
    }

    main.innerHTML = renderSheet(sh);
  }

  function renderSheet(sh) {
    var locked = !!sh.locked;
    var h = '';

    h += '<section class="card" id="sheet-' + esc(sh.id) + '">';

    /* ---- 卡片頭 ---- */
    h += '<div class="card-h">';
    h += '<div class="card-h-main">';
    h += '<input class="sheet-title" data-act="sheet-title" value="' + esc(sh.title) + '"'
      + (locked ? ' readonly' : '') + ' placeholder="查驗紀錄表名稱（例：預壘樁 PR4）">';
    h += '<div class="hint">' + (locked
      ? '已固定：表頭與欄位不可再改，只能填「查驗實際值」與「數量」。'
      : '設定中：可自由增減表頭與欄位，設定完成後按「🔒 固定」即可開始填寫。') + '</div>';
    h += '</div>';
    h += '<div class="badge">' + sh.dataCols.length + ' 項查驗 · ' + sh.matCols.length + ' 項材料</div>';
    h += '</div>';

    h += '<div class="card-b">';

    /* ---- 1. 表頭 ---- */
    h += '<div class="subcard">';
    h += '<div class="subcard-h">';
    h += '<div class="subcard-t">表頭</div>';
    h += '<div class="opt-state' + (locked ? ' locked' : '') + '">' + (locked ? '已固定' : '設定中') + '</div>';
    h += '<div class="spacer"></div>';
    h += '<button type="button" class="btn ' + (locked ? 'ghost' : 'primary') + ' sm" data-act="lock">'
      + (locked ? '🔓 解除固定' : '🔒 固定') + '</button>';
    h += '</div>';

    h += '<div class="hdr-grid">';
    if (!sh.header.length) {
      h += '<div class="muted-sm">尚無表頭欄位，請於下方新增（例：工程名稱、工項、查驗日期、查驗人員、監造人員、編號）。</div>';
    }
    sh.header.forEach(function (r) {
      h += '<div class="hdr-row">';
      h += '<input class="hdr-label" data-act="hdr-label" data-id="' + esc(r.id) + '" value="' + esc(r.label) + '"'
        + (locked ? ' readonly' : '') + ' placeholder="欄位名稱">';
      h += '<input class="hdr-value" data-act="hdr-value" data-id="' + esc(r.id) + '" value="' + esc(r.value) + '" placeholder="內容">';
      if (!locked) h += '<button type="button" class="xbtn" data-act="hdr-del" data-id="' + esc(r.id) + '" title="移除">×</button>';
      h += '</div>';
    });
    h += '</div>';

    if (!locked) {
      h += '<div class="opt-add">';
      h += '<input type="text" id="hdrLabel" placeholder="欄位名稱，例：工程名稱">';
      h += '<input type="text" id="hdrValue" placeholder="內容（可留空）">';
      h += '<button type="button" class="btn sm" data-act="hdr-add">＋ 新增欄位</button>';
      h += '</div>';
    }
    h += '</div>';

    /* ---- 2. 查驗資料表 ---- */
    h += '<div class="subcard">';
    h += '<div class="subcard-h">';
    h += '<div class="subcard-t">查驗資料表</div>';
    h += '<div class="spacer"></div>';
    h += '<div class="badge sm">' + sh.dataCols.length + ' 項</div>';
    h += '</div>';

    if (!locked) {
      h += '<div class="opt-add">';
      h += '<input type="text" id="colName" placeholder="查驗項目，例：混凝土強度">';
      h += '<input type="text" id="colStd" placeholder="查驗標準值，例：≥ 245 kgf/cm²">';
      h += '<button type="button" class="btn sm" data-act="col-add">＋ 新增項目</button>';
      h += '</div>';
    }

    h += '<div class="tbl-scroll"><table class="tbl">';
    h += '<thead><tr><th class="c" style="width:52px">#</th><th>查驗項目</th><th style="width:26%">查驗標準值</th><th style="width:26%">查驗實際值</th>'
      + (locked ? '' : '<th class="c" style="width:60px">操作</th>') + '</tr></thead><tbody>';
    if (!sh.dataCols.length) {
      h += '<tr><td colspan="' + (locked ? 4 : 5) + '" class="tbl-empty">尚無查驗項目' + (locked ? '' : '，請於上方新增') + '。</td></tr>';
    }
    sh.dataCols.forEach(function (c, i) {
      h += '<tr>';
      h += '<td class="c">' + (i + 1) + '</td>';
      h += '<td>' + (esc(c.name) || '<span class="muted-sm">（未命名）</span>') + '</td>';
      h += '<td>' + (esc(c.std) || '<span class="muted-sm">—</span>') + '</td>';
      h += '<td><input class="cell-input" data-act="col-actual" data-id="' + esc(c.id) + '" value="' + esc(sh.dataVals[c.id] || '') + '" placeholder="填寫"></td>';
      if (!locked) h += '<td class="c"><button type="button" class="xbtn" data-act="col-del" data-id="' + esc(c.id) + '" title="移除">×</button></td>';
      h += '</tr>';
    });
    h += '</tbody></table></div>';
    h += '</div>';

    /* ---- 3. 材料管控表 ---- */
    h += '<div class="subcard">';
    h += '<div class="subcard-h">';
    h += '<div class="subcard-t">材料管控表</div>';
    h += '<div class="spacer"></div>';
    h += '<div class="badge sm">' + sh.matCols.length + ' 項</div>';
    h += '</div>';

    if (!locked) {
      h += '<div class="opt-add">';
      h += '<input type="text" id="matName" placeholder="材料名稱，例：水泥">';
      h += '<input type="text" id="matUnit" placeholder="單位，例：包" style="max-width:130px">';
      h += '<button type="button" class="btn sm" data-act="mat-add">＋ 新增材料</button>';
      h += '</div>';
    }

    h += '<div class="tbl-scroll"><table class="tbl">';
    h += '<thead><tr><th class="c" style="width:52px">#</th><th>材料名稱</th><th style="width:14%">單位</th><th style="width:30%">數量</th><th style="width:16%" class="num">合計</th>'
      + (locked ? '' : '<th class="c" style="width:60px">操作</th>') + '</tr></thead><tbody>';
    if (!sh.matCols.length) {
      h += '<tr><td colspan="' + (locked ? 5 : 6) + '" class="tbl-empty">尚無材料' + (locked ? '' : '，請於上方新增') + '。</td></tr>';
    }
    sh.matCols.forEach(function (m, i) {
      var entries = matEntries(sh, m.id);
      h += '<tr>';
      h += '<td class="c">' + (i + 1) + '</td>';
      h += '<td>' + (esc(m.name) || '<span class="muted-sm">（未命名）</span>') + '</td>';
      h += '<td>' + (esc(m.unit) || '<span class="muted-sm">—</span>') + '</td>';
      h += '<td class="qty-cell">';
      if (!entries.length) {
        h += '<div class="qty-row"><input class="cell-input" data-act="mat-qty" data-id="' + esc(m.id) + '" data-eid="" value="" placeholder="填寫"></div>';
      } else {
        entries.forEach(function (e) {
          h += '<div class="qty-row">';
          h += '<input class="cell-input" data-act="mat-qty" data-id="' + esc(m.id) + '" data-eid="' + esc(e.id) + '" value="' + esc(e.v) + '" placeholder="填寫">';
          if (!locked && entries.length > 1) {
            h += '<button type="button" class="qty-del" data-act="mat-qty-del" data-id="' + esc(m.id) + '" data-eid="' + esc(e.id) + '" title="移除這筆">×</button>';
          }
          h += '</div>';
        });
      }
      if (!locked) {
        h += '<button type="button" class="qty-add" data-act="mat-qty-add" data-id="' + esc(m.id) + '">＋ 新增一筆數量</button>';
      }
      h += '</td>';
      h += '<td class="num tot-cell" data-tot="' + esc(m.id) + '">' + fmtNum(matTotal(sh, m.id)) + '</td>';
      if (!locked) h += '<td class="c"><button type="button" class="xbtn" data-act="mat-del" data-id="' + esc(m.id) + '" title="移除">×</button></td>';
      h += '</tr>';
    });
    h += '</tbody></table></div>';
    h += '<div class="mat-sum" id="matSum">' + matSumHTML(sh) + '</div>';
    h += '</div>';

    /* ---- 底部操作 ---- */
    h += '<div class="btnrow">';
    h += '<button type="button" class="btn ghost sm" data-act="print">🖨 列印</button>';
    h += '<div class="spacer"></div>';
    h += '<button type="button" class="btn danger sm" data-act="sheet-del">🗑 刪除這張表</button>';
    h += '</div>';

    h += '</div></section>';
    return h;
  }

  /* ---------------- 事件 ---------------- */
  function onInput(e) {
    var t = e.target;
    var act = t.getAttribute && t.getAttribute('data-act');
    if (!act) return;
    var sh = activeSheet();
    if (!sh) return;
    var id = t.getAttribute('data-id');

    if (act === 'sheet-title') {
      sh.title = t.value;
      save(); renderNav();
      return;
    }
    if (act === 'hdr-label') {
      var r = sh.header.filter(function (x) { return x.id === id; })[0];
      if (r) { r.label = t.value; save(); }
      return;
    }
    if (act === 'hdr-value') {
      var r2 = sh.header.filter(function (x) { return x.id === id; })[0];
      if (r2) { r2.value = t.value; save(); }
      return;
    }
    if (act === 'col-actual') {
      sh.dataVals[id] = t.value; save(); return;
    }
    if (act === 'mat-qty') {
      var eid = t.getAttribute('data-eid');
      var arr = matEntries(sh, id);
      if (!eid) {
        /* 空白列第一次輸入 → 建立第一筆 */
        var ne = { id: uid(), v: t.value };
        arr.push(ne);
        t.setAttribute('data-eid', ne.id);
      } else {
        var e = arr.filter(function (x) { return x.id === eid; })[0];
        if (e) e.v = t.value;
      }
      save(); updateMatTotals(sh);
      return;
    }
  }

  function onClick(e) {
    var t = e.target.closest ? e.target.closest('[data-act]') : null;
    if (!t) return;
    var act = t.getAttribute('data-act');
    var id = t.getAttribute('data-id');
    var sh = activeSheet();

    if (act === 'nav') {
      e.preventDefault();
      db.activeId = id; save(); render();
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    if (act === 'sheet-new') {
      var s = normSheet({
        id: uid(),
        title: '新查驗紀錄表',
        locked: false,
        header: [
          { id: uid(), label: '工程名稱', value: '' },
          { id: uid(), label: '工項', value: '' },
          { id: uid(), label: '查驗日期', value: todayISO() },
          { id: uid(), label: '查驗人員', value: '' },
          { id: uid(), label: '監造人員', value: '' },
          { id: uid(), label: '編號', value: '' }
        ],
        dataCols: [],
        matCols: [],
        dataVals: {},
        matVals: {}
      });
      db.sheets.push(s);
      db.activeId = s.id;
      save(); render();
      toast('已建立新的查驗紀錄表');
      return;
    }

    if (!sh) return;

    if (act === 'lock') {
      sh.locked = !sh.locked;
      save(); render();
      toast(sh.locked ? '已固定，開始填寫實際值與數量' : '已解除固定，可再修改欄位');
      return;
    }

    if (act === 'hdr-add') {
      var lab = ($('hdrLabel') || {}).value || '';
      var val = ($('hdrValue') || {}).value || '';
      if (!lab.trim()) { toast('請填寫欄位名稱', 'bad'); $('hdrLabel').focus(); return; }
      sh.header.push({ id: uid(), label: lab.trim(), value: val });
      save(); render();
      return;
    }
    if (act === 'hdr-del') {
      sh.header = sh.header.filter(function (x) { return x.id !== id; });
      save(); render(); return;
    }

    if (act === 'col-add') {
      var n = ($('colName') || {}).value || '';
      var st = ($('colStd') || {}).value || '';
      if (!n.trim()) { toast('請填寫查驗項目', 'bad'); $('colName').focus(); return; }
      sh.dataCols.push({ id: uid(), name: n.trim(), std: st.trim() });
      save(); render();
      return;
    }
    if (act === 'col-del') {
      sh.dataCols = sh.dataCols.filter(function (x) { return x.id !== id; });
      delete sh.dataVals[id];
      save(); render(); return;
    }

    if (act === 'mat-add') {
      var mn = ($('matName') || {}).value || '';
      var mu = ($('matUnit') || {}).value || '';
      if (!mn.trim()) { toast('請填寫材料名稱', 'bad'); $('matName').focus(); return; }
      var nm = { id: uid(), name: mn.trim(), unit: mu.trim() };
      sh.matCols.push(nm);
      sh.matVals[nm.id] = [];
      save(); render();
      return;
    }
    if (act === 'mat-del') {
      sh.matCols = sh.matCols.filter(function (x) { return x.id !== id; });
      delete sh.matVals[id];
      save(); render(); return;
    }
    if (act === 'mat-qty-add') {
      matEntries(sh, id).push({ id: uid(), v: '' });
      save(); render();
      var last = document.querySelector('[data-act="mat-qty"][data-id="' + id + '"]:last-of-type');
      if (last) last.focus();
      return;
    }
    if (act === 'mat-qty-del') {
      var eid2 = t.getAttribute('data-eid');
      sh.matVals[id] = matEntries(sh, id).filter(function (x) { return x.id !== eid2; });
      save(); render(); return;
    }

    if (act === 'sheet-del') {
      if (!confirm('確定刪除「' + (sh.title || '未命名') + '」這張查驗紀錄表？\n它的查驗資料與材料管控也會一併刪除。')) return;
      db.sheets = db.sheets.filter(function (x) { return x.id !== sh.id; });
      db.activeId = db.sheets.length ? db.sheets[0].id : null;
      save(); render();
      toast('已刪除');
      return;
    }

    if (act === 'print') {
      window.print();
      return;
    }
  }

  /* ---------------- 匯出 / 匯入 ---------------- */
  function exportJSON() {
    var blob = new Blob([JSON.stringify(db, null, 2)], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = '查驗助手v2_備份_' + todayISO() + '.json';
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    toast('已匯出備份');
  }
  function importJSON(file) {
    var fr = new FileReader();
    fr.onload = function () {
      try {
        var obj = JSON.parse(fr.result);
        if (!obj || !Array.isArray(obj.sheets)) throw new Error('格式不符');
        if (!confirm('匯入會覆蓋目前所有資料（共 ' + db.sheets.length + ' 張表），確定？')) return;
        obj.sheets.forEach(normSheet);
        db = obj;
        if (!db.activeId && db.sheets.length) db.activeId = db.sheets[0].id;
        save(); render();
        toast('已匯入 ' + db.sheets.length + ' 張表');
      } catch (err) {
        toast('匯入失敗：' + err.message, 'bad');
      }
    };
    fr.readAsText(file);
  }

  /* ---------------- 啟動 ---------------- */
  document.addEventListener('input', onInput);
  document.addEventListener('click', onClick);
  $('expBtn').addEventListener('click', exportJSON);
  $('impBtn').addEventListener('click', function () { $('impFile').click(); });
  $('impFile').addEventListener('change', function (e) {
    if (e.target.files && e.target.files[0]) importJSON(e.target.files[0]);
    e.target.value = '';
  });

  render();
})();
