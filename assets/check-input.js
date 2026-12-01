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

  /**
   * 讀樁位資料表。主鍵若空／損毀，依序回退 .bak、.corrupt、其他 pile 舊鍵，
   * 並把救回的內容寫回主鍵，避免「讀到空 → 套用時整份覆蓋成空」。
   */
  function readPM() {
    var main = readJSON(PM_KEY, null);
    if (!Array.isArray(main)) main = null;

    var cands = [PM_KEY + '.bak', PM_KEY + '.corrupt'];
    try {
      for (var i = 0; i < global.localStorage.length; i++) {
        var k = global.localStorage.key(i);
        if (k && k !== PM_KEY && k !== PM_KEY + '.bak' && k !== PM_KEY + '.corrupt' && /pile/i.test(k)) cands.push(k);
      }
    } catch (e) { }

    function filled(m) {
      var n = 0;
      if (m && typeof m === 'object') for (var q in m) if (m.hasOwnProperty(q) && m[q] != null && String(m[q]) !== '') n++;
      return n;
    }

    var idx = {}, order = [];
    function add(list) {
      if (!Array.isArray(list)) return;
      for (var n = 0; n < list.length; n++) {
        var r = list[n];
        if (!r || !r.pile) continue;
        var kk = String(r.date || '') + '|' + String(r.pile || '');
        if (!idx[kk]) { idx[kk] = r; order.push(kk); }
        else if (filled(r.m) > filled(idx[kk].m)) { idx[kk] = r; }
      }
    }
    add(main);
    for (var j2 = 0; j2 < cands.length; j2++) add(readJSON(cands[j2], null));

    var merged = order.map(function (kk) { return idx[kk]; });
    if (!merged.length) return main || [];
    if (!main || merged.length > main.length) {
      try { global.localStorage.setItem(PM_KEY, JSON.stringify(merged)); } catch (e) { }
    }
    return merged;
  }

  /**
   * 依「樁號」找樁位資料表裡的儀器高（m.el）與孔徑（m.dia）。
   * 先找同日期，找不到再退而找該樁號最近一筆。
   * @returns {{el:number|null, dia:number|null, date:string, exact:boolean}}
   */
  function pileDefaults(pile, dateISO) {
    var out = { el: null, dia: null, date: '', exact: false };
    if (!pile) return out;
    var target = normDate(dateISO);
    var pm = readPM();
    var same = null, latest = null;

    for (var i = 0; i < pm.length; i++) {
      var r = pm[i];
      if (String(r.pile || '').trim() !== String(pile).trim()) continue;
      var m = r.m || {};
      var el = num(m.el), dia = num(m.dia);
      if (el == null && dia == null) continue;
      var d = normDate(r.date);
      if (target && d === target) { same = { el: el, dia: dia, date: d }; break; }
      if (!latest || d > latest.date) latest = { el: el, dia: dia, date: d };
    }

    var hit = same || latest;
    if (!hit) return out;
    out.el = hit.el;
    out.dia = hit.dia;
    out.date = hit.date;
    out.exact = !!same;
    return out;
  }

  /**
   * 寫樁位資料表。寫入前先把舊值備份到 .bak，且「新資料筆數少於舊資料」時
   * 拒絕覆蓋（除非明確 force），避免任何一次套用把整份資料清空。
   */
  function writePM(list, force) {
    var next = Array.isArray(list) ? list : [];
    var prev = readJSON(PM_KEY, null);
    var prevN = Array.isArray(prev) ? prev.length : 0;
    if (!force && prevN > 0 && next.length < prevN) {
      toast('偵測到筆數會從 ' + prevN + ' 減為 ' + next.length + '，已中止寫入以保護資料', true);
      return false;
    }
    if (prevN > 0) {
      try { global.localStorage.setItem(PM_KEY + '.bak', JSON.stringify(prev)); } catch (e) { }
    }
    return writeJSON(PM_KEY, next);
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
      '.ci-hint{margin-top:8px;padding:7px 10px;border-radius:8px;background:#EDF1ED;border:1px solid #D3DED5;color:#2f6b45;font-size:11.5px;line-height:1.6;display:none}',
      '.ci-hint:not(:empty){display:block}',
      '.ci-hint.warn{background:#F8EDEC;border-color:#E5CFCD;color:#8a3b3b}',
      '.ci-auto{margin-top:12px;padding:11px 13px;border-radius:10px;border:1px solid #e6e2dd;background:#faf9f7;font-size:12.5px;line-height:1.75}',
      '.ci-auto.ok{background:#EDF1ED;border-color:#D3DED5}',
      '.ci-auto.bad{background:#F8EDEC;border-color:#E5CFCD}',
      '.ci-auto .ca-h{font-weight:800;color:#1b1b1d;font-size:13px;margin-bottom:7px}',
      '.ci-auto .ca-sub{font-weight:500;color:#8a8a90;font-size:11px;margin-left:4px}',
      '.ci-auto .ca-line{margin-top:5px}',
      '.ci-auto .ca-line.ok{color:#2f6b45;font-weight:700}',
      '.ci-auto .ca-line.bad{color:#8a3b3b;font-weight:700}',
      '.ci-auto .ca-line.warn{color:#8a6a2f}',
      '.ci-auto .ca-chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:7px}',
      '.ci-auto .ca-chip{background:#fff;border:1px solid #E5CFCD;color:#8a3b3b;border-radius:7px;padding:3px 9px;font-size:12px;font-weight:700;font-family:ui-monospace,Menlo,monospace}',
      '.ci-auto .ca-chip.warn{border-color:#E3D6B8;color:#8a6a2f}',
      '.ci-auto .ca-tip{margin-top:8px;color:#6b6b70;font-size:11.5px}',
      '.ci-auto .ca-foot{margin-top:9px;padding-top:8px;border-top:1px solid rgba(0,0,0,.07);color:#5b5b60;font-size:11.5px}',
      '.ci-auto .ca-none{color:#8a8a90}',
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
      '    輸入完成後，用下方按鈕把 EL／孔徑<b>套用到「樁位資料表」</b>。<b>樁位資料是否齊全會自動核對</b>，結果顯示在下方「樁位資料」區塊內。',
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
      '  <div class="ci-hint" id="ciAutoHint"></div>',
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
      '    <button type="button" class="ci-btn ghost" id="ciRescue">⟲ 找回樁位資料</button>',
            '  </div>',
      '  <div class="ci-report" id="ciReport"></div>',
      '  <div class="ci-note">',
      '    <b>用途：</b>① 把本表的 EL／孔徑帶進「樁位資料表」（只覆蓋 EL 與孔徑，其他量測值不動）；',
      '    ② <b>自動核對</b>：依查驗日期列出「有查驗、但樁位資料還沒有記錄」的樁號，以及「有樁位資料、但查驗資料還沒齊全」的樁號；<b>結果顯示在「樁位資料」區塊內</b>。',
      '    ③ 若樁位資料不見了，按 <b>⟲ 找回樁位資料</b> 會掃描本機備份並補回。',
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
      if (!elEl.dataset.manual && !diaEl.dataset.manual) fillFromPile();
    });

    /* 選了樁號就自動帶入該樁號的儀器高與 D */
    pileEl.addEventListener('change', fillFromPile);
    dateEl.addEventListener('change', function () {
      autoReconcile();
      if (!elEl.dataset.manual && !diaEl.dataset.manual) fillFromPile();
    });

    /**
     * 自動帶入：EL = 樁位資料表該樁號的儀器高；孔徑 = D（不足 60 以 60 計）
     * 已有手動輸入值時不覆蓋（除非是自動帶入的值）。
     */
    function fillFromPile() {
      var pile = pileEl.value;
      if (!pile) return;
      var d = pileDefaults(pile, dateEl.value);
      var hint = $('ciAutoHint');

      if (d.el != null && !elEl.dataset.manual) {
        elEl.value = String(d.el);
        elEl.dataset.auto = '1';
      }
      /* 孔徑：樁位資料有 D 就帶入，沒有就預設 D≧60cm */
      if (!diaEl.dataset.manual) {
        diaEl.value = String(d.dia != null ? d.dia : 60);
        diaEl.dataset.auto = '1';
      }

      if (hint) {
        if (d.el == null) {
          hint.className = 'ci-hint warn';
          hint.textContent = '此樁號在「樁位資料表」還沒有儀器高 EL，請手動輸入；孔徑已預設 D≧60cm。';
        } else {
          hint.className = 'ci-hint';
          hint.textContent = '已自動帶入' + (d.exact ? '' : '（' + isoToSlash(d.date) + ' 的紀錄）') +
            '：儀器高 EL ' + (d.el == null ? '—' : d.el) +
            '　·　D ' + (d.dia == null ? '—' : d.dia) + ' cm';
        }
      }
    }

    /* 只允許數字與小數點／負號 */
    [elEl, diaEl].forEach(function (inp) {
      inp.addEventListener('input', function () {
        var v = String(this.value || '').replace(/[^0-9.\-]/g, '');
        if (v !== this.value) this.value = v;
        /* 使用者自己改過就標記為手動，之後換樁號不再覆蓋 */
        inp.dataset.manual = '1';
        delete inp.dataset.auto;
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

      autoReconcile();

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
      var commit = function () {
        var list = rows();
        for (var i = 0; i < list.length; i++) {
          if (list[i].id === r.id) {
            list[i][field] = num(this.value);
            break;
          }
        }
        if (saveRows(list)) toast('已更新 ' + r.pile + ' 的 ' + (field === 'el' ? 'EL 值' : '孔徑'));
      };
      inp.addEventListener('input', function () {
        clearTimeout(inp.__ciT);
        var self = this;
        inp.__ciT = setTimeout(function () { commit.call(self); }, 500);
      });
      inp.addEventListener('change', commit);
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
      delete elEl.dataset.auto; delete elEl.dataset.manual;
      delete diaEl.dataset.auto; delete diaEl.dataset.manual;
      var h0 = $('ciAutoHint');
      if (h0) { h0.className = 'ci-hint'; h0.textContent = ''; }
      toast('已新增：' + pile + '（' + isoToSlash(d) + '）');
    });

    $('ciClear').addEventListener('click', function () {
      pierEl.value = '';
      pileEl.value = '';
      elEl.value = '';
      diaEl.value = '';
      delete elEl.dataset.auto; delete elEl.dataset.manual;
      delete diaEl.dataset.auto; delete diaEl.dataset.manual;
      var h1 = $('ciAutoHint');
      if (h1) { h1.className = 'ci-hint'; h1.textContent = ''; }
      refreshPile();
      dateEl.focus();
    });

    /* 套用 */
    /* 找回樁位資料：掃描本機所有可能的舊鍵值與備份，合併回主資料 */
    $('ciRescue').addEventListener('click', function () {
      var PM = global.PileMeasure;
      if (!PM || !PM._rescue) { toast('樁位資料模組未載入，請重新整理後再試', true); return; }
      var r;
      try { r = PM._rescue(); } catch (e) { toast('找回失敗：' + e.message, true); return; }

      if (!r || !r.sources || !r.sources.length) {
        /* 本機沒有 → 尝試從雲端備份取回 */
        var CDB = global.CloudDB;
        if (CDB && CDB.load) {
          toast('本機沒有資料，正在從雲端備份取回…');
          CDB.load().then(function (res) {
            var n = res && res.pile ? res.pile : 0;
            if (n) {
              toast('已從雲端備份取回 ' + n + ' 筆樁位資料');
            } else {
              toast('雲端備份也沒有樁位資料', true);
            }
            render();
            autoReconcile();
          }).catch(function (e) {
            toast('雲端取回失敗：' + (e && e.message ? e.message : e), true);
          });
          return;
        }
        toast('本機與雲端都找不到樁位資料', true);
        return;
      }
      if (!r.restored) {
        toast('已是最新，沒有需要補回的資料（現有 ' + (r.found ? r.found.length : 0) + ' 筆）');
      } else {
        toast('已找回 ' + r.restored + ' 筆樁位資料，共 ' + r.found.length + ' 筆');
      }
      try {
        global.dispatchEvent(new StorageEvent('storage', { key: PM_KEY, newValue: null }));
      } catch (e) { }
      render();
      autoReconcile();
    });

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

    /* 核對結果一律顯示在「樁位資料」區塊內，不顯示在別的地方 */
    function ensureReconHost() {
      var host = $('pmRecon');
      if (host) return host;
      var pile = $('pileCard');
      if (!pile) return null;
      host = document.createElement('div');
      host.id = 'pmRecon';
      host.className = 'ci-auto';
      var mountEl = $('pmMount');
      if (mountEl && mountEl.parentNode === pile) {
        pile.insertBefore(host, mountEl.nextSibling);
      } else {
        pile.appendChild(host);
      }
      return host;
    }

    /* 核對依「查驗日期」：優先用今日查驗的日期，其次用樁位資料的日期 */
    function reconDate() {
      var d = ($('ciDate') && $('ciDate').value) || ($('pmDate') && $('pmDate').value) || '';
      return normDate(d || todayISO());
    }

    /* 自動核對（不需按鈕，任何變動就重算） */
    function autoReconcile() {
      var box = ensureReconHost();
      if (!box) return;
      var date = reconDate();
      var r = reconcile(date);

      if (!r.total && !r.pileCount) {
        box.className = 'ci-auto';
        box.innerHTML = '<div class="ca-h">樁位資料核對　<span class="ca-sub">' + esc(isoToSlash(date)) + '</span></div>' +
          '<div class="ca-none">' + esc(isoToSlash(date)) + ' 尚無查驗紀錄與樁位資料。</div>';
        return;
      }

      var html = '<div class="ca-h">樁位資料核對　<span class="ca-sub">' + esc(isoToSlash(date)) + '　自動檢核</span></div>';

      if (r.noPile.length) {
        box.className = 'ci-auto bad';
        html += '<div class="ca-line bad">✗ 當日還有 <b>' + r.noPile.length + '</b> 支查驗還沒有樁位資料紀錄</div>';
        html += '<div class="ca-chips">' +
          r.noPile.map(function (x) { return '<span class="ca-chip">' + esc(x) + '</span>'; }).join('') +
          '</div>';
        html += '<div class="ca-tip">到「樁位資料表」補齊這幾支樁，或確認樁號是否輸入錯誤。</div>';
      } else if (r.total) {
        box.className = 'ci-auto ok';
        html += '<div class="ca-line ok">✓ 當日 ' + r.total + ' 筆查驗都有對應的樁位資料</div>';
      } else {
        box.className = 'ci-auto';
      }

      if (r.noCheck.length) {
        html += '<div class="ca-line warn">○ 當日另有 <b>' + r.noCheck.length + '</b> 支樁的查驗資料還沒齊全（有樁位資料、尚無查驗紀錄）</div>';
        html += '<div class="ca-chips">' +
          r.noCheck.map(function (x) { return '<span class="ca-chip warn">' + esc(x) + '</span>'; }).join('') +
          '</div>';
      }

      html += '<div class="ca-foot">' + esc(isoToSlash(date)) + '　查驗紀錄 <b>' + r.total + '</b> 筆　·　樁位資料 <b>' + r.pileCount + '</b> 筆</div>';
      box.innerHTML = html;
    }

    window.addEventListener('storage', function (e) {
      if (!e || e.key === CI_KEY || e.key === PM_KEY) render();
    });

    /* 樁位資料表在其他分頁被改寫時，回到本頁也重新核對 */
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) autoReconcile();
    });

    /* 樁位資料區塊自己的日期一改，核對結果就跟著換日 */
    function watchPmDate() {
      var d = $('pmDate');
      if (!d || d.__ciWatched) return;
      d.__ciWatched = 1;
      d.addEventListener('change', autoReconcile);
      d.addEventListener('input', autoReconcile);
    }
    watchPmDate();
    setTimeout(watchPmDate, 600);
    setTimeout(watchPmDate, 2000);

    /* 樁位資料在同一頁被新增／刪除時不會觸發 storage 事件，因此輕量輪詢重算 */
    var lastSig = '';
    function sig() {
      try {
        var pm = readPM(), ci = rows();
        return pm.length + '|' + ci.length + '|' + (($('pmDate') && $('pmDate').value) || '') + '|' + (($('ciDate') && $('ciDate').value) || '');
      } catch (e) { return ''; }
    }
    setInterval(function () {
      if (document.hidden) return;
      var s = sig();
      if (s !== lastSig) { lastSig = s; autoReconcile(); }
    }, 1500);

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
