/* 查驗助手 v2 · 以「查驗紀錄表」為主體
 * 每張查驗紀錄表 = 一個工項，各自擁有：
 *   1. 表頭（可自訂欄位，可固定）
 *   2. 查驗資料表（設計／標準值 ｜ 實際量測值範本 → 空格 + 單位）
 *   3. 材料管控表（材料名稱 / 單位 / 數量 / 合計）
 *
 * 實際量測值範本語法：
 *   {單位}  → 產生一個空格，並在後面顯示單位（例：{cm}、{支}、{處}、{m}）
 *   {}      → 產生一個空格，無單位
 *   其餘文字 → 直接顯示
 *   例：上D19；{cm}／{支}   →  上D19； [__] cm ／ [__] 支
 *
 * 計算式（選填，每列各自一條）：
 *   a、b、c…  = 本列的 第 1、2、3 個空格
 *   r8        = 第 8 列的 第 1 個空格
 *   例：=r8-r3+0.1
 *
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
  function numOf(s) {
    var n = parseFloat(String(s == null ? '' : s).replace(/[,\s]/g, ''));
    return isFinite(n) ? n : NaN;
  }
  function fmtNum(n) {
    if (!isFinite(n)) return '0';
    return String(Math.round(n * 1000) / 1000);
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

  /* ---------------- 實際量測值範本 ---------------- */
  /* 把範本字串切成 token：文字 / 空格（含單位） */
  function parseTmpl(tmpl) {
    var s = String(tmpl == null ? '' : tmpl);
    if (!s) s = '{}';
    var out = [], re = /\{([^{}]*)\}/g, last = 0, i = 0, m;
    while ((m = re.exec(s))) {
      if (m.index > last) out.push({ t: 'text', v: s.slice(last, m.index) });
      out.push({ t: 'slot', unit: m[1], key: String.fromCharCode(97 + i) });
      i++;
      last = re.lastIndex;
    }
    if (last < s.length) out.push({ t: 'text', v: s.slice(last) });
    if (!i) {
      /* 完全沒有空格 → 整段視為文字（不再自動補空格） */
      return [{ t: 'text', v: s }];
    }
    return out;
  }
  function slotCount(tmpl) {
    var n = 0, toks = parseTmpl(tmpl);
    toks.forEach(function (k) { if (k.t === 'slot') n++; });
    return n;
  }
  function colVals(sh, col) {
    var v = sh.dataVals[col.id];
    if (!v || typeof v !== 'object' || Array.isArray(v)) { v = {}; sh.dataVals[col.id] = v; }
    return v;
  }
  function firstSlotNum(sh, col) {
    var v = colVals(sh, col);
    var toks = parseTmpl(col.tmpl);
    for (var i = 0; i < toks.length; i++) {
      if (toks[i].t === 'slot') return numOf(v[toks[i].key]);
    }
    return NaN;
  }
  /* 計算式：a/b/c = 本列空格，r8 = 第 8 列第 1 個空格 */
  function rowCalc(sh, col) {
    var f = String(col.calc == null ? '' : col.calc).replace(/^\s*=/, '').trim();
    if (!f) return null;
    if (!/^[0-9a-z+\-*/().\s]+$/.test(f)) return { err: '格式不正確' };
    var vals = colVals(sh, col);
    var ok = true;
    var expr = f.replace(/([a-z])(\d*)/g, function (m0, ch, num) {
      if (ch === 'r' && num) {
        var c2 = sh.dataCols[parseInt(num, 10) - 1];
        if (!c2) { ok = false; return '0'; }
        var n2 = firstSlotNum(sh, c2);
        if (!isFinite(n2)) { ok = false; return '0'; }
        return '(' + n2 + ')';
      }
      if (num) { ok = false; return '0'; }
      var n = numOf(vals[ch]);
      if (!isFinite(n)) { ok = false; return '0'; }
      return '(' + n + ')';
    });
    if (!ok) return { na: 1 };
    try {
      var r = Function('"use strict";return (' + expr + ')')();
      if (typeof r !== 'number' || !isFinite(r)) return { err: '無法計算' };
      return { v: Math.round(r * 1000) / 1000 };
    } catch (e) { return { err: '無法計算' }; }
  }

  /* ---------------- 資料層 ---------------- */
  function blankDB() { return { v: 3, activeId: null, sheets: [] }; }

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
    s.header.forEach(function (r) {
      if (!r.id) r.id = uid();
      if (typeof r.label !== 'string') r.label = '';
      if (typeof r.value !== 'string') r.value = r.value == null ? '' : String(r.value);
    });

    /* 查驗資料欄：舊版 {name,std} → 新版 {std,tmpl,calc} */
    s.dataCols.forEach(function (c) {
      if (!c.id) c.id = uid();
      if (typeof c.name !== 'string') c.name = '';
      if (typeof c.std !== 'string') c.std = c.std == null ? '' : String(c.std);
      if (c.name.trim()) {
        if (!c.std.trim()) c.std = c.name;
        else if (c.std.indexOf(c.name) < 0) c.std = c.name + '　' + c.std;
      }
      if (typeof c.tmpl !== 'string') c.tmpl = '{}';
      if (!String(c.tmpl).length) c.tmpl = '{}';
      if (typeof c.calc !== 'string') c.calc = '';
      /* 實際值：舊版單一字串 → 新版的第 1 個空格 */
      var v = s.dataVals[c.id];
      if (typeof v === 'string') {
        s.dataVals[c.id] = v.trim() ? { a: v } : {};
      } else if (!v || typeof v !== 'object' || Array.isArray(v)) {
        s.dataVals[c.id] = {};
      }
    });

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
  function matTotal(sh, mid) {
    return matEntries(sh, mid).reduce(function (a, e) {
      var n = numOf(e.v);
      return a + (isFinite(n) ? n : 0);
    }, 0);
  }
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

  /* 實際量測值：範本 → 輸入格 */
  function renderActual(sh, col) {
    var toks = parseTmpl(col.tmpl);
    var vals = colVals(sh, col);
    var h = '<span class="tm-wrap">';
    toks.forEach(function (k) {
      if (k.t === 'text') {
        h += '<span class="tm-text">' + esc(k.v) + '</span>';
      } else {
        h += '<span class="tm-slot">'
          + '<input class="cell-input slot-in" data-act="slot" data-id="' + esc(col.id) + '" data-slot="' + esc(k.key) + '"'
          + ' value="' + esc(vals[k.key] || '') + '" placeholder="　" inputmode="' + (k.unit ? 'decimal' : 'text') + '"'
          + ' title="空格 ' + esc(k.key) + '">'
          + (k.unit ? '<span class="tm-unit">' + esc(k.unit) + '</span>' : '')
          + '</span>';
      }
    });
    var r = rowCalc(sh, col);
    if (r) {
      if (r.v !== undefined) h += '<span class="calc-out" data-calc="' + esc(col.id) + '">＝<b>' + fmtNum(r.v) + '</b></span>';
      else if (r.na) h += '<span class="calc-out na" data-calc="' + esc(col.id) + '">＝<b>—</b></span>';
      else h += '<span class="calc-out bad" data-calc="' + esc(col.id) + '">＝<b>' + esc(r.err) + '</b></span>';
    }
    h += '</span>';
    return h;
  }

  /* 設定模式：範本預覽（小字） */
  function tmplPreview(tmpl) {
    var toks = parseTmpl(tmpl);
    var h = '';
    toks.forEach(function (k) {
      if (k.t === 'text') h += esc(k.v);
      else h += '<span class="pv-slot"></span>' + (k.unit ? '<span class="pv-unit">' + esc(k.unit) + '</span>' : '');
    });
    return h;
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
      ? '已固定：表頭與欄位不可再改，只能填「實際量測值」與「數量」。'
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
      h += '<input type="text" id="colStd" placeholder="設計／標準值，例：上D19◎12cm">';
      h += '<input type="text" id="colTmpl" placeholder="實際量測值範本，例：上D19；{cm}／{支}">';
      h += '<input type="text" id="colCalc" placeholder="計算式（選填）例：=r8-r3+0.1" style="max-width:220px">';
      h += '<button type="button" class="btn sm" data-act="col-add">＋ 新增項目</button>';
      h += '<button type="button" class="btn ghost sm" data-act="tmpl-pile">📥 套用預壘樁範本</button>';
      h += '</div>';
      h += '<div class="tmpl-help">'
        + '<b>範本語法</b>：<code>{cm}</code> 產生一個空格並顯示單位 cm；<code>{}</code> 只產生空格不帶單位；其餘文字照原樣顯示。'
        + '　例：<code>上D19；{cm}／{支}</code> → 上D19；<u>＿</u>cm／<u>＿</u>支。'
        + '<br><b>計算式</b>：<code>a</code>～<code>c</code> 代表本列第 1～3 個空格，<code>r8</code> 代表第 8 列第 1 個空格，例：<code>=r8-r3+0.1</code>。'
        + '</div>';
    }

    h += '<div class="tbl-scroll"><table class="tbl tmpl-tbl">';
    h += '<thead><tr><th class="c" style="width:46px">#</th><th style="width:33%">設計／標準值</th><th>實際量測值</th>'
      + (locked ? '' : '<th class="c" style="width:56px">操作</th>') + '</tr></thead><tbody>';
    if (!sh.dataCols.length) {
      h += '<tr><td colspan="' + (locked ? 3 : 4) + '" class="tbl-empty">尚無查驗項目'
        + (locked ? '' : '，請於上方新增，或按「📥 套用預壘樁範本」') + '。</td></tr>';
    }
    sh.dataCols.forEach(function (c, i) {
      h += '<tr>';
      h += '<td class="c">' + (i + 1) + '</td>';

      /* 設計／標準值 */
      if (locked) {
        h += '<td class="std-cell">' + (esc(c.std) || '<span class="muted-sm">—</span>') + '</td>';
      } else {
        h += '<td><input class="cell-input w100" data-act="col-std" data-id="' + esc(c.id) + '" value="' + esc(c.std) + '" placeholder="設計／標準值"></td>';
      }

      /* 實際量測值 */
      if (locked) {
        h += '<td class="act-cell">' + renderActual(sh, c) + '</td>';
      } else {
        h += '<td class="act-cell">'
          + '<input class="cell-input w100" data-act="col-tmpl" data-id="' + esc(c.id) + '" value="' + esc(c.tmpl) + '" placeholder="例：上D19；{cm}／{支}">'
          + '<div class="tmpl-prev" data-prev="' + esc(c.id) + '">' + tmplPreview(c.tmpl) + '</div>'
          + '<input class="cell-input w100 calc-in" data-act="col-calc" data-id="' + esc(c.id) + '" value="' + esc(c.calc) + '" placeholder="計算式（選填）例：=a-b+0.1">'
          + '</td>';
      }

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

    var col = sh.dataCols.filter(function (x) { return x.id === id; })[0];
    if (!col) return;

    if (act === 'col-std') { col.std = t.value; save(); return; }
    if (act === 'col-calc') {
      col.calc = t.value; save();
      var outs = document.querySelector('[data-calc="' + id + '"]');
      if (outs) {
        var nr0 = rowCalc(sh, col);
        if (nr0 && nr0.v !== undefined) { outs.className = 'calc-out'; outs.innerHTML = '＝<b>' + fmtNum(nr0.v) + '</b>'; }
        else if (nr0 && nr0.na) { outs.className = 'calc-out na'; outs.innerHTML = '＝<b>—</b>'; }
        else if (nr0 && nr0.err) { outs.className = 'calc-out bad'; outs.innerHTML = '＝<b>' + esc(nr0.err) + '</b>'; }
        else { outs.parentNode.removeChild(outs); }
      }
      return;
    }
    if (act === 'col-tmpl') {
      col.tmpl = t.value; save();
      var pv = document.querySelector('[data-prev="' + id + '"]');
      if (pv) pv.innerHTML = tmplPreview(col.tmpl);
      return;
    }
    if (act === 'slot') {
      var key = t.getAttribute('data-slot');
      var vals = colVals(sh, col);
      vals[key] = t.value;
      save();
      /* 重算本列與其他列的計算式 */
      var out = document.querySelector('[data-calc="' + id + '"]');
      if (out) {
        var nr = rowCalc(sh, col);
        if (nr && nr.v !== undefined) out.innerHTML = '＝<b>' + fmtNum(nr.v) + '</b>';
        else if (nr && nr.na) out.innerHTML = '＝<b>—</b>';
      }
      sh.dataCols.forEach(function (c) {
        if (!c.calc || c.id === id) return;
        var o2 = document.querySelector('[data-calc="' + c.id + '"]');
        if (!o2) return;
        var n2 = rowCalc(sh, c);
        if (n2 && n2.v !== undefined) o2.innerHTML = '＝<b>' + fmtNum(n2.v) + '</b>';
        else if (n2 && n2.na) o2.innerHTML = '＝<b>—</b>';
      });
      return;
    }
  }

  /* 預壘樁範本 */
  var PILE_TPL = [
    ['上D19◎12cm', '上D19；{cm}／{支}', ''],
    ['下D19◎20cm', '下D19；{cm}／{支}', ''],
    ['深度L=21.55m', '深度＝{m}', ''],
    ['主筋搭接Ld=1m', '主筋搭接Ld＝{m}', ''],
    ['銲道≧4.5cm，三處', '銲道＝{cm}，{處}', ''],
    ['箍筋搭接Ld=60cm', '箍筋搭接Ld＝{cm}', ''],
    ['兩處焊道≧10cm', '焊道＝{cm}，{處}', ''],
    ['儀器高：EL', 'EL＝{m}', ''],
    ['垂直度≦1/100', '垂直度≦1/100　{}', ''],
    ['鋼筋頂EL1.2', 'EL：{m}', '=r8-r3+0.1'],
    ['D≧60cm', 'D＝{cm}', '']
  ];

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
      toast(sh.locked ? '已固定，開始填寫實際量測值與數量' : '已解除固定，可再修改欄位');
      return;
    }

    if (act === 'hdr-add') {
      var lab = ($('hdrLabel') || {}).value || '';
      var val = ($('hdrValue') || {}).value || '';
      if (!lab.trim()) { toast('請填寫欄位名稱', 'bad'); if ($('hdrLabel')) $('hdrLabel').focus(); return; }
      sh.header.push({ id: uid(), label: lab.trim(), value: val });
      save(); render();
      return;
    }
    if (act === 'hdr-del') {
      sh.header = sh.header.filter(function (x) { return x.id !== id; });
      save(); render(); return;
    }

    if (act === 'col-add') {
      var st = (($('colStd') || {}).value || '').trim();
      var tp = (($('colTmpl') || {}).value || '').trim() || '{}';
      var cl = (($('colCalc') || {}).value || '').trim();
      if (!st && tp === '{}') { toast('請填寫設計／標準值', 'bad'); if ($('colStd')) $('colStd').focus(); return; }
      sh.dataCols.push({ id: uid(), std: st, tmpl: tp, calc: cl });
      save(); render();
      return;
    }
    if (act === 'tmpl-pile') {
      if (sh.dataCols.length && !confirm('會把這 11 項範本加在現有 ' + sh.dataCols.length + ' 項之後，確定？')) return;
      PILE_TPL.forEach(function (r) {
        sh.dataCols.push({ id: uid(), std: r[0], tmpl: r[1], calc: r[2] });
      });
      save(); render();
      toast('已套用預壘樁範本 11 項');
      return;
    }
    if (act === 'col-del') {
      if (!confirm('確定移除這項查驗項目？已填的實際量測值也會一併刪除。')) return;
      sh.dataCols = sh.dataCols.filter(function (x) { return x.id !== id; });
      delete sh.dataVals[id];
      save(); render(); return;
    }

    if (act === 'mat-add') {
      var mn = ($('matName') || {}).value || '';
      var mu = ($('matUnit') || {}).value || '';
      if (!mn.trim()) { toast('請填寫材料名稱', 'bad'); if ($('matName')) $('matName').focus(); return; }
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
      var all = document.querySelectorAll('[data-act="mat-qty"][data-id="' + id + '"]');
      if (all.length) all[all.length - 1].focus();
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

    if (act === 'print') { window.print(); return; }
  }

  /* 材料數量輸入（不重畫整個畫面） */
  document.addEventListener('input', function (e) {
    var t = e.target;
    if (!t.getAttribute) return;
    if (t.getAttribute('data-act') !== 'mat-qty') return;
    var sh = activeSheet();
    if (!sh) return;
    var mid = t.getAttribute('data-id');
    var eid = t.getAttribute('data-eid');
    var arr = matEntries(sh, mid);
    if (!eid) {
      var ne = { id: uid(), v: t.value };
      arr.push(ne);
      t.setAttribute('data-eid', ne.id);
    } else {
      var e2 = arr.filter(function (x) { return x.id === eid; })[0];
      if (e2) e2.v = t.value;
    }
    save(); updateMatTotals(sh);
  });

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
