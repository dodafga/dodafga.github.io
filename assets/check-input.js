/*!
 * check-input.js — 查驗紀錄表（純輸入）
 *
 * 設計原則（依 2026-12-01 需求）：
 *   1. 只輸入、不聯動。不讀取、不合併「樁位資料表」或其他頁面的資料來組列。
 *   2. 只問三件事：
 *        (1) 今天查驗哪幾支樁（樁號）
 *        (2) 各支樁的 EL 值
 *        (3) 各支樁的孔徑
 *   3. 用途只有兩個：
 *        (1) 聯動「樁位資料表」內的 EL 與孔徑（按「套用」才寫入，屬明確動作）
 *        (2) 核對「樁位資料」是否齊全（有查驗沒樁位 / 有樁位沒查驗）
 *
 * 儲存：
 *   inspection-check-input-v1  ← 查驗紀錄表本體（唯一來源，僅本元件寫入）
 *   inspection-pile-measure-v1 ← 樁位資料表（僅在按「套用」時寫入 m.el / m.dia）
 *
 * 瀏覽器：window.CheckInput
 */
(function (global) {
  'use strict';

  var CI_KEY = 'inspection-check-input-v1';
  var PM_KEY = 'inspection-pile-measure-v1';
  var CSS_ID = 'ci-style';

  /* ---------------- 小工具 ---------------- */

  function $(id) { return document.getElementById(id); }

  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function pad2(n) { return n < 10 ? '0' + n : '' + n; }

  function todayISO() {
    var d = new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function isoToSlash(iso) {
    var p = String(iso || '').split('-');
    return p.length === 3 ? p[0] + '/' + p[1] + '/' + p[2] : String(iso || '');
  }

  function normDate(v) {
    if (!v) return '';
    var s = String(v).trim();
    var m = s.match(/^(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})/);
    if (m) return m[1] + '-' + pad2(+m[2]) + '-' + pad2(+m[3]);
    return s;
  }

  function num(v) {
    var s = String(v == null ? '' : v).trim();
    return s === '' ? null : s;
  }

  function toast(msg, isErr) {
    var el = $('toast') || $('dfToast');
    if (!el) { try { console.log('[ci]', msg); } catch (e) { } return; }
    el.textContent = msg;
    el.className = 'toast show' + (isErr ? ' err' : '');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { el.className = 'toast'; }, 3400);
  }

  function readJSON(key, dflt) {
    try {
      var raw = global.localStorage && global.localStorage.getItem(key);
      if (!raw) return dflt;
      var v = JSON.parse(raw);
      return v == null ? dflt : v;
    } catch (e) { return dflt; }
  }

  function writeJSON(key, val) {
    try {
      global.localStorage.setItem(key, JSON.stringify(val));
      return true;
    } catch (e) {
      toast('本機儲存空間可能已滿，寫入失敗', true);
      return false;
    }
  }

  /* ---------------- 資料層 ---------------- */

  /** 讀查驗紀錄表（純輸入資料） */
  function rows() {
    var a = readJSON(CI_KEY, []);
    if (!Array.isArray(a)) return [];
    return a.filter(function (r) { return r && r.pile; });
  }

  /** 寫查驗紀錄表 */
  function saveRows(list) {
    return writeJSON(CI_KEY, (list || []).map(function (r) {
      return {
        id: String(r.id || ''),
        date: normDate(r.date),
        pile: String(r.pile || '').trim(),
        el: num(r.el),
        dia: num(r.dia),
        createdAt: String(r.createdAt || '')
      };
    }));
  }

  function uid() {
    return 'ci' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }

  /** 排序：日期新→舊，同日依樁號 */
  function sortRows(list) {
    return (list || []).slice().sort(function (a, b) {
      var c = String(b.date || '').localeCompare(String(a.date || ''));
      if (c) return c;
      return String(a.pile || '').localeCompare(String(b.pile || ''));
    });
  }

  function readPM() {
    var a = readJSON(PM_KEY, []);
    return Array.isArray(a) ? a : [];
  }

  function writePM(list) {
    return writeJSON(PM_KEY, list);
  }

  /**
   * 把查驗紀錄表的 EL／孔徑 寫進樁位資料表（只改 m.el、m.dia）
   * @returns {{applied:number, missing:string[]}}
   */
  function applyToPiles(dateISO) {
    var target = normDate(dateISO);
    var pm = readPM();
    var applied = 0, missing = [];

    rows().forEach(function (r) {
      if (target && normDate(r.date) !== target) return;
      var hit = null;
      for (var i = 0; i < pm.length; i++) {
        if (String(pm[i].pile || '') === r.pile && normDate(pm[i].date) === normDate(r.date)) {
          hit = pm[i];
          break;
        }
      }
      if (!hit) { missing.push(isoToSlash(r.date) + ' ' + r.pile); return; }
      hit.m = hit.m && typeof hit.m === 'object' ? hit.m : {};
      if (r.el != null) hit.m.el = r.el;
      if (r.dia != null) hit.m.dia = r.dia;
      applied++;
    });

    if (applied) {
      if (writePM(pm)) {
        /* 讓「樁位資料表」重繪：同頁不會觸發原生 storage 事件，
           因此手動派送一個帶 key 的 StorageEvent。 */
        try {
          global.dispatchEvent(new StorageEvent('storage', { key: PM_KEY, newValue: null }));
        } catch (e) {
          try { global.dispatchEvent(new Event('storage')); } catch (e2) { }
        }
        try { if (global.PileMeasure && global.PileMeasure._applyDefaults) global.PileMeasure._applyDefaults(false); } catch (e) { }
      }
    }
    return { applied: applied, missing: missing };
  }

  /** 核對：查驗紀錄表 vs 樁位資料表（同日比對樁號） */
  function reconcile(dateISO) {
    var target = normDate(dateISO);
    var ci = rows().filter(function (r) { return !target || normDate(r.date) === target; });
    var pm = readPM().filter(function (r) { return !target || normDate(r.date) === target; });

    var ciSet = {}, pmSet = {};
    ci.forEach(function (r) { ciSet[normDate(r.date) + '|' + r.pile] = r; });
    pm.forEach(function (r) {
      var pile = String(r.pile || '').trim();
      if (pile) pmSet[normDate(r.date) + '|' + pile] = r;
    });

    var noPile = [], noCheck = [];
    Object.keys(ciSet).forEach(function (k) {
      if (!pmSet[k]) noPile.push(ciSet[k].date + ' ' + ciSet[k].pile);
    });
    Object.keys(pmSet).forEach(function (k) {
      if (!ciSet[k]) noCheck.push(normDate(pmSet[k].date) + ' ' + String(pmSet[k].pile || ''));
    });

    return {
      total: ci.length,
      pileCount: pm.length,
      complete: ci.length > 0 && noPile.length === 0,
      noPile: noPile,
      noCheck: noCheck
    };
  }

  /* ---------------- 樣式 ---------------- */

  function injectCss() {
    if (document.getElementById(CSS_ID)) return;
    var st = document.createElement('style');
    st.id = CSS_ID;
    st.textContent = [
      '.ci-wrap{font-size:14px}',
      '.ci-lead{margin:0 0 12px;padding:10px 12px;border-radius:10px;background:#F6EDEC;border:1px solid #E3D2D0;color:#6b4443;font-size:12.5px;line-height:1.7}',
      '.ci-lead b{color:#7a4f4e}',
      '.ci-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px}',
      '.ci-fld{display:flex;flex-direction:column;gap:5px;min-width:0}',
      '.ci-fld.full{grid-column:1/-1}',
      '.ci-fld>span{font-size:12.5px;font-weight:700;color:#3a3a3e}',
      '.ci-fld .h{font-weight:500;color:#8a8a90;font-size:11.5px}',
      '.ci-fld input,.ci-fld select{width:100%;min-height:40px;padding:8px 10px;border:1px solid #dcd8d4;border-radius:9px;background:#fff;font-size:14px;color:#1b1b1d;font-family:inherit}',
      '.ci-fld input:focus,.ci-fld select:focus{outline:2px solid #7a4f4e;outline-offset:-1px}',
      '.ci-pick{display:grid;grid-template-columns:1fr 1fr;gap:8px}',
      '.ci-row{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}',
      '.ci-btn{border:0;border-radius:9px;padding:9px 14px;font-size:13.5px;font-weight:700;cursor:pointer;font-family:inherit;min-height:38px}',
      '.ci-btn.primary{background:#7a4f4e;color:#fff}',
      '.ci-btn.primary:disabled{background:#c9c2bd;cursor:default}',
      '.ci-btn.ghost{background:#f1efec;color:#3a3a3e;border:1px solid #e2ded9}',
      '.ci-tblwrap{overflow-x:auto;-webkit-overflow-scrolling:touch;margin-top:14px;border:1px solid #e6e2dd;border-radius:10px}',
      'table.ci-rec{width:100%;border-collapse:collapse;min-width:520px}',
      'table.ci-rec th{background:#F6EDEC;color:#6b4443;font-size:12px;font-weight:700;padding:9px 8px;text-align:left;border-bottom:1px solid #e6e2dd;white-space:nowrap}',
      'table.ci-rec td{padding:7px 8px;border-bottom:1px solid #f2efec;font-size:13px;vertical-align:middle}',
      'table.ci-rec tr:last-child td{border-bottom:0}',
      'table.ci-rec td.c,table.ci-rec th.c{text-align:center}',
      'table.ci-rec input.ci-cell{width:100%;min-width:64px;padding:5px 7px;border:1px solid #e2ded9;border-radius:7px;font-size:13px;font-family:inherit;text-align:right}',
      'table.ci-rec td .pile{font-weight:700;color:#1b1b1d}',
      'table.ci-rec .del{width:28px;height:28px;border:0;border-radius:7px;background:#f1efec;color:#8a3b3b;font-size:15px;line-height:1;cursor:pointer}',
      '.ci-empty{padding:20px;text-align:center;color:#8a8a90;font-size:13px}',
      '.ci-sum{display:flex;flex-wrap:wrap;gap:7px;margin-top:12px}',
      '.ci-pill{background:#f1efec;border:1px solid #e2ded9;border-radius:999px;padding:4px 11px;font-size:12.5px;color:#3a3a3e}',
      '.ci-pill b{color:#7a4f4e}',
      '.ci-pill.ok{background:#EDF1ED;border-color:#D3DED5;color:#2f6b45}',
      '.ci-pill.bad{background:#F8EDEC;border-color:#E5CFCD;color:#8a3b3b}',
      '.ci-report{margin-top:12px;padding:11px 13px;border-radius:10px;font-size:12.5px;line-height:1.8;border:1px solid #e6e2dd;background:#faf9f7;color:#3a3a3e;display:none}',
      '.ci-report.on{display:block}',
      '.ci-report .rt{font-weight:700;margin-bottom:6px;color:#1b1b1d}',
      '.ci-report .rl{color:#8a3b3b}',
      '.ci-report .ro{color:#8a6a2f}',
      '.ci-report code{background:#eeecea;padding:1px 5px;border-radius:4px;font-size:11.5px}',
      '.ci-note{margin-top:12px;padding:10px 12px;border-radius:10px;background:#f7f6f3;border:1px solid #e6e2dd;color:#5b5b60;font-size:12px;line-height:1.75}',
      '.ci-note b{color:#3a3a3e}',
      '@media (max-width:600px){',
      '.ci-grid{grid-template-columns:1fr}',
      '.ci-pick{grid-template-columns:1fr 1fr}',
      '.ci-row .ci-btn{flex:1 1 100%}',
      '}',
      '@media (max-width:380px){',
      '.ci-pick{grid-template-columns:1fr}',
      'table.ci-rec{min-width:460px}',
      '}'
    ].join('');
    document.head.appendChild(st);
  }

  /* ---------------- 掛載 ---------------- */

  function pierList() {
    try {
      var S = global.SuiteStore;
      if (S && S.pierList) return S.pierList();
    } catch (e) { }
    return [];
  }

  function pileNosOf(pier) {
    try {
      var S = global.SuiteStore;
      if (S && S.pileNosOf) return S.pileNosOf(S.load(), pier);
    } catch (e) { }
    return [];
  }

  function fillSelect(sel, list, ph) {
    if (!sel) return;
    sel.innerHTML = '';
    var o0 = document.createElement('option');
    o0.value = '';
    o0.textContent = ph || '— 請選擇 —';
    sel.appendChild(o0);
    (list || []).forEach(function (v) {
      var o = document.createElement('option');
      o.value = v;
      o.textContent = v;
      sel.appendChild(o);
    });
  }

  function mount(el) {
    if (!el) return null;
    injectCss();

    el.innerHTML = [
      '<div class="ci-wrap">',
      '  <p class="ci-lead">',
      '    <b>這裡只做輸入，不聯動其他頁面的資料。</b>只問三件事：① 今天查驗哪幾支樁　② 各支樁的 EL 值　③ 各支樁的孔徑。<br>',
      '    輸入完成後，用下方按鈕把 EL／孔徑<b>套用到「樁位資料表」</b>，或<b>核對樁位資料是否齊全</b>。',
      '  </p>',
      '  <div class="ci-grid">',
      '    <label class="ci-fld"><span>查驗日期 <span class="h">yyyy/mm/dd</span></span>',
      '      <input type="date" id="ciDate"></label>',
      '    <label class="ci-fld"><span>樁號 <span class="h">先選墩號，再選樁號</span></span>',
      '      <div class="ci-pick"><select id="ciPier"></select><select id="ciPile" disabled></select></div></label>',
      '    <label class="ci-fld"><span>EL 值 <span class="h">此支樁</span></span>',
      '      <input type="text" id="ciEl" inputmode="decimal" placeholder="例：-11.6" autocomplete="off"></label>',
      '    <label class="ci-fld"><span>孔徑 <span class="h">cm</span></span>',
      '      <input type="text" id="ciDia" inputmode="decimal" placeholder="例：60" autocomplete="off"></label>',
      '  </div>',
      '  <div class="ci-row">',
      '    <button type="button" class="ci-btn primary" id="ciAdd">＋ 新增這支樁</button>',
      '    <button type="button" class="ci-btn ghost" id="ciClear">清空欄位</button>',
      '  </div>',
      '  <div class="ci-sum" id="ciSum"></div>',
      '  <div class="ci-tblwrap">',
      '    <table class="ci-rec"><thead><tr>',
      '      <th class="c" style="width:42px">#</th>',
      '      <th style="width:104px">日期</th>',
      '      <th style="width:96px">樁號</th>',
      '      <th style="width:104px">EL 值</th>',
      '      <th style="width:96px">孔徑(cm)</th>',
      '      <th class="c" style="width:52px">操作</th>',
      '    </tr></thead><tbody id="ciBody"></tbody></table>',
      '  </div>',
      '  <div class="ci-empty" id="ciEmpty">尚無查驗紀錄</div>',
      '  <div class="ci-row">',
      '    <button type="button" class="ci-btn primary" id="ciApply">⇩ 套用 EL／孔徑到樁位資料表</button>',
      '    <button type="button" class="ci-btn ghost" id="ciCheck">✓ 核對樁位資料是否齊全</button>',
      '  </div>',
      '  <div class="ci-report" id="ciReport"></div>',
      '  <div class="ci-note">',
      '    <b>用途：</b>① 把本表的 EL／孔徑帶進「樁位資料表」（只覆蓋 EL 與孔徑，其他量測值不動）；',
      '    ② 核對「有查驗但樁位資料缺」與「有樁位資料但當日沒查驗」兩種情況。',
      '  </div>',
      '</div>'
    ].join('\n');

    var dateEl = $('ciDate'), pierEl = $('ciPier'), pileEl = $('ciPile');
    var elEl = $('ciEl'), diaEl = $('ciDia');

    dateEl.value = todayISO();
    fillSelect(pierEl, pierList(), '— 選擇墩號 —');

    function refreshPile() {
      var pier = pierEl.value, prev = pileEl.value;
      if (!pier) {
        pileEl.innerHTML = '';
        var o = document.createElement('option');
        o.value = '';
        o.textContent = '— 請先選墩號 —';
        pileEl.appendChild(o);
        pileEl.disabled = true;
        return;
      }
      var nos = pileNosOf(pier);
      fillSelect(pileEl, nos, '— 選擇樁號 —');
      pileEl.disabled = !nos.length;
      if (prev && nos.indexOf(prev) >= 0) pileEl.value = prev;
    }
    refreshPile();

    pierEl.addEventListener('change', function () {
      pileEl.value = '';
      refreshPile();
    });

    /* 只允許數字與小數點／負號 */
    [elEl, diaEl].forEach(function (inp) {
      inp.addEventListener('input', function () {
        var v = String(this.value || '').replace(/[^0-9.\-]/g, '');
        if (v !== this.value) this.value = v;
      });
    });

    function render() {
      var list = sortRows(rows());
      var body = $('ciBody');
      body.innerHTML = '';
      $('ciEmpty').style.display = list.length ? 'none' : 'block';

      var dates = {}, piles = {};
      list.forEach(function (r) {
        dates[normDate(r.date)] = 1;
        piles[r.pile] = 1;
      });
      var sum = $('ciSum');
      if (sum) {
        sum.innerHTML = '<span class="ci-pill">查驗紀錄 <b>' + list.length + '</b> 筆</span>' +
          '<span class="ci-pill">日期 <b>' + Object.keys(dates).length + '</b> 天</span>' +
          '<span class="ci-pill">樁號 <b>' + Object.keys(piles).length + '</b> 支</span>';
      }

      list.forEach(function (r, i) {
        var tr = document.createElement('tr');

        var td0 = document.createElement('td');
        td0.className = 'c';
        td0.textContent = i + 1;
        tr.appendChild(td0);

        var td1 = document.createElement('td');
        td1.textContent = isoToSlash(r.date) || '—';
        tr.appendChild(td1);

        var td2 = document.createElement('td');
        var sp = document.createElement('span');
        sp.className = 'pile';
        sp.textContent = r.pile;
        td2.appendChild(sp);
        tr.appendChild(td2);

        tr.appendChild(cellInput(r, 'el', '例：-11.6'));
        tr.appendChild(cellInput(r, 'dia', '例：60'));

        var tdop = document.createElement('td');
        tdop.className = 'c';
        var del = document.createElement('button');
        del.type = 'button';
        del.className = 'del';
        del.title = '刪除這筆';
        del.setAttribute('aria-label', '刪除 ' + r.pile);
        del.textContent = '×';
        del.addEventListener('click', function () {
          if (!global.confirm('確定刪除「' + isoToSlash(r.date) + '　' + r.pile + '」這筆查驗紀錄？')) return;
          var keep = rows().filter(function (x) { return x.id !== r.id; });
          if (saveRows(keep)) {
            render();
            toast('已刪除：' + r.pile);
          }
        });
        tdop.appendChild(del);
        tr.appendChild(tdop);

        body.appendChild(tr);
      });
    }

    function cellInput(r, field, ph) {
      var td = document.createElement('td');
      var inp = document.createElement('input');
      inp.type = 'text';
      inp.className = 'ci-cell';
      inp.inputMode = 'decimal';
      inp.value = r[field] == null ? '' : String(r[field]);
      inp.placeholder = ph;
      inp.setAttribute('aria-label', r.pile + ' ' + field);
      inp.addEventListener('input', function () {
        var v = String(this.value || '').replace(/[^0-9.\-]/g, '');
        if (v !== this.value) this.value = v;
      });
      inp.addEventListener('change', function () {
        var list = rows();
        for (var i = 0; i < list.length; i++) {
          if (list[i].id === r.id) {
            list[i][field] = num(this.value);
            break;
          }
        }
        if (saveRows(list)) toast('已更新 ' + r.pile + ' 的 ' + (field === 'el' ? 'EL 值' : '孔徑'));
      });
      td.appendChild(inp);
      return td;
    }

    /* 新增 */
    $('ciAdd').addEventListener('click', function () {
      var d = dateEl.value;
      var pile = pileEl.value;
      if (!d) { toast('請填寫查驗日期', true); dateEl.focus(); return; }
      if (!pile) { toast('請選擇樁號', true); pileEl.focus(); return; }

      var el = num(elEl.value), dia = num(diaEl.value);
      if (el != null && !/^-?\d+(\.\d+)?$/.test(String(el))) { toast('EL 值只能是數字（目前是「' + el + '」）', true); elEl.focus(); return; }
      if (dia != null && !/^\d+(\.\d+)?$/.test(String(dia))) { toast('孔徑只能是數字（目前是「' + dia + '」）', true); diaEl.focus(); return; }

      var list = rows();
      var dup = null;
      for (var i = 0; i < list.length; i++) {
        if (String(list[i].pile) === pile && normDate(list[i].date) === normDate(d)) { dup = list[i]; break; }
      }
      if (dup) {
        if (el != null) dup.el = el;
        if (dia != null) dup.dia = dia;
        if (saveRows(list)) {
          render();
          toast(pile + ' 在 ' + isoToSlash(d) + ' 已有紀錄，已更新 EL／孔徑');
        }
        return;
      }

      list.push({ id: uid(), date: d, pile: pile, el: el, dia: dia, createdAt: new Date().toISOString() });
      if (!saveRows(list)) return;
      render();
      elEl.value = '';
      diaEl.value = '';
      pileEl.value = '';
      toast('已新增：' + pile + '（' + isoToSlash(d) + '）');
    });

    $('ciClear').addEventListener('click', function () {
      pierEl.value = '';
      pileEl.value = '';
      elEl.value = '';
      diaEl.value = '';
      refreshPile();
      dateEl.focus();
    });

    /* 套用 */
    $('ciApply').addEventListener('click', function () {
      var all = rows();
      if (!all.length) { toast('查驗紀錄表還沒有資料', true); return; }
      if (!global.confirm('把查驗紀錄表的 EL／孔徑，套用到「樁位資料表」的相同日期＋樁號？\n只會覆蓋 EL 與孔徑，其他量測值不會動。')) return;

      var r = applyToPiles('');
      var msg = '已套用 ' + r.applied + ' 筆到樁位資料表';
      if (r.missing.length) msg += '；另有 ' + r.missing.length + ' 筆找不到對應樁位資料';
      toast(msg, r.missing.length > 0);

      var rep = $('ciReport');
      rep.className = 'ci-report on';
      rep.innerHTML = '<div class="rt">套用結果</div>' +
        '<div>成功套用 <b>' + r.applied + '</b> 筆（EL／孔徑）。</div>' +
        (r.missing.length
          ? '<div class="rl" style="margin-top:6px">找不到對應樁位資料（請先到「樁位資料表」新增）：<br>' +
            r.missing.map(function (x) { return '<code>' + esc(x) + '</code>'; }).join('　') + '</div>'
          : '<div class="ci-pill ok" style="margin-top:8px">全部都有對應的樁位資料</div>');
    });

    /* 核對 */
    $('ciCheck').addEventListener('click', function () {
      var d = dateEl.value;
      var r = reconcile(d);
      var rep = $('ciReport');
      rep.className = 'ci-report on';

      if (!r.total) {
        rep.innerHTML = '<div class="rt">核對結果</div><div class="rl">' +
          esc(isoToSlash(d)) + ' 沒有任何查驗紀錄，無法核對。</div>';
        return;
      }

      var head = r.complete
        ? '<div class="ci-pill ok">✓ ' + esc(isoToSlash(d)) + ' 的樁位資料齊全（' + r.total + ' 支）</div>'
        : '<div class="ci-pill bad">✗ ' + esc(isoToSlash(d)) + ' 有 ' + r.noPile.length + ' 支樁缺少樁位資料</div>';

      var html = '<div class="rt">核對結果　' + esc(isoToSlash(d)) + '</div>' + head +
        '<div style="margin-top:8px">查驗紀錄 <b>' + r.total + '</b> 筆　·　樁位資料 <b>' + r.pileCount + '</b> 筆</div>';

      if (r.noPile.length) {
        html += '<div class="rl" style="margin-top:8px">有查驗、但樁位資料缺（' + r.noPile.length + '）：<br>' +
          r.noPile.map(function (x) { return '<code>' + esc(x) + '</code>'; }).join('　') + '</div>';
      }
      if (r.noCheck.length) {
        html += '<div class="ro" style="margin-top:8px">有樁位資料、但當日沒查驗紀錄（' + r.noCheck.length + '）：<br>' +
          r.noCheck.map(function (x) { return '<code>' + esc(x) + '</code>'; }).join('　') + '</div>';
      }
      if (!r.noPile.length && !r.noCheck.length) {
        html += '<div class="ci-pill ok" style="margin-top:8px">兩邊完全對得上</div>';
      }
      rep.innerHTML = html;
    });

    window.addEventListener('storage', function (e) {
      if (!e || e.key === CI_KEY || e.key === PM_KEY) render();
    });

    render();

    return {
      refresh: render,
      rows: function () { return rows(); },
      applyToPiles: applyToPiles,
      reconcile: reconcile
    };
  }

  global.CheckInput = {
    KEY: CI_KEY,
    rows: rows,
    mount: mount,
    applyToPiles: applyToPiles,
    reconcile: reconcile,
    normDate: normDate
  };
})(typeof window !== 'undefined' ? window : this);
