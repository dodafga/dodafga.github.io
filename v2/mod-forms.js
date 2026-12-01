/* 查驗助手 v2 · 表單製作
 * 完全沿用原查驗助手的產出引擎，確保格式與原網頁一模一樣：
 *   查驗單／相片表 → window.MakeXlsx.build()（原 make-xlsx.js）
 *   附件活頁簿     → window.AttXlsx（原 att-xlsx.js，資料寫進 sheet1）
 *   樣板           → att-template.xlsx（原 make/att-template.js 內嵌 base64）
 * 只把「資料來源」換成 v2 的查驗紀錄，不再重複輸入。
 */
(function (global) {
  'use strict';
  var S = global.V2Store, U = global.V2UI;
  var el = U.el;

  var root = null;
  var tplCache = null;

  var st = {
    fDate: U.today(),
    fTime: '15:30',
    fApply: '',
    fPos: '',
    fItemNo: '',
    fItemName: '',
    fUnit: '',
    fDetail: '',
    fSupervisor: '',
    autoPos: true,
    pDate: U.today(),
    pTitle: '照片記錄表',
    pPiles: [],
    pDescs: [],
    attOn: false,
    attTitle: '預壘樁工程-布袋港',
    attSupervisor: '',
    attRows: []
  };

  /* ---------- 共用 ---------- */
  function contractText() {
    var c = S.readObj('contract', { text: '' });
    return (c && c.text) ? c.text : '';
  }
  function inspectOn(date) {
    return S.readList(S.KEYS.inspect).filter(function (r) { return r.date === date; });
  }
  function pilesOn(date) {
    var out = [];
    inspectOn(date).forEach(function (r) {
      U.splitCodes(r.no).forEach(function (c) { if (out.indexOf(c) < 0) out.push(c); });
    });
    return out;
  }

  /* 表單編號：F-24-(不重複筆數+1)，沿用原 form-no.js 規則，改讀 v2 查驗紀錄 */
  function formNo() {
    var all = S.readList(S.KEYS.inspect);
    var uniq = {}, n = 0;
    all.forEach(function (r) {
      var k = String(r.date || '') + '|' + U.splitCodes(r.no).sort().join(',');
      if (!uniq[k]) { uniq[k] = 1; n++; }
    });
    return 'F-24-' + (n + 1);
  }

  function deriveItemName() {
    var c = contractText();
    if (!c) return '';
    return c.replace(/^\s*[^\s]+\s+/, '').trim() || c;
  }
  function deriveItemNo() {
    var c = contractText();
    var m = /^\s*([^\s]+)\s+/.exec(c);
    return m ? m[1] : '';
  }

  function gather() {
    var date = st.fDate || U.today();
    var autoPiles = pilesOn(date).join('\n');
    return {
      project: '布袋商港聯外道路新闢工程',
      contractor: '義力營造股份有限公司',
      site: '王振國',
      supervisor: st.fSupervisor,
      no: formNo(),
      itemNo: st.fItemNo || deriveItemNo(),
      itemName: st.fItemName || deriveItemName(),
      unit: st.fUnit,
      detail: st.fDetail,
      date: date,
      time: st.fTime,
      apply: st.fApply || '',
      pos: (!st.fPos) ? autoPiles : st.fPos,
      desc: st.fDetail
    };
  }

  /* ---------- 樣板 ---------- */
  function loadTemplate() {
    if (tplCache) return Promise.resolve(tplCache);
    var p;
    if (global.AttTemplate && global.AttTemplate.buffer) {
      p = global.AttTemplate.buffer();
    } else {
      p = fetch('../assets/att-template.xlsx', { cache: 'force-cache' }).then(function (r) {
        if (!r.ok) throw new Error('樣板下載失敗 HTTP ' + r.status);
        return r.arrayBuffer();
      });
    }
    return p.then(function (b) { tplCache = b; return b; });
  }

  function photoToJpeg(blob) {
    return new Promise(function (res, rej) {
      var url = URL.createObjectURL(blob);
      var img = new Image();
      img.onload = function () {
        var MAX = 1600, w = img.naturalWidth, h = img.naturalHeight;
        if (w > MAX || h > MAX) {
          var s = Math.min(MAX / w, MAX / h);
          w = Math.round(w * s); h = Math.round(h * s);
        }
        var cv = document.createElement('canvas');
        cv.width = w; cv.height = h;
        var ctx = cv.getContext('2d');
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        var out = cv.toDataURL('image/jpeg', 0.88);
        URL.revokeObjectURL(url);
        var bin = atob(out.split(',')[1]), arr = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
        res({ data: arr, w: w, h: h });
      };
      img.onerror = function () { URL.revokeObjectURL(url); rej(new Error('圖片轉檔失敗')); };
      img.src = url;
    });
  }

  function chosenPhotos() {
    var photos = (global.V2Photo ? global.V2Photo.photosOf(st.pDate) : []);
    if (!st.pPiles.length) return photos;
    return photos.filter(function (p) {
      return U.splitCodes(p.pile).some(function (c) { return st.pPiles.indexOf(c) >= 0; });
    });
  }

  function buildAll() {
    if (!global.MakeXlsx || !global.JSZip) return Promise.reject(new Error('缺少 MakeXlsx 或 JSZip'));
    var f = gather();
    var photos = chosenPhotos().slice().sort(function (a, b) {
      return String(a.pile || '').localeCompare(String(b.pile || ''));
    });

    var chain = photos.length
      ? Promise.all(photos.map(function (ph) {
          return (global.V2Photo && global.V2Photo.getBlob ? global.V2Photo.getBlob(ph.id) : Promise.resolve(null))
            .then(function (b) { return b ? photoToJpeg(b) : null; })
            .then(function (o) {
              if (!o) return null;
              return {
                data: o.data, w: o.w, h: o.h,
                place: ph.pile || '', item: ph.archive || f.itemName || '',
                date: ph.date || st.pDate, desc: ''
              };
            });
        })).then(function (list) { return list.filter(Boolean); })
      : Promise.resolve([]);

    return chain.then(function (photoData) {
      return loadTemplate().then(function (tpl) {
        return global.MakeXlsx.build({
          JSZip: global.JSZip,
          templateBuffer: tpl,
          AttXlsx: global.AttXlsx,
          data: {
            form: f,
            photos: photoData,
            pageDescs: st.pDescs,
            project: '布袋商港聯外道路新闢工程',
            title: st.pTitle || '照片記錄表',
            startNo: '',
            attach: {
              title: st.attTitle,
              contractor: '義力營造股份有限公司',
              supervisor: st.attSupervisor,
              itemNo: f.itemNo,
              itemName: f.itemName,
              rows: st.attOn ? st.attRows : []
            }
          },
          outputType: 'blob'
        });
      });
    });
  }

  function downloadAll() {
    var btn = document.getElementById('v2BtnAll');
    if (btn) { btn.disabled = true; btn.dataset.old = btn.textContent; btn.textContent = '產生中…'; }
    buildAll().then(function (blob) {
      var name = formNo() + '查驗單.xlsx';
      U.download(name, blob);
      U.toast('已下載：' + name + '（查驗單＋相片表' + (st.attOn ? '＋附件' : '') + '）', 'ok');
    }).catch(function (e) {
      console.error(e);
      U.toast('產生失敗：' + (e && e.message ? e.message : e), 'bad', 6000);
    }).then(function () {
      if (btn) { btn.disabled = false; btn.textContent = btn.dataset.old || '⬇ 下載整本'; }
    });
  }

  /* ---------- UI ---------- */
  function fld(label, node, hint) {
    return el('div', { class: 'fld' }, [
      el('label', {}, [document.createTextNode(label), hint ? el('span', { class: 'u', text: hint }) : null]),
      node
    ]);
  }

  function formCard() {
    var dIn = el('input', { type: 'date', value: st.fDate });
    dIn.addEventListener('change', function () { st.fDate = dIn.value; st.fPos = ''; draw(); });

    var tIn = el('input', { type: 'text', value: st.fTime });
    tIn.addEventListener('input', function () { st.fTime = tIn.value; });

    var aIn = el('input', { type: 'date', value: st.fApply });
    aIn.addEventListener('change', function () { st.fApply = aIn.value; });

    var posAuto = pilesOn(st.fDate).join('\n');
    var posIn = el('textarea', { value: st.fPos || posAuto, placeholder: '自動帶入當日查驗樁號，可修改' });
    posIn.addEventListener('input', function () { st.fPos = posIn.value; });

    var noIn = el('input', { type: 'text', value: st.fItemNo || deriveItemNo(), placeholder: '例：壹.二.43' });
    noIn.addEventListener('input', function () { st.fItemNo = noIn.value; });

    var nmIn = el('input', { type: 'text', value: st.fItemName || deriveItemName(), placeholder: '例：預壘樁，280kgf/cm²，直徑=60cm' });
    nmIn.addEventListener('input', function () { st.fItemName = nmIn.value; });

    var unIn = el('input', { type: 'text', value: st.fUnit, placeholder: '例：60 支' });
    unIn.addEventListener('input', function () { st.fUnit = unIn.value; });

    var deIn = el('input', { type: 'text', value: st.fDetail, placeholder: '選填' });
    deIn.addEventListener('input', function () { st.fDetail = deIn.value; });

    var supIn = el('input', { type: 'text', value: st.fSupervisor, placeholder: '可留空' });
    supIn.addEventListener('input', function () { st.fSupervisor = supIn.value; });

    var n = inspectOn(st.fDate).length;
    var info = el('div', { class: 'small muted', style: { marginTop: '9px' },
      text: n
        ? '當日查驗紀錄 ' + n + ' 筆，樁號：' + pilesOn(st.fDate).join('、') + '（已自動帶入）　編號 ' + formNo()
        : '當日尚無查驗紀錄（' + (U.roc(st.fDate) || st.fDate) + '）；可先到「主紀錄表」新增，或手動填寫。　編號 ' + formNo()
    });

    var reAuto = el('button', {
      class: 'btn ghost sm', text: '↺ 重新帶入', onclick: function () {
        st.fPos = ''; st.fItemNo = ''; st.fItemName = '';
        draw(); U.toast('已重新帶入查驗紀錄', 'ok');
      }
    });

    return el('div', { class: 'card' }, [
      el('div', { class: 'card-h' }, [
        el('div', {}, [
          el('h3', { text: '查驗單' }),
          el('div', { class: 'hint', text: '產出同原查驗助手：查驗單＋相片表＋附件活頁簿 合併一個 xlsx。' })
        ]),
        el('div', { class: 'hb' }, [reAuto])
      ]),
      el('div', { class: 'card-b' }, [
        el('div', { class: 'grid g3' }, [
          fld('預定查驗日期', dIn), fld('時間', tIn), fld('申請日期', aIn)
        ]),
        el('div', { class: 'grid g2', style: { marginTop: '11px' } }, [
          fld('契約項次', noIn), fld('項目名稱', nmIn)
        ]),
        el('div', { class: 'grid g2', style: { marginTop: '11px' } }, [
          fld('單位／數量', unIn), fld('補充說明', deIn)
        ]),
        el('div', { class: 'grid g2', style: { marginTop: '11px' } }, [
          fld('查驗位置（樁號，每行一支）', posIn), fld('監造單位', supIn)
        ]),
        info
      ])
    ]);
  }

  function photoCard() {
    var dIn = el('input', { type: 'date', value: st.pDate });
    dIn.addEventListener('change', function () { st.pDate = dIn.value; st.pPiles = []; draw(); });

    var piles = pilesOn(st.pDate);
    var photos = (global.V2Photo ? global.V2Photo.photosOf(st.pDate) : []);
    var withPhoto = {};
    photos.forEach(function (p) { U.splitCodes(p.pile).forEach(function (c) { withPhoto[c] = 1; }); });
    var miss = piles.filter(function (c) { return !withPhoto[c]; });

    var pills = piles.length
      ? el('div', { class: 'pile-pills' }, piles.map(function (c) {
          var on = st.pPiles.indexOf(c) >= 0;
          return el('button', {
            class: 'pill' + (on ? ' on' : '') + (withPhoto[c] ? '' : ' miss'),
            text: c + (withPhoto[c] ? '' : ' ⚠'),
            onclick: function () {
              var i = st.pPiles.indexOf(c);
              if (i >= 0) st.pPiles.splice(i, 1); else st.pPiles.push(c);
              draw();
            }
          });
        }))
      : el('div', { class: 'muted small', text: '當日沒有查驗紀錄。' });

    var tIn = el('input', { type: 'text', value: st.pTitle });
    tIn.addEventListener('input', function () { st.pTitle = tIn.value; });

    var chosen = chosenPhotos();

    return el('div', { class: 'card' }, [
      el('div', { class: 'card-h' }, [
        el('div', {}, [
          el('h3', { text: '相片表' }),
          el('div', { class: 'hint', text: '同原相片表：每頁 3 張、依樁號自動分頁。' })
        ])
      ]),
      el('div', { class: 'card-b' }, [
        el('div', { class: 'grid g2' }, [fld('查驗日期', dIn), fld('表頭標題', tIn)]),
        el('div', { class: 'sec-t', style: { marginTop: '12px' }, text: '勾選要放進相片表的樁號' }),
        pills,
        miss.length
          ? el('div', { class: 'small', style: { marginTop: '9px', color: '#8a5d16' }, text: '⚠ 當日還有 ' + miss.length + ' 支還沒有照片：' + miss.join('、') })
          : (piles.length ? el('div', { class: 'small', style: { marginTop: '9px', color: '#3c6a47' }, text: '✓ 當日 ' + piles.length + ' 支都已有照片' }) : null),
        el('div', { class: 'small muted', style: { marginTop: '9px' }, text: '將放入 ' + chosen.length + ' 張照片（' + Math.max(1, Math.ceil(chosen.length / 3)) + ' 頁）' })
      ])
    ]);
  }

  function attCard() {
    var cb = el('input', { type: 'checkbox', style: { width: 'auto', minHeight: 'auto' } });
    cb.checked = st.attOn;
    cb.addEventListener('change', function () {
      st.attOn = cb.checked;
      if (st.attOn && !st.attRows.length) {
        st.attRows = [
          { no: '-', desc: '東岸預壘樁鋼筋籠尺寸', unit: '支', qty: '', check: '' },
          { no: '-', desc: '預壘樁樁位放樣及樁長確認', unit: '支', qty: '', check: '' }
        ];
      }
      draw();
    });

    var tIn = el('input', { type: 'text', value: st.attTitle });
    tIn.addEventListener('input', function () { st.attTitle = tIn.value; });
    var sIn = el('input', { type: 'text', value: st.attSupervisor, placeholder: '可留空' });
    sIn.addEventListener('input', function () { st.attSupervisor = sIn.value; });

    function rowsEditor() {
      var box = el('div', {});
      st.attRows.forEach(function (r, i) {
        function cell(label, key, ph, wide) {
          var inp = el('input', { type: 'text', value: r[key] == null ? '' : r[key], placeholder: ph || '' });
          inp.addEventListener('input', function () { r[key] = inp.value; });
          return el('div', { class: 'fld', style: wide ? { gridColumn: '1/-1' } : null }, [el('label', { text: label }), inp]);
        }
        var del = el('button', {
          class: 'btn danger sm', text: '✕', style: { minWidth: '34px' },
          onclick: function () { st.attRows.splice(i, 1); draw(); }
        });
        box.appendChild(el('div', { style: { border: '1px solid #eceae6', borderRadius: '10px', padding: '10px', marginBottom: '9px', background: '#fcfbf9' } }, [
          el('div', { class: 'flex', style: { marginBottom: '7px' } }, [
            el('span', { class: 'small muted', text: '第 ' + (i + 1) + ' 列' }),
            el('div', { class: 'sp' }), del
          ]),
          el('div', { class: 'grid g3' }, [
            cell('契約項次', 'no', '壹.二.43'),
            cell('單位', 'unit', '支'),
            cell('查驗數量', 'qty', '60'),
            cell('項目及說明', 'desc', '預壘樁，280kgf/cm²，直徑=60cm', true),
            cell('監造覆核', 'check', '（留空）')
          ])
        ]));
      });
      box.appendChild(el('button', {
        class: 'btn ghost sm', text: '＋ 新增列',
        onclick: function () { st.attRows.push({ no: '-', desc: '', unit: '', qty: '', check: '' }); draw(); }
      }));
      return box;
    }

    return el('div', { class: 'card' }, [
      el('div', { class: 'card-h' }, [
        el('div', {}, [
          el('h3', { text: '附件活頁簿' }),
          el('div', { class: 'hint', text: '寫進樣板 sheet1，格式同原附件。' })
        ]),
        el('div', { class: 'hb' }, [
          el('label', { class: 'flex small', style: { gap: '6px' } }, [cb, document.createTextNode('產生附件')])
        ])
      ]),
      st.attOn ? el('div', { class: 'card-b' }, [
        el('div', { class: 'grid g2' }, [fld('附件標題', tIn), fld('監造', sIn)]),
        el('div', { class: 'hr' }),
        rowsEditor()
      ]) : null
    ]);
  }

  function draw() {
    if (!root) return;
    root.innerHTML = '';

    var btn = el('button', { class: 'btn', id: 'v2BtnAll', text: '⬇ 下載整本（查驗單＋相片表＋附件）' });
    btn.addEventListener('click', downloadAll);

    var previewBtn = el('button', { class: 'btn ghost', text: '👁 預覽資料' });
    previewBtn.addEventListener('click', function () {
      var f = gather();
      var chosen = chosenPhotos();
      var m = U.modal({ title: '預覽（' + (U.roc(f.date) || f.date) + '）', buttons: [{ text: '關閉' }] });
      var rows = [
        ['表單編號', f.no], ['工程名稱', f.project], ['契約項次', f.itemNo],
        ['項目名稱', f.itemName], ['單位／數量', f.unit || '–'],
        ['預定查驗日期', (U.roc(f.date) || f.date) + '　' + f.time],
        ['申請日期', f.apply ? U.roc(f.apply) : '（空白）'],
        ['查驗位置', U.splitCodes(f.pos).join('、') || '–'],
        ['承包商', f.contractor], ['工地主任', f.site], ['監造單位', f.supervisor || '–'],
        ['相片表', chosen.length + ' 張（' + Math.max(1, Math.ceil(chosen.length / 3)) + ' 頁）'],
        ['附件', st.attOn ? st.attRows.length + ' 列' : '未啟用']
      ];
      m.body.appendChild(el('div', { class: 'tbl-scroll' }, [
        el('table', { class: 'tbl', style: { minWidth: '0' } }, [
          el('tbody', {}, rows.map(function (r) {
            return el('tr', {}, [el('th', { text: r[0], style: { width: '34%' } }), el('td', { text: r[1] || '–' })]);
          }))
        ])
      ]));
    });

    root.appendChild(el('div', { class: 'card' }, [
      el('div', { class: 'card-b' }, [
        el('div', { class: 'small muted', text: '資料全部從「主紀錄表 → 查驗紀錄」帶入；產出引擎與原查驗助手相同，格式完全一致。' }),
        el('div', { class: 'row-actions', style: { marginTop: '11px' } }, [btn, previewBtn])
      ])
    ]));
    root.appendChild(formCard());
    root.appendChild(photoCard());
    root.appendChild(attCard());
  }

  global.V2Forms = {
    mount: function (node) { root = node; draw(); },
    draw: draw,
    refresh: function () { if (root) draw(); },
    gather: gather,
    formNo: formNo,
    buildAll: buildAll,
    downloadAll: downloadAll,
    chosenPhotos: chosenPhotos
  };
})(window);
