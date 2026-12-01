/* 查驗助手 v2 · 資料表（純顯示與搜尋）
 * 四區塊：預定進度比對／材料資料／樁位資料／讀取照片歸檔
 */
(function (global) {
  'use strict';
  var S = global.V2Store, U = global.V2UI;
  var el = U.el;

  var root = null;
  var q = { pile: '', mat: '', photo: '' };

  function readPM() { return S.readList(S.KEYS.pile); }
  function readMat() { return S.readList(S.KEYS.material); }
  function readPhotos() { return S.readList(S.KEYS.photo); }
  function readProg() { return S.readList(S.KEYS.progress); }

  /* ---------- 預定進度比對 ---------- */
  function progressCard() {
    var progs = readProg();
    var insp = S.readList(S.KEYS.inspect);
    var done = {};
    insp.forEach(function (r) { U.splitCodes(r.no).forEach(function (c) { done[c] = (done[c] || 0) + 1; }); });

    var rows = progs.slice().sort(function (a, b) {
      return String(a.planDate || '').localeCompare(String(b.planDate || ''));
    });

    var tbody;
    if (!rows.length) {
      tbody = [el('tr', {}, [el('td', { class: 'empty', colspan: 6, text: '尚未建立預定進度。可在樁位資料匯入時一併帶入，或手動新增。' })])];
    } else {
      var today = U.today();
      tbody = rows.map(function (r) {
        var actual = done[r.pile] ? '已查驗' : '';
        var late = !actual && r.planDate && r.planDate < today;
        var hit = null;
        for (var i = 0; i < insp.length; i++) {
          if (U.splitCodes(insp[i].no).indexOf(r.pile) >= 0) { hit = insp[i]; break; }
        }
        var actualDate = hit && hit.date ? (U.roc(hit.date) || hit.date) : '–';
        return el('tr', {}, [
          el('td', { text: r.pier || '–' }),
          el('td', { text: r.pile || '–' }),
          el('td', { class: 'nowrap', text: U.roc(r.planDate) || '–' }),
          el('td', { class: 'nowrap' }, [el('span', { class: 'tag ' + (actual ? 'ok' : late ? 'bad' : 'mute'), text: actual || (late ? '逾期未查驗' : '待查驗') })]),
          el('td', { class: 'nowrap', text: actualDate }),
          el('td', { text: r.note || '' })
        ]);
      });
    }

    var total = rows.length;
    var doneN = rows.filter(function (r) { return done[r.pile]; }).length;

    return el('div', { class: 'card' }, [
      el('div', { class: 'card-h' }, [
        el('div', {}, [el('h3', { text: '預定進度比對' }), el('div', { class: 'hint', text: '預定 ' + total + ' 支　已查驗 ' + doneN + ' 支' })])
      ]),
      el('div', { class: 'card-b tight' }, [
        el('div', { class: 'tbl-scroll' }, [
          el('table', { class: 'tbl' }, [
            el('thead', {}, [el('tr', {}, ['墩號', '樁號', '預定日期', '狀態', '實際查驗日', '備註'].map(function (t) { return el('th', { text: t }); }))]),
            el('tbody', {}, tbody)
          ])
        ])
      ])
    ]);
  }

  /* ---------- 材料資料 ---------- */
  function materialCard() {
    var schema = S.readObj(S.KEYS.matSchema, { fields: [] });
    var fields = schema.fields || [];
    var rows = readMat().filter(function (r) {
      if (!q.mat) return true;
      return JSON.stringify(r).indexOf(q.mat) >= 0;
    });
    rows.sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); });

    var searchIn = el('input', { type: 'text', value: q.mat, placeholder: '搜尋日期、數值、關鍵字' });
    searchIn.addEventListener('input', U.debounce(function () {
      q.mat = searchIn.value; render();
    }, 250));

    var exportBtn = el('button', {
      class: 'btn ghost sm', text: '⬇ CSV',
      onclick: function () {
        if (!rows.length) return U.toast('沒有資料可匯出', 'warn');
        var head = ['日期'].concat(fields.map(function (f) { return f.name + (f.unit ? '(' + f.unit + ')' : ''); }));
        var lines = [head.map(U.csvEscape).join(',')];
        rows.forEach(function (r) {
          lines.push([U.csvEscape(r.date)].concat(fields.map(function (f) {
            return U.csvEscape(r.vals && r.vals[f.name] != null ? r.vals[f.name] : '');
          })).join(','));
        });
        U.download('材料資料-' + U.today() + '.csv', '\ufeff' + lines.join('\r\n'), 'text/csv;charset=utf-8');
        U.toast('已匯出 ' + rows.length + ' 筆', 'ok');
      }
    });

    var body;
    if (!fields.length) {
      body = [el('tr', {}, [el('td', { class: 'empty', colspan: 3, text: '尚未設定材料欄位（到「主紀錄表 → 材料紀錄」設定）。' })])];
    } else if (!rows.length) {
      body = [el('tr', {}, [el('td', { class: 'empty', colspan: fields.length + 1, text: q.mat ? '沒有符合「' + q.mat + '」的紀錄' : '還沒有材料紀錄。' })])];
    } else {
      body = rows.map(function (r) {
        return el('tr', {}, [el('td', { class: 'nowrap', text: U.roc(r.date) || r.date })]
          .concat(fields.map(function (f) {
            var v = r.vals && r.vals[f.name] != null ? r.vals[f.name] : '';
            return el('td', { class: 'num', text: v === '' ? '–' : v });
          })));
      });
    }

    return el('div', { class: 'card' }, [
      el('div', { class: 'card-h' }, [
        el('div', {}, [el('h3', { text: '材料資料' }), el('div', { class: 'hint', text: rows.length + ' 筆' })]),
        el('div', { class: 'hb' }, [exportBtn])
      ]),
      el('div', { class: 'card-b' }, [searchIn]),
      el('div', { class: 'card-b tight' }, [
        el('div', { class: 'tbl-scroll' }, [
          el('table', { class: 'tbl' }, [
            el('thead', {}, [el('tr', {}, [el('th', { text: '日期' })].concat(
              fields.map(function (f) { return el('th', { text: f.name + (f.unit ? ' (' + f.unit + ')' : '') }); })
            ))]),
            el('tbody', {}, body)
          ])
        ])
      ])
    ]);
  }

  /* ---------- 樁位資料 ---------- */
  function pileCard() {
    var all = readPM();
    var rows = all.filter(function (r) {
      if (!q.pile) return true;
      return [r.date, r.pile, r.note, JSON.stringify(r.m || {})].join(' ').indexOf(q.pile) >= 0;
    });
    rows.sort(function (a, b) {
      var d = String(b.date).localeCompare(String(a.date));
      return d !== 0 ? d : String(a.pile).localeCompare(String(b.pile));
    });

    var keys = {};
    all.forEach(function (r) {
      Object.keys(r.m || {}).forEach(function (k) { keys[k] = (keys[k] || 0) + 1; });
    });
    var mkeys = Object.keys(keys).filter(function (k) { return keys[k] >= Math.max(1, all.length * 0.3); });

    var searchIn = el('input', { type: 'text', value: q.pile, placeholder: '搜尋樁號、日期、備註、量測值' });
    searchIn.addEventListener('input', U.debounce(function () { q.pile = searchIn.value; render(); }, 250));

    var exportBtn = el('button', {
      class: 'btn ghost sm', text: '⬇ CSV',
      onclick: function () {
        if (!rows.length) return U.toast('沒有資料可匯出', 'warn');
        var head = ['日期', '樁號'].concat(mkeys).concat(['備註']);
        var lines = [head.map(U.csvEscape).join(',')];
        rows.forEach(function (r) {
          lines.push([U.csvEscape(r.date), U.csvEscape(r.pile)]
            .concat(mkeys.map(function (k) { return U.csvEscape(r.m && r.m[k] != null ? r.m[k] : ''); }))
            .concat([U.csvEscape(r.note || '')]).join(','));
        });
        U.download('樁位資料-' + U.today() + '.csv', '\ufeff' + lines.join('\r\n'), 'text/csv;charset=utf-8');
        U.toast('已匯出 ' + rows.length + ' 筆', 'ok');
      }
    });

    var body = !rows.length
      ? [el('tr', {}, [el('td', { class: 'empty', colspan: 4 + mkeys.length, text: all.length ? '沒有符合條件的紀錄' : '系統中沒有樁位資料。' })])]
      : rows.map(function (r) {
          return el('tr', {}, [
            el('td', { class: 'nowrap', text: U.roc(r.date) || r.date }),
            el('td', { text: r.pile || '–' })
          ].concat(mkeys.map(function (k) {
            var v = r.m && r.m[k] != null ? r.m[k] : '';
            return el('td', { class: 'num', text: v === '' ? '–' : v });
          })).concat([el('td', { text: r.note || '' })]));
        });

    return el('div', { class: 'card' }, [
      el('div', { class: 'card-h' }, [
        el('div', {}, [el('h3', { text: '樁位資料' }), el('div', { class: 'hint', text: '共 ' + all.length + ' 筆' + (q.pile ? '　符合 ' + rows.length + ' 筆' : '') })]),
        el('div', { class: 'hb' }, [exportBtn])
      ]),
      el('div', { class: 'card-b' }, [searchIn]),
      el('div', { class: 'card-b tight' }, [
        el('div', { class: 'tbl-scroll' }, [
          el('table', { class: 'tbl' }, [
            el('thead', {}, [el('tr', {}, ['日期', '樁號'].map(function (t) { return el('th', { text: t }); })
              .concat(mkeys.map(function (k) { return el('th', { text: k }); }))
              .concat([el('th', { text: '備註' })]))]),
            el('tbody', {}, body)
          ])
        ])
      ])
    ]);
  }

  /* ---------- 讀取照片歸檔 ---------- */
  function photoCard() {
    var all = readPhotos();
    var rows = all.filter(function (p) {
      if (!q.photo) return true;
      return [p.date, p.pile, p.archive, p.name].join(' ').indexOf(q.photo) >= 0;
    });
    rows.sort(function (a, b) { return String(b.uploadedAt).localeCompare(String(a.uploadedAt)); });

    var searchIn = el('input', { type: 'text', value: q.photo, placeholder: '搜尋日期、樁號、歸檔資料、檔名' });
    searchIn.addEventListener('input', U.debounce(function () { q.photo = searchIn.value; render(); }, 250));

    var exportBtn = el('button', {
      class: 'btn ghost sm', text: '⬇ CSV',
      onclick: function () {
        if (!rows.length) return U.toast('沒有資料可匯出', 'warn');
        var head = ['日期', '樁號', '歸檔資料', '檔名', '浮水印', '大小', '歸檔時間'];
        var lines = [head.map(U.csvEscape).join(',')];
        rows.forEach(function (p) {
          lines.push([U.csvEscape(p.date), U.csvEscape(p.pile), U.csvEscape(p.archive),
            U.csvEscape(p.name), U.csvEscape(p.watermark || ''), U.csvEscape(p.size || ''),
            U.csvEscape(p.uploadedAt || '')].join(','));
        });
        U.download('照片歸檔-' + U.today() + '.csv', '\ufeff' + lines.join('\r\n'), 'text/csv;charset=utf-8');
        U.toast('已匯出 ' + rows.length + ' 筆', 'ok');
      }
    });

    var body = !rows.length
      ? [el('tr', {}, [el('td', { class: 'empty', colspan: 6, text: all.length ? '沒有符合條件的紀錄' : '還沒有照片歸檔紀錄。' })])]
      : rows.map(function (p) {
          return el('tr', {}, [
            el('td', { class: 'nowrap', text: U.roc(p.date) || p.date }),
            el('td', { text: p.pile || '–' }),
            el('td', { text: p.archive || '–' }),
            el('td', { class: 'small', text: p.name || '–' }),
            el('td', { class: 'nowrap small', text: p.watermark || '–' }),
            el('td', { class: 'num small', text: U.fmtSize(p.size) || '–' })
          ]);
        });

    return el('div', { class: 'card' }, [
      el('div', { class: 'card-h' }, [
        el('div', {}, [el('h3', { text: '讀取照片歸檔' }), el('div', { class: 'hint', text: '共 ' + all.length + ' 張' + (q.photo ? '　符合 ' + rows.length + ' 張' : '') })]),
        el('div', { class: 'hb' }, [exportBtn])
      ]),
      el('div', { class: 'card-b' }, [searchIn]),
      el('div', { class: 'card-b tight' }, [
        el('div', { class: 'tbl-scroll' }, [
          el('table', { class: 'tbl' }, [
            el('thead', {}, [el('tr', {}, ['日期', '樁號', '歸檔資料', '檔名', '浮水印', '大小'].map(function (t) { return el('th', { text: t }); }))]),
            el('tbody', {}, body)
          ])
        ])
      ])
    ]);
  }

  function render() {
    if (!root) return;
    var scrollY = window.scrollY;
    root.innerHTML = '';
    root.appendChild(progressCard());
    root.appendChild(materialCard());
    root.appendChild(pileCard());
    root.appendChild(photoCard());
    window.scrollTo(0, scrollY);
  }

  global.V2Data = {
    mount: function (node) { root = node; render(); },
    render: render
  };
})(window);
