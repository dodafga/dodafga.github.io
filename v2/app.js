/* 查驗助手 v2 · 主程式
 * 三個純紀錄區塊：查驗紀錄 / 查驗資料紀錄 / 材料管控表
 * 資料只存在本機 localStorage（v2- 前綴），不與原版資料混用、不上傳。
 */
(function () {
  'use strict';

  var K = {
    insp:      'v2-inspect-v1',
    inspOpts:  'v2-inspect-opts-v1',
    dataFlds:  'v2-data-fields-v1',
    dataRows:  'v2-data-rows-v1',
    mat:       'v2-mat-v1'
  };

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
  function roc(iso) {
    if (!iso) return '';
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
    if (!m) return iso;
    return (parseInt(m[1], 10) - 1911) + '.' + m[2] + '.' + m[3];
  }
  function num(v) {
    var n = parseFloat(String(v == null ? '' : v).replace(/,/g, ''));
    return isFinite(n) ? n : 0;
  }
  function fmtNum(n) {
    if (!isFinite(n)) return '0';
    var s = (Math.round(n * 1000) / 1000).toString();
    return s.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }

  function read(key, dflt) {
    try {
      var raw = localStorage.getItem(key);
      if (!raw) return dflt;
      var v = JSON.parse(raw);
      return v == null ? dflt : v;
    } catch (e) { return dflt; }
  }
  function write(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); return true; }
    catch (e) { toast('儲存失敗：瀏覽器空間可能已滿', 'bad'); return false; }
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

  /* ================================================================
   * 1. 查驗紀錄
   * ================================================================ */
  var OPT_FIELDS = [
    { k: 'staff',      t: '查驗人員' },
    { k: 'supervisor', t: '監造人員' }
  ];

  function opts() {
    var o = read(K.inspOpts, null);
    if (!o || typeof o !== 'object') o = {};
    if (!Array.isArray(o.staff)) o.staff = [];
    if (!Array.isArray(o.supervisor)) o.supervisor = [];
    if (typeof o.locked !== 'boolean') o.locked = false;
    return o;
  }
  function saveOpts(o) { write(K.inspOpts, o); }

  function renderOpts() {
    var o = opts();
    var box = $('optBox');
    box.innerHTML = '';

    OPT_FIELDS.forEach(function (f) {
      var col = document.createElement('div');
      col.className = 'opt-col';

      var lab = document.createElement('label');
      lab.textContent = f.t + '選項';
      col.appendChild(lab);

      var list = document.createElement('div');
      list.className = 'opt-list';
      if (!o[f.k].length) {
        var none = document.createElement('span');
        none.className = 'muted-sm';
        none.textContent = '尚無選項';
        list.appendChild(none);
      }
      o[f.k].forEach(function (name, i) {
        var tag = document.createElement('span');
        tag.className = 'opt-tag';
        tag.appendChild(document.createTextNode(name));
        if (!o.locked) {
          var x = document.createElement('button');
          x.type = 'button';
          x.textContent = '×';
          x.title = '移除';
          x.addEventListener('click', function () {
            var cur = opts();
            cur[f.k].splice(i, 1);
            saveOpts(cur);
            renderOpts();
            renderInspForm();
            renderInspTable();
          });
          tag.appendChild(x);
        }
        list.appendChild(tag);
      });
      col.appendChild(list);

      if (!o.locked) {
        var add = document.createElement('div');
        add.className = 'opt-add';
        var inp = document.createElement('input');
        inp.type = 'text';
        inp.placeholder = '新增' + f.t + '，例：' + (f.k === 'staff' ? '乘恩' : '旭程');
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn sm';
        btn.textContent = '＋ 加入';
        function doAdd() {
          var v = inp.value.trim();
          if (!v) return;
          var cur = opts();
          if (cur[f.k].indexOf(v) >= 0) { toast('「' + v + '」已在選單中', 'warn'); return; }
          cur[f.k].push(v);
          saveOpts(cur);
          inp.value = '';
          renderOpts();
          renderInspForm();
          renderInspTable();
        }
        btn.addEventListener('click', doAdd);
        inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); doAdd(); } });
        add.appendChild(inp);
        add.appendChild(btn);
        col.appendChild(add);
      }

      box.appendChild(col);
    });

    var st = $('optState');
    var lk = $('optLock');
    if (o.locked) {
      st.textContent = '已固定：選單內容不可再增減';
      st.className = 'opt-state locked';
      lk.textContent = '🔓 解除固定';
    } else {
      st.textContent = '設定中：可自由增減選項';
      st.className = 'opt-state';
      lk.textContent = '🔒 固定選單';
    }
  }

  function renderInspForm() {
    var o = opts();
    var box = $('inspForm');
    box.innerHTML = '';

    function fld(label, hint, node) {
      var d = document.createElement('div');
      d.className = 'fld';
      var l = document.createElement('label');
      l.textContent = label;
      if (hint) {
        var h = document.createElement('span');
        h.className = 'h';
        h.textContent = hint;
        l.appendChild(h);
      }
      d.appendChild(l);
      d.appendChild(node);
      return d;
    }

    var dIn = document.createElement('input');
    dIn.type = 'date';
    dIn.id = 'inspDate';
    dIn.value = todayISO();

    function sel(id, list, ph) {
      var s = document.createElement('select');
      s.id = id;
      var o0 = document.createElement('option');
      o0.value = '';
      o0.textContent = ph;
      s.appendChild(o0);
      list.forEach(function (n) {
        var op = document.createElement('option');
        op.value = n;
        op.textContent = n;
        s.appendChild(op);
      });
      return s;
    }

    var sIn = sel('inspStaff', o.staff, o.staff.length ? '— 選擇查驗人員 —' : '— 請先設定選項 —');
    var vIn = sel('inspSup', o.supervisor, o.supervisor.length ? '— 選擇監造人員 —' : '— 請先設定選項 —');

    var nIn = document.createElement('input');
    nIn.type = 'text';
    nIn.id = 'inspNo';
    nIn.placeholder = '例：PL4-1、PR4-2';

    box.appendChild(fld('日期', '', dIn));
    box.appendChild(fld('查驗人員', '', sIn));
    box.appendChild(fld('監造人員', '', vIn));
    box.appendChild(fld('編號', '樁號或位置', nIn));
  }

  function renderInspTable() {
    var rows = read(K.insp, []);
    var body = $('inspBody');
    body.innerHTML = '';
    $('inspCount').textContent = rows.length + ' 筆';

    if (!rows.length) {
      var tr = document.createElement('tr');
      var td = document.createElement('td');
      td.className = 'empty';
      td.colSpan = 6;
      td.textContent = '尚無查驗紀錄，請於上方填寫後按「＋ 新增查驗紀錄」';
      tr.appendChild(td);
      body.appendChild(tr);
      return;
    }

    rows.slice().sort(function (a, b) {
      return String(b.date || '').localeCompare(String(a.date || ''));
    }).forEach(function (r, i) {
      var tr = document.createElement('tr');
      tr.innerHTML =
        '<td class="c">' + (i + 1) + '</td>' +
        '<td class="nowrap">' + esc(roc(r.date)) + '</td>' +
        '<td>' + esc(r.staff || '–') + '</td>' +
        '<td>' + esc(r.supervisor || '–') + '</td>' +
        '<td>' + esc(r.no || '–') + '</td>' +
        '<td class="c"><button type="button" class="del" data-id="' + esc(r.id) + '" title="刪除">✕</button></td>';
      body.appendChild(tr);
    });

    Array.prototype.forEach.call(body.querySelectorAll('.del'), function (b) {
      b.addEventListener('click', function () {
        var id = b.getAttribute('data-id');
        if (!confirm('確定刪除這筆查驗紀錄？')) return;
        var list = read(K.insp, []).filter(function (r) { return r.id !== id; });
        write(K.insp, list);
        renderInspTable();
        toast('已刪除', 'ok');
      });
    });
  }

  function addInspect() {
    var date = $('inspDate').value;
    var staff = $('inspStaff').value;
    var sup = $('inspSup').value;
    var no = $('inspNo').value.trim();

    if (!date) return toast('請先選日期', 'warn');
    if (!no) return toast('請填編號（樁號或位置）', 'warn');

    var list = read(K.insp, []);
    var dup = list.some(function (r) {
      return r.date === date && String(r.no).replace(/\s/g, '') === no.replace(/\s/g, '');
    });
    if (dup && !confirm('同日同編號已存在，仍要新增嗎？')) return;

    list.push({ id: uid(), date: date, staff: staff, supervisor: sup, no: no, createdAt: new Date().toISOString() });
    if (!write(K.insp, list)) return;
    $('inspNo').value = '';
    renderInspTable();
    toast('已新增：' + roc(date) + '　' + no, 'ok');
  }

  /* ================================================================
   * 2. 查驗資料紀錄
   * ================================================================ */
  function dataFields() { return read(K.dataFlds, []); }
  function dataRows() { return read(K.dataRows, []); }

  function renderDataFields() {
    var flds = dataFields();
    var box = $('fldChips');
    box.innerHTML = '';
    if (!flds.length) {
      var s = document.createElement('span');
      s.className = 'muted-sm';
      s.textContent = '尚無項目，請先在上方新增項目名稱與單位';
      box.appendChild(s);
      return;
    }
    flds.forEach(function (f) {
      var c = document.createElement('span');
      c.className = 'chip';
      c.appendChild(document.createTextNode(f.name));
      if (f.unit) {
        var u = document.createElement('span');
        u.className = 'u';
        u.textContent = '(' + f.unit + ')';
        c.appendChild(u);
      }
      var x = document.createElement('button');
      x.type = 'button';
      x.textContent = '×';
      x.title = '移除項目（已填的數據會一併移除）';
      x.addEventListener('click', function () {
        if (!confirm('移除項目「' + f.name + '」？已填的數據會一併移除。')) return;
        write(K.dataFlds, dataFields().filter(function (z) { return z.id !== f.id; }));
        var rows = dataRows().map(function (r) {
          if (r.values) delete r.values[f.id];
          return r;
        });
        write(K.dataRows, rows);
        renderDataFields();
        renderDataForm();
        renderDataTable();
      });
      c.appendChild(x);
      box.appendChild(c);
    });
  }

  function renderDataForm() {
    var flds = dataFields();
    var box = $('dataForm');
    box.innerHTML = '';

    function fld(label, hint, node) {
      var d = document.createElement('div');
      d.className = 'fld';
      var l = document.createElement('label');
      l.textContent = label;
      if (hint) { var h = document.createElement('span'); h.className = 'h'; h.textContent = hint; l.appendChild(h); }
      d.appendChild(l); d.appendChild(node);
      return d;
    }

    var dIn = document.createElement('input');
    dIn.type = 'date';
    dIn.id = 'dataDate';
    dIn.value = todayISO();
    box.appendChild(fld('日期', '', dIn));

    if (!flds.length) {
      var note = document.createElement('div');
      note.className = 'fld';
      note.style.gridColumn = '1 / -1';
      note.innerHTML = '<label>數據</label><div class="muted-sm">請先新增項目，才會出現對應的輸入欄位。</div>';
      box.appendChild(note);
      return;
    }

    flds.forEach(function (f) {
      var inp = document.createElement('input');
      inp.type = 'number';
      inp.step = 'any';
      inp.id = 'dv-' + f.id;
      inp.placeholder = '0';
      box.appendChild(fld(f.name, f.unit || '', inp));
    });
  }

  function renderDataTable() {
    var flds = dataFields();
    var rows = dataRows();
    var head = $('dataHead');
    var body = $('dataBody');
    head.innerHTML = '';
    body.innerHTML = '';
    $('dataCount').textContent = rows.length + ' 筆';

    var trh = document.createElement('tr');
    trh.innerHTML = '<th style="width:52px" class="c">#</th><th style="width:120px">日期</th>' +
      flds.map(function (f) {
        return '<th class="num">' + esc(f.name) + (f.unit ? '<span style="font-weight:500;color:#6e6e74;font-size:11px"> (' + esc(f.unit) + ')</span>' : '') + '</th>';
      }).join('') +
      '<th style="width:64px" class="c">操作</th>';
    head.appendChild(trh);

    if (!rows.length) {
      var tr = document.createElement('tr');
      var td = document.createElement('td');
      td.className = 'empty';
      td.colSpan = 3 + flds.length;
      td.textContent = flds.length ? '尚無資料，請於上方填入數據後按「＋ 新增資料」' : '請先新增項目';
      tr.appendChild(td);
      body.appendChild(tr);
      return;
    }

    rows.slice().sort(function (a, b) {
      return String(b.date || '').localeCompare(String(a.date || ''));
    }).forEach(function (r, i) {
      var tr = document.createElement('tr');
      var html = '<td class="c">' + (i + 1) + '</td><td class="nowrap">' + esc(roc(r.date)) + '</td>';
      flds.forEach(function (f) {
        var v = r.values && r.values[f.id];
        html += '<td class="num">' + (v === '' || v == null ? '–' : esc(fmtNum(num(v)))) + '</td>';
      });
      html += '<td class="c"><button type="button" class="del" data-id="' + esc(r.id) + '" title="刪除">✕</button></td>';
      tr.innerHTML = html;
      body.appendChild(tr);
    });

    Array.prototype.forEach.call(body.querySelectorAll('.del'), function (b) {
      b.addEventListener('click', function () {
        if (!confirm('確定刪除這筆資料？')) return;
        var id = b.getAttribute('data-id');
        write(K.dataRows, dataRows().filter(function (r) { return r.id !== id; }));
        renderDataTable();
        toast('已刪除', 'ok');
      });
    });
  }

  function addDataField() {
    var name = $('fldName').value.trim();
    var unit = $('fldUnit').value.trim();
    if (!name) return toast('請填項目名稱', 'warn');
    var flds = dataFields();
    if (flds.some(function (f) { return f.name === name; })) return toast('項目「' + name + '」已存在', 'warn');
    flds.push({ id: uid(), name: name, unit: unit });
    write(K.dataFlds, flds);
    $('fldName').value = '';
    $('fldUnit').value = '';
    renderDataFields();
    renderDataForm();
    renderDataTable();
    toast('已新增項目：' + name, 'ok');
  }

  function addDataRow() {
    var flds = dataFields();
    if (!flds.length) return toast('請先新增項目', 'warn');
    var date = $('dataDate').value;
    if (!date) return toast('請先選日期', 'warn');
    var values = {}, any = false;
    flds.forEach(function (f) {
      var el = $('dv-' + f.id);
      var v = el ? el.value.trim() : '';
      values[f.id] = v;
      if (v !== '') any = true;
    });
    if (!any) return toast('請至少填一個數據', 'warn');
    var rows = dataRows();
    rows.push({ id: uid(), date: date, values: values, createdAt: new Date().toISOString() });
    if (!write(K.dataRows, rows)) return;
    flds.forEach(function (f) { var el = $('dv-' + f.id); if (el) el.value = ''; });
    renderDataTable();
    toast('已新增資料', 'ok');
  }

  /* ================================================================
   * 3. 材料管控表
   * ================================================================ */
  function mats() { return read(K.mat, []); }

  function renderMats() {
    var list = mats();
    var box = $('matList');
    box.innerHTML = '';
    $('matCount').textContent = list.length + ' 項';

    if (!list.length) {
      var e = document.createElement('div');
      e.className = 'muted-sm';
      e.style.padding = '14px 2px';
      e.textContent = '尚無材料，請於上方新增材料名稱與單位。';
      box.appendChild(e);
      return;
    }

    list.forEach(function (m) {
      var card = document.createElement('div');
      card.className = 'mat-card';

      var total = (m.rows || []).reduce(function (s, r) { return s + num(r.qty); }, 0);

      var h = document.createElement('div');
      h.className = 'mat-h';
      h.innerHTML =
        '<span class="nm">' + esc(m.name) + '</span>' +
        (m.unit ? '<span class="un">單位：' + esc(m.unit) + '</span>' : '') +
        '<span class="sum">合計 ' + esc(fmtNum(total)) + (m.unit ? '<small>' + esc(m.unit) + '</small>' : '') + '</span>' +
        '<button type="button" class="del" data-delmat="' + esc(m.id) + '" title="刪除整項材料">✕</button>';
      card.appendChild(h);

      var b = document.createElement('div');
      b.className = 'mat-b';

      var add = document.createElement('div');
      add.className = 'mat-add';
      add.innerHTML =
        '<input type="date" data-d="' + esc(m.id) + '" value="' + todayISO() + '">' +
        '<input type="number" step="any" data-q="' + esc(m.id) + '" placeholder="數量">' +
        '<input type="text" data-n="' + esc(m.id) + '" placeholder="備註（選填）">' +
        '<button type="button" class="btn sm" data-add="' + esc(m.id) + '">＋ 新增</button>';
      b.appendChild(add);

      var rows = (m.rows || []).slice().sort(function (a, c) {
        return String(c.date || '').localeCompare(String(a.date || ''));
      });

      var wrap = document.createElement('div');
      wrap.className = 'tbl-scroll';
      var tbl = document.createElement('table');
      tbl.className = 'tbl';
      tbl.style.minWidth = '420px';
      tbl.innerHTML = '<thead><tr><th style="width:52px" class="c">#</th><th style="width:120px">日期</th>' +
        '<th class="num" style="width:110px">數量</th><th>備註</th><th style="width:64px" class="c">操作</th></tr></thead>';
      var tb = document.createElement('tbody');
      if (!rows.length) {
        tb.innerHTML = '<tr><td class="empty" colspan="5">尚無紀錄</td></tr>';
      } else {
        rows.forEach(function (r, i) {
          var tr = document.createElement('tr');
          tr.innerHTML = '<td class="c">' + (i + 1) + '</td>' +
            '<td class="nowrap">' + esc(roc(r.date)) + '</td>' +
            '<td class="num">' + esc(fmtNum(num(r.qty))) + '</td>' +
            '<td>' + esc(r.note || '') + '</td>' +
            '<td class="c"><button type="button" class="del" data-delrow="' + esc(m.id) + '" data-rid="' + esc(r.id) + '" title="刪除">✕</button></td>';
          tb.appendChild(tr);
        });
      }
      tbl.appendChild(tb);
      wrap.appendChild(tbl);
      b.appendChild(wrap);
      card.appendChild(b);
      box.appendChild(card);
    });

    /* 事件 */
    Array.prototype.forEach.call(box.querySelectorAll('[data-add]'), function (btn) {
      btn.addEventListener('click', function () {
        var mid = btn.getAttribute('data-add');
        var dEl = box.querySelector('[data-d="' + mid + '"]');
        var qEl = box.querySelector('[data-q="' + mid + '"]');
        var nEl = box.querySelector('[data-n="' + mid + '"]');
        var qty = qEl.value.trim();
        if (qty === '') return toast('請填數量', 'warn');
        var list2 = mats();
        var m = list2.filter(function (z) { return z.id === mid; })[0];
        if (!m) return;
        if (!Array.isArray(m.rows)) m.rows = [];
        m.rows.push({ id: uid(), date: dEl.value || todayISO(), qty: qty, note: nEl.value.trim() });
        write(K.mat, list2);
        renderMats();
        toast('已新增', 'ok');
      });
    });

    Array.prototype.forEach.call(box.querySelectorAll('[data-delrow]'), function (btn) {
      btn.addEventListener('click', function () {
        if (!confirm('確定刪除這筆？')) return;
        var mid = btn.getAttribute('data-delrow');
        var rid = btn.getAttribute('data-rid');
        var list2 = mats();
        var m = list2.filter(function (z) { return z.id === mid; })[0];
        if (!m) return;
        m.rows = (m.rows || []).filter(function (r) { return r.id !== rid; });
        write(K.mat, list2);
        renderMats();
        toast('已刪除', 'ok');
      });
    });

    Array.prototype.forEach.call(box.querySelectorAll('[data-delmat]'), function (btn) {
      btn.addEventListener('click', function () {
        var mid = btn.getAttribute('data-delmat');
        var list2 = mats();
        var m = list2.filter(function (z) { return z.id === mid; })[0];
        if (!m) return;
        if (!confirm('刪除整項材料「' + m.name + '」？其下 ' + (m.rows || []).length + ' 筆紀錄會一併刪除。')) return;
        write(K.mat, list2.filter(function (z) { return z.id !== mid; }));
        renderMats();
        toast('已刪除材料', 'ok');
      });
    });
  }

  function addMat() {
    var name = $('matName').value.trim();
    var unit = $('matUnit').value.trim();
    if (!name) return toast('請填材料名稱', 'warn');
    var list = mats();
    if (list.some(function (m) { return m.name === name; })) return toast('材料「' + name + '」已存在', 'warn');
    list.push({ id: uid(), name: name, unit: unit, rows: [] });
    write(K.mat, list);
    $('matName').value = '';
    $('matUnit').value = '';
    renderMats();
    toast('已新增材料：' + name, 'ok');
  }

  /* ================================================================
   * 備份
   * ================================================================ */
  function exportAll() {
    var data = {
      _app: 'inspection-v2',
      _ver: 1,
      _at: new Date().toISOString(),
      inspect: read(K.insp, []),
      inspectOpts: opts(),
      dataFields: dataFields(),
      dataRows: dataRows(),
      materials: mats()
    };
    var blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = '查驗助手v2備份_' + todayISO().replace(/-/g, '') + '.json';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1200);
    toast('已匯出備份', 'ok');
  }

  function importAll(file) {
    var fr = new FileReader();
    fr.onload = function () {
      var d;
      try { d = JSON.parse(fr.result); } catch (e) { return toast('檔案格式錯誤，不是有效的 JSON', 'bad'); }
      if (!d || d._app !== 'inspection-v2') return toast('這不是查驗助手 v2 的備份檔', 'bad');
      if (!confirm('匯入會覆蓋目前這台裝置的 v2 資料，確定嗎？')) return;
      if (Array.isArray(d.inspect)) write(K.insp, d.inspect);
      if (d.inspectOpts) write(K.inspOpts, d.inspectOpts);
      if (Array.isArray(d.dataFields)) write(K.dataFlds, d.dataFields);
      if (Array.isArray(d.dataRows)) write(K.dataRows, d.dataRows);
      if (Array.isArray(d.materials)) write(K.mat, d.materials);
      renderAll();
      toast('已匯入備份', 'ok');
    };
    fr.readAsText(file);
  }

  /* ================================================================
   * 初始化
   * ================================================================ */
  function renderAll() {
    renderOpts();
    renderInspForm();
    renderInspTable();
    renderDataFields();
    renderDataForm();
    renderDataTable();
    renderMats();
  }

  function init() {
    $('optLock').addEventListener('click', function () {
      var o = opts();
      o.locked = !o.locked;
      saveOpts(o);
      renderOpts();
      renderInspForm();
      toast(o.locked ? '選單已固定' : '已解除固定，可再增減選項', 'ok');
    });

    $('inspAdd').addEventListener('click', addInspect);
    $('fldAdd').addEventListener('click', addDataField);
    $('dataAdd').addEventListener('click', addDataRow);
    $('matAdd').addEventListener('click', addMat);

    $('fldName').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); addDataField(); } });
    $('matName').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); addMat(); } });

    $('expBtn').addEventListener('click', exportAll);
    $('impBtn').addEventListener('click', function () { $('impFile').click(); });
    $('impFile').addEventListener('change', function () {
      if (this.files && this.files[0]) importAll(this.files[0]);
      this.value = '';
    });

    renderAll();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
