/* 查驗助手 v2 · 主紀錄表
 * 三區塊：查驗紀錄（契約細項表頭）／材料紀錄／資料紀錄
 */
(function (global) {
  'use strict';
  var S = global.V2Store, U = global.V2UI;
  var $ = U.$, el = U.el;

  var root = null;

  /* ================= 查驗紀錄 ================= */
  var INSPECT_COLS = [
    { k: 'date', t: '日期', w: '120px', type: 'date' },
    { k: 'staff', t: '人員', w: '110px', type: 'text' },
    { k: 'no', t: '編號', w: '150px', type: 'text' }
  ];

  var state = {
    date: U.today(),
    staff: '',
    no: '',
    contract: ''
  };

  function readInspect() { return S.readList(S.KEYS.inspect); }
  function readMat() { return S.readList(S.KEYS.material); }
  function readData() { return S.readList(S.KEYS.data); }
  function matSchema() { return S.readObj(S.KEYS.matSchema, { fields: [] }); }
  function dataSchema() { return S.readObj(S.KEYS.dataSchema, { fields: [] }); }

  /* ---------- 契約細項（表頭） ---------- */
  function contractCard() {
    var inp = el('input', { type: 'text', id: 'rcContract', value: state.contract, placeholder: '例：壹.二.43 預壘樁，直徑=60cm' });
    inp.addEventListener('input', U.debounce(function () {
      state.contract = inp.value;
      S.writeObj('contract', { text: inp.value });
      refreshFormsIfAny();
    }, 400));
    var saved = S.readObj('contract', { text: '' });
    if (!state.contract && saved && saved.text) { state.contract = saved.text; inp.value = saved.text; }

    return el('div', { class: 'card' }, [
      el('div', { class: 'card-h' }, [
        el('div', {}, [
          el('h3', { text: '契約細項' }),
          el('div', { class: 'hint', text: '所有資料都從這一欄開始；查驗單與照片表會自動帶入。' })
        ])
      ]),
      el('div', { class: 'card-b' }, [
        el('div', { class: 'fld' }, [
          el('label', { text: '契約細項（施工項目與單元位置）' }),
          inp
        ])
      ])
    ]);
  }

  /* ---------- 查驗紀錄 ---------- */
  function inspectCard() {
    var dIn = el('input', { type: 'date', value: state.date });
    var sIn = el('input', { type: 'text', value: state.staff, placeholder: '例：乘恩', list: 'dlStaff' });
    var nIn = el('input', { type: 'text', value: state.no, placeholder: '例：PL2, PL3, PL4' });

    dIn.addEventListener('change', function () { state.date = dIn.value; });
    sIn.addEventListener('input', function () { state.staff = sIn.value; });
    nIn.addEventListener('input', function () { state.no = nIn.value; });

    var addBtn = el('button', { class: 'btn', text: '＋ 新增查驗紀錄' });
    addBtn.addEventListener('click', function () {
      var date = dIn.value, staff = sIn.value.trim(), no = nIn.value.trim();
      if (!date) return U.toast('請先選日期', 'warn');
      if (!no) return U.toast('請填編號（樁號或位置）', 'warn');
      var dup = readInspect().some(function (r) { return r.date === date && String(r.no).replace(/\s/g, '') === no.replace(/\s/g, ''); });
      if (dup && !confirm('同日同編號已存在，仍要新增嗎？')) return;
      var r = S.upsert(S.KEYS.inspect, { date: date, staff: staff, no: no, createdAt: new Date().toISOString() });
      if (!r.ok) return U.toast(r.message || '寫入失敗', 'bad');
      U.toast('已新增：' + date + '　' + no, 'ok');
      nIn.value = ''; state.no = '';
      render();
      document.dispatchEvent(new CustomEvent('v2-data-changed'));
    });

    var rows = readInspect().slice().sort(function (a, b) {
      return String(b.date).localeCompare(String(a.date));
    });

    var trs = rows.map(function (r, i) {
      return el('tr', {}, [
        el('td', { class: 'nowrap', text: U.roc(r.date) || r.date }),
        el('td', { text: r.staff || '–' }),
        el('td', { text: r.no || '–' }),
        el('td', {}, [
          el('button', {
            class: 'btn danger sm', text: '刪除', onclick: function () {
              U.confirm({
                title: '刪除查驗紀錄',
                body: '確定刪除　' + (r.date || '') + '　' + (r.no || '') + '　這筆紀錄？',
                okText: '刪除', danger: true
              }).then(function (ok) {
                if (!ok) return;
                S.removeById(S.KEYS.inspect, r.id);
                U.toast('已刪除', 'ok');
                render();
                document.dispatchEvent(new CustomEvent('v2-data-changed'));
              });
            }
          })
        ])
      ]);
    });

    return el('div', { class: 'card' }, [
      el('div', { class: 'card-h' }, [
        el('div', {}, [
          el('h3', { text: '查驗紀錄' }),
          el('div', { class: 'hint', text: '日期 · 人員 · 編號（' + rows.length + ' 筆）' })
        ])
      ]),
      el('div', { class: 'card-b' }, [
        el('div', { class: 'grid g4' }, [
          el('div', { class: 'fld' }, [el('label', { text: '日期' }), dIn]),
          el('div', { class: 'fld' }, [el('label', { text: '人員' }), sIn]),
          el('div', { class: 'fld' }, [el('label', { text: '編號' }), nIn]),
          el('div', { class: 'fld', style: { justifyContent: 'flex-end' } }, [addBtn])
        ])
      ]),
      el('div', { class: 'card-b tight' }, [
        el('div', { class: 'tbl-scroll' }, [
          el('table', { class: 'tbl' }, [
            el('thead', {}, [el('tr', {}, INSPECT_COLS.map(function (c) { return el('th', { text: c.t }); }).concat([el('th', { text: '', style: { width: '70px' } })]))]),
            el('tbody', {}, rows.length ? trs : [el('tr', {}, [el('td', { class: 'empty', colspan: 4, text: '還沒有查驗紀錄，先在上面新增一筆。' })])])
          ])
        ])
      ])
    ]);
  }

  /* ---------- 通用：可自訂欄位的紀錄表 ---------- */
  function schemaEditor(kind, title, hint, storeKeySchema, storeKeyData, unitLabel) {
    var schema = storeKeySchema === S.KEYS.matSchema ? matSchema() : dataSchema();
    var fields = (schema.fields || []).slice();

    var host = el('div', {});
    function drawFields() {
      host.innerHTML = '';
      if (!fields.length) {
        host.appendChild(el('div', { class: 'muted small', text: '尚未設定欄位。按「＋ 新增欄位」開始。' }));
        return;
      }
      fields.forEach(function (f, i) {
        var nameIn = el('input', { type: 'text', value: f.name || '', placeholder: '欄位名稱' });
        var unitIn = el('input', { type: 'text', value: f.unit || '', placeholder: '單位' });
        nameIn.addEventListener('input', function () { f.name = nameIn.value; });
        unitIn.addEventListener('input', function () { f.unit = unitIn.value; });
        host.appendChild(el('div', { class: 'flex', style: { marginBottom: '7px' } }, [
          el('div', { class: 'fld', style: { flex: '2' } }, [nameIn]),
          el('div', { class: 'fld', style: { flex: '1' } }, [unitIn]),
          el('button', {
            class: 'btn danger sm', text: '✕', style: { minWidth: '34px' },
            onclick: function () { fields.splice(i, 1); drawFields(); }
          })
        ]));
      });
    }
    drawFields();

    var addFld = el('button', { class: 'btn ghost sm', text: '＋ 新增欄位' });
    addFld.addEventListener('click', function () { fields.push({ name: '', unit: '' }); drawFields(); });

    var lockBtn = el('button', { class: 'btn sm', text: '🔒 鎖定並開始紀錄' });
    lockBtn.addEventListener('click', function () {
      var clean = fields.filter(function (f) { return String(f.name || '').trim(); })
        .map(function (f) { return { name: f.name.trim(), unit: String(f.unit || '').trim() }; });
      if (!clean.length) return U.toast('至少要有一個欄位名稱', 'warn');
      var r = S.writeObj(storeKeySchema, { fields: clean, locked: true, lockedAt: new Date().toISOString() });
      U.toast('已鎖定 ' + clean.length + ' 個欄位，開始紀錄', 'ok');
      render();
      document.dispatchEvent(new CustomEvent('v2-data-changed'));
    });

    var hasLocked = !!(schema.locked && (schema.fields || []).length);

    return el('div', { class: 'card' }, [
      el('div', { class: 'card-h' }, [
        el('div', {}, [el('h3', { text: title }), el('div', { class: 'hint', text: hint })])
      ]),
      el('div', { class: 'card-b' }, [
        hasLocked
          ? el('div', { class: 'flex small' }, [
              el('span', { class: 'tag ok', text: '已鎖定' }),
              el('span', { class: 'muted', text: (schema.fields || []).map(function (f) { return f.name + (f.unit ? '(' + f.unit + ')' : ''); }).join('、') }),
              el('div', { class: 'sp' }),
              el('button', {
                class: 'btn ghost sm', text: '重新設定欄位', onclick: function () {
                  U.confirm({ title: '重新設定欄位', body: '既有紀錄會保留，但新欄位可能對不上舊資料。要繼續嗎？', okText: '繼續' })
                    .then(function (ok) { if (ok) { S.writeObj(storeKeySchema, { fields: schema.fields || [], locked: false }); render(); } });
                }
              })
            ])
          : el('div', {}, [
              el('div', { class: 'sec-t', text: '設定欄位' }),
              host,
              el('div', { class: 'row-actions', style: { marginTop: '10px' } }, [addFld, lockBtn])
            ])
      ])
    ]);
  }

  function customRecordCard(kind, title, hint, schemaKey, dataKey) {
    var schema = schemaKey === S.KEYS.matSchema ? matSchema() : dataSchema();
    var fields = (schema.fields || []);
    var rows = S.readList(dataKey);

    function tableSection() {
      if (!fields.length) return null;
      var draft = {};
      var inputs = {};

      var dateIn = el('input', { type: 'date', value: U.today() });
      var inputsRow = fields.map(function (f) {
        var inp = el('input', { type: 'text', placeholder: f.unit || '' });
        inputs[f.name] = inp;
        return el('div', { class: 'fld' }, [
          el('label', {}, [document.createTextNode(f.name), f.unit ? el('span', { class: 'u', text: '（' + f.unit + '）' }) : null]),
          inp
        ]);
      });

      var addBtn = el('button', { class: 'btn', text: '＋ 新增紀錄' });
      addBtn.addEventListener('click', function () {
        if (!dateIn.value) return U.toast('請選日期', 'warn');
        var vals = {}, any = false;
        fields.forEach(function (f) {
          var v = String(inputs[f.name].value || '').trim();
          vals[f.name] = v;
          if (v !== '') any = true;
        });
        if (!any) return U.toast('至少要填一個數值', 'warn');
        var row = { date: dateIn.value, vals: vals, createdAt: new Date().toISOString() };
        var r = S.writeList(dataKey, rows.concat([Object.assign({ id: S.uid('m') }, row)]), {});
        if (!r.ok) return U.toast(r.message || '寫入失敗', 'bad');
        U.toast('已新增一筆' + title, 'ok');
        render();
        document.dispatchEvent(new CustomEvent('v2-data-changed'));
      });

      var sorted = rows.slice().sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); });
      var trs = sorted.map(function (r) {
        return el('tr', {}, [
          el('td', { class: 'nowrap', text: U.roc(r.date) || r.date })
        ].concat(fields.map(function (f) {
          var v = r.vals && r.vals[f.name] != null ? r.vals[f.name] : '';
          return el('td', { class: 'num', text: v === '' ? '–' : v });
        })).concat([
          el('td', {}, [el('button', {
            class: 'btn danger sm', text: '刪除', onclick: function () {
              U.confirm({ title: '刪除紀錄', body: '確定刪除 ' + (r.date || '') + ' 這筆？', okText: '刪除', danger: true })
                .then(function (ok) {
                  if (!ok) return;
                  S.removeById(dataKey, r.id);
                  U.toast('已刪除', 'ok');
                  render();
                  document.dispatchEvent(new CustomEvent('v2-data-changed'));
                });
            }
          })])
        ]));
      });

      return el('div', {}, [
        el('div', { class: 'hr' }),
        el('div', { class: 'sec-t', text: '開始紀錄' }),
        el('div', { class: 'grid', style: { gridTemplateColumns: 'repeat(auto-fit,minmax(128px,1fr))' } },
          [el('div', { class: 'fld' }, [el('label', { text: '日期' }), dateIn])].concat(inputsRow)),
        el('div', { class: 'row-actions', style: { marginTop: '10px' } }, [addBtn]),
        el('div', { class: 'hr' }),
        el('div', { class: 'tbl-scroll' }, [
          el('table', { class: 'tbl' }, [
            el('thead', {}, [el('tr', {}, [el('th', { text: '日期' })]
              .concat(fields.map(function (f) { return el('th', { text: f.name + (f.unit ? ' (' + f.unit + ')' : '') }); }))
              .concat([el('th', { text: '', style: { width: '70px' } })]))]),
            el('tbody', {}, sorted.length ? trs : [el('tr', {}, [el('td', { class: 'empty', colspan: fields.length + 2, text: '還沒有紀錄。' })])])
          ])
        ])
      ]);
    }

    var sec = tableSection();

    return el('div', { class: 'card' }, [
      el('div', { class: 'card-h' }, [
        el('div', {}, [el('h3', { text: title }), el('div', { class: 'hint', text: hint + '（' + rows.length + ' 筆）' })])
      ]),
      el('div', { class: 'card-b' }, sec ? [sec] : [el('div', { class: 'muted small', text: '先在上面設定欄位並鎖定。' })])
    ]);
  }

  /* ---------- 統計 ---------- */
  function statsCard() {
    var insp = readInspect(), mat = readMat(), dat = readData();
    var today = U.today();
    var todayCount = insp.filter(function (r) { return r.date === today; }).length;
    return el('div', { class: 'card' }, [
      el('div', { class: 'card-b' }, [
        el('div', { class: 'stats' }, [
          el('div', { class: 'stat' }, [el('div', { class: 'k', text: '查驗紀錄' }), el('div', { class: 'v' }, [document.createTextNode(String(insp.length)), el('small', { text: '筆' })])]),
          el('div', { class: 'stat' }, [el('div', { class: 'k', text: '今日查驗' }), el('div', { class: 'v' }, [document.createTextNode(String(todayCount)), el('small', { text: '筆' })])]),
          el('div', { class: 'stat' }, [el('div', { class: 'k', text: '材料紀錄' }), el('div', { class: 'v' }, [document.createTextNode(String(mat.length)), el('small', { text: '筆' })])]),
          el('div', { class: 'stat' }, [el('div', { class: 'k', text: '資料紀錄' }), el('div', { class: 'v' }, [document.createTextNode(String(dat.length)), el('small', { text: '筆' })])])
        ])
      ])
    ]);
  }

  function datalistStaff() {
    var staff = S.readList(S.KEYS.staff);
    return el('datalist', { id: 'dlStaff' }, staff.map(function (s) { return el('option', { value: s.name }); }));
  }

  function refreshFormsIfAny() {
    /* 讓表單製作同步更新契約細項 */
    if (global.V2Forms && global.V2Forms.refresh) try { global.V2Forms.refresh(); } catch (e) {}
  }

  function render() {
    if (!root) return;
    root.innerHTML = '';
    root.appendChild(statsCard());
    root.appendChild(contractCard());
    root.appendChild(inspectCard());
    root.appendChild(schemaEditor('mat', '材料紀錄', '可自行設定材料、位置、單位，設定好就可以開始紀錄。', S.KEYS.matSchema, S.KEYS.material, ''));
    root.appendChild(customRecordCard('mat', '材料紀錄', '每日材料用量', S.KEYS.matSchema, S.KEYS.material));
    root.appendChild(schemaEditor('data', '資料紀錄', '可自行設定欄位名稱與單位，鎖定後開始紀錄。', S.KEYS.dataSchema, S.KEYS.data, ''));
    root.appendChild(customRecordCard('data', '資料紀錄', '自訂欄位紀錄', S.KEYS.dataSchema, S.KEYS.data));
    root.appendChild(datalistStaff());

    /* 人員 datalist 自動成長 */
    var names = {};
    readInspect().forEach(function (r) { if (r.staff) names[r.staff] = 1; });
    var cur = S.readList(S.KEYS.staff).map(function (s) { return s.name; });
    var add = Object.keys(names).filter(function (n) { return cur.indexOf(n) < 0; })
      .map(function (n) { return { name: n }; });
    if (add.length) {
      var list = S.readList(S.KEYS.staff).concat(add);
      S.writeList(S.KEYS.staff, list, { force: true });
    }
  }

  global.V2Records = {
    mount: function (node) { root = node; render(); },
    render: render,
    readInspect: readInspect,
    readMat: readMat,
    readData: readData,
    matSchema: matSchema,
    dataSchema: dataSchema
  };
})(window);
