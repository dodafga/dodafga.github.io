/* 查驗助手 v2 · 照片歸檔
 * 三區塊：①本機上傳／拍照 ②暫存區（浮水印＋轉向）③上傳區
 * 圖片本體存 IndexedDB（避免 localStorage 5MB 爆掉），中繼資料存 localStorage。
 */
(function (global) {
  'use strict';
  var S = global.V2Store, U = global.V2UI;
  var el = U.el;

  var DB_NAME = S.IS_TEST ? 'test-v2-photo' : 'v2-photo';
  var STORE = 'blobs';
  var dbP = null;
  function db() {
    if (dbP) return dbP;
    dbP = new Promise(function (res, rej) {
      var r = indexedDB.open(DB_NAME, 1);
      r.onupgradeneeded = function () {
        var d = r.result;
        if (!d.objectStoreNames.contains(STORE)) d.createObjectStore(STORE);
      };
      r.onsuccess = function () { res(r.result); };
      r.onerror = function () { rej(r.error); };
    });
    return dbP;
  }
  function putBlob(id, blob) {
    return db().then(function (d) {
      return new Promise(function (res, rej) {
        var tx = d.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).put(blob, id);
        tx.oncomplete = function () { res(id); };
        tx.onerror = function () { rej(tx.error); };
      });
    });
  }
  function getBlob(id) {
    return db().then(function (d) {
      return new Promise(function (res, rej) {
        var tx = d.transaction(STORE, 'readonly');
        var rq = tx.objectStore(STORE).get(id);
        rq.onsuccess = function () { res(rq.result || null); };
        rq.onerror = function () { rej(rq.error); };
      });
    });
  }
  function delBlob(id) {
    return db().then(function (d) {
      return new Promise(function (res) {
        var tx = d.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).delete(id);
        tx.oncomplete = function () { res(); };
        tx.onerror = function () { res(); };
      });
    });
  }

  /* ---------- 狀態 ---------- */
  var root = null;
  var st = {
    date: U.today(),
    pile: '',
    archive: '',
    wmOn: true,
    wmPos: 'br',
    rotate: 0,
    busy: false
  };
  var pending = [];   // {id, name, size, wm, rotated}
  var objectUrls = {};

  function readPhotos() { return S.readList(S.KEYS.photo); }
  function writePhotos(list) {
    var r = S.writeList(S.KEYS.photo, list, { force: true });
    if (!r.ok) U.toast(r.message || '寫入失敗', 'bad');
    return r;
  }

  function photosOf(date) {
    return readPhotos().filter(function (p) { return p.date === date; });
  }
  function pilesOf(date) {
    var out = [];
    S.readList(S.KEYS.inspect).forEach(function (r) {
      if (r.date !== date) return;
      U.splitCodes(r.no).forEach(function (c) { if (out.indexOf(c) < 0) out.push(c); });
    });
    photosOf(date).forEach(function (p) {
      U.splitCodes(p.pile).forEach(function (c) { if (out.indexOf(c) < 0) out.push(c); });
    });
    return out;
  }
  function inspectedPiles(date) {
    var out = [];
    S.readList(S.KEYS.inspect).forEach(function (r) {
      if (r.date !== date) return;
      U.splitCodes(r.no).forEach(function (c) { if (out.indexOf(c) < 0) out.push(c); });
    });
    return out;
  }
  function missingPiles(date) {
    var done = {};
    photosOf(date).forEach(function (p) { U.splitCodes(p.pile).forEach(function (c) { done[c] = 1; }); });
    return inspectedPiles(date).filter(function (c) { return !done[c]; });
  }

  /* ---------- 影像處理 ---------- */
  function loadImage(file) {
    return new Promise(function (res, rej) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () { res({ img: img, url: url }); };
      img.onerror = function () { rej(new Error('無法讀取影像')); };
      img.src = url;
    });
  }

  function processImage(file) {
    return loadImage(file).then(function (o) {
      var img = o.img;
      var rot = ((st.rotate % 360) + 360) % 360;
      var w = img.naturalWidth, h = img.naturalHeight;
      var swap = (rot === 90 || rot === 270);
      var MAX = 2200;
      var scale = Math.min(1, MAX / Math.max(w, h));
      var dw = Math.round(w * scale), dh = Math.round(h * scale);

      var cv = document.createElement('canvas');
      cv.width = swap ? dh : dw;
      cv.height = swap ? dw : dh;
      var ctx = cv.getContext('2d');
      ctx.translate(cv.width / 2, cv.height / 2);
      ctx.rotate(rot * Math.PI / 180);
      ctx.drawImage(img, -dw / 2, -dh / 2, dw, dh);

      if (st.wmOn) {
        var label = U.roc(st.date) || st.date;
        var fs = Math.max(20, Math.round(Math.min(cv.width, cv.height) * 0.045));
        ctx.save();
        ctx.font = '700 ' + fs + 'px "Noto Sans TC","Microsoft JhengHei",sans-serif';
        var pad = Math.round(fs * 0.55);
        var tw = ctx.measureText(label).width;
        var bx, by;
        if (st.wmPos === 'bl') { bx = pad; by = cv.height - pad - fs * 1.25; }
        else if (st.wmPos === 'tr') { bx = cv.width - pad - tw - fs * 0.5; by = pad; }
        else if (st.wmPos === 'tl') { bx = pad; by = pad; }
        else { bx = cv.width - pad - tw - fs * 0.5; by = cv.height - pad - fs * 1.25; }
        ctx.fillStyle = 'rgba(0,0,0,.34)';
        ctx.fillRect(bx - fs * 0.28, by - fs * 0.16, tw + fs * 0.56, fs * 1.42);
        ctx.fillStyle = 'rgba(255,255,255,.96)';
        ctx.fillText(label, bx, by + fs * 0.98);
        ctx.restore();
      }
      URL.revokeObjectURL(o.url);
      return new Promise(function (res) {
        cv.toBlob(function (b) { res(b); }, 'image/jpeg', 0.88);
      });
    });
  }

  function blobUrl(id) {
    if (objectUrls[id]) return Promise.resolve(objectUrls[id]);
    return getBlob(id).then(function (b) {
      if (!b) return null;
      objectUrls[id] = URL.createObjectURL(b);
      return objectUrls[id];
    });
  }

  /* ---------- 檔案加入 ---------- */
  function addFiles(files) {
    var arr = Array.prototype.slice.call(files || []).filter(function (f) { return /^image\//.test(f.type); });
    if (!arr.length) { U.toast('沒有可用的圖片檔', 'warn'); return; }
    if (!st.date) { U.toast('請先選歸檔日期', 'warn'); return; }
    st.busy = true; draw();
    var chain = Promise.resolve();
    var added = 0;
    arr.forEach(function (f) {
      chain = chain.then(function () {
        return processImage(f).then(function (blob) {
          var id = S.uid('ph');
          return putBlob(id, blob).then(function () {
            pending.push({
              id: id, name: f.name || ('photo-' + (added + 1) + '.jpg'),
              size: blob.size, wm: st.wmOn, rot: st.rotate
            });
            added++;
          });
        });
      });
    });
    chain.then(function () {
      st.busy = false;
      U.toast('已加入 ' + added + ' 張到暫存區', 'ok');
      draw();
    }).catch(function (e) {
      st.busy = false;
      U.toast('處理失敗：' + (e && e.message ? e.message : e), 'bad');
      draw();
    });
  }

  /* ---------- 上傳（歸檔） ---------- */
  function commitPending() {
    if (!pending.length) return U.toast('暫存區沒有照片', 'warn');
    if (!st.pile) return U.toast('請先選或填樁號', 'warn');
    var date = st.date, pile = st.pile, archive = st.archive;
    var list = readPhotos();
    var now = new Date().toISOString();
    pending.forEach(function (p) {
      list.push({
        id: p.id, date: date, pile: pile,
        archive: archive, name: p.name, size: p.size,
        source: 'local', watermark: p.wm ? (U.roc(date) || date) : '',
        rotated: p.rot || 0, uploadedAt: now
      });
    });
    var r = writePhotos(list);
    if (!r.ok) return;
    U.toast('已歸檔 ' + pending.length + ' 張（' + date + '　' + pile + '）', 'ok');
    pending = [];
    draw();
    document.dispatchEvent(new CustomEvent('v2-data-changed'));
  }

  /* ---------- 繪製 ---------- */
  function draw() {
    if (!root) return;
    root.innerHTML = '';
    root.appendChild(topCard());
    root.appendChild(uploadCard());
    root.appendChild(stageCard());
    root.appendChild(archiveCard());
    root.appendChild(listCard());
    hydrateThumbs();
  }

  function topCard() {
    var dIn = el('input', { type: 'date', value: st.date });
    dIn.addEventListener('change', function () {
      st.date = dIn.value;
      draw();
    });

    var piles = pilesOf(st.date);
    var inspected = inspectedPiles(st.date);
    var miss = missingPiles(st.date);

    var sel = el('select', {});
    sel.appendChild(el('option', { value: '', text: piles.length ? '— 選擇樁號 —' : '（當日尚無查驗紀錄）' }));
    piles.forEach(function (c) {
      sel.appendChild(el('option', { value: c, text: c, selected: c === st.pile ? 'selected' : null }));
    });
    sel.appendChild(el('option', { value: '__free__', text: '＋ 自行輸入…' }));
    sel.addEventListener('change', function () {
      if (sel.value === '__free__') {
        var v = prompt('輸入樁號或位置（可用逗號分隔多支）', st.pile || '');
        if (v != null) { st.pile = String(v).trim(); }
      } else {
        st.pile = sel.value;
      }
      draw();
    });

    var archIn = el('input', { type: 'text', placeholder: '例：預壘樁中心位置檢測', value: st.archive });
    archIn.addEventListener('input', function () { st.archive = archIn.value; });

    var missLine = inspected.length
      ? (miss.length
          ? '當日還有 ' + miss.length + ' 支還沒有照片：' + miss.join('、')
          : '當日 ' + inspected.length + ' 支都已有照片 ✓')
      : '當日尚無查驗紀錄，可直接自行輸入樁號。';

    return el('div', { class: 'card' }, [
      el('div', { class: 'card-h' }, [
        el('div', {}, [
          el('h3', {}, [document.createTextNode('照片歸檔'), el('span', { class: 'small muted', style: { fontWeight: '400', marginLeft: '8px' }, text: missLine })]),
          el('div', { class: 'hint', text: '這一組日期／樁號／歸檔資料只屬於本區塊，不會影響主紀錄表。' })
        ])
      ]),
      el('div', { class: 'card-b' }, [
        el('div', { class: 'grid g3' }, [
          el('div', { class: 'fld' }, [el('label', { text: '查驗日期' }), dIn]),
          el('div', { class: 'fld' }, [el('label', { text: '樁號' }), sel]),
          el('div', { class: 'fld' }, [el('label', { text: '歸檔資料' }), archIn])
        ]),
        miss.length ? el('div', { class: 'pile-pills' }, miss.map(function (c) {
          return el('button', {
            class: 'pill miss', text: c, onclick: function () { st.pile = c; draw(); }
          });
        })) : null
      ])
    ]);
  }

  function uploadCard() {
    var fileIn = el('input', { type: 'file', accept: 'image/*', multiple: 'multiple', style: { display: 'none' } });
    fileIn.addEventListener('change', function () { addFiles(fileIn.files); fileIn.value = ''; });

    var camIn = el('input', { type: 'file', accept: 'image/*', capture: 'environment', style: { display: 'none' } });
    camIn.addEventListener('change', function () { addFiles(camIn.files); camIn.value = ''; });

    var drop = el('div', { class: 'drop' }, [
      el('div', { style: { fontSize: '26px', marginBottom: '4px' }, text: '📷' }),
      el('div', { text: st.busy ? '處理中…' : '把照片拖進來，或按下面的按鈕' }),
      el('div', { class: 'small muted', style: { marginTop: '3px' }, text: '支援多選 · 自動壓浮水印與轉向' })
    ]);
    ['dragenter', 'dragover'].forEach(function (ev) {
      drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add('over'); });
    });
    ['dragleave', 'drop'].forEach(function (ev) {
      drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove('over'); });
    });
    drop.addEventListener('drop', function (e) {
      if (e.dataTransfer && e.dataTransfer.files) addFiles(e.dataTransfer.files);
    });

    return el('div', { class: 'card' }, [
      el('div', { class: 'card-h' }, [
        el('div', { class: 'flex' }, [
          el('span', { class: 'step-badge', text: '1' }),
          el('div', {}, [el('h3', { text: '本機上傳照片及拍照' })])
        ])
      ]),
      el('div', { class: 'card-b' }, [
        drop, fileIn, camIn,
        el('div', { class: 'row-actions', style: { marginTop: '11px' } }, [
          el('button', { class: 'btn', text: '選擇照片', onclick: function () { fileIn.click(); } }),
          el('button', { class: 'btn ghost', text: '📸 拍照', onclick: function () { camIn.click(); } })
        ])
      ])
    ]);
  }

  function stageCard() {
    var wmChk = el('input', { type: 'checkbox', style: { width: 'auto', minHeight: 'auto' } });
    wmChk.checked = st.wmOn;
    wmChk.addEventListener('change', function () { st.wmOn = wmChk.checked; });

    var posSel = el('select', { style: { maxWidth: '128px' } });
    [['br', '右下'], ['bl', '左下'], ['tr', '右上'], ['tl', '左上']].forEach(function (o) {
      posSel.appendChild(el('option', { value: o[0], text: o[1], selected: st.wmPos === o[0] ? 'selected' : null }));
    });
    posSel.addEventListener('change', function () { st.wmPos = posSel.value; });

    var rotBtn = el('button', {
      class: 'btn ghost sm', text: '↻ 轉向 90°', onclick: function () {
        st.rotate = (st.rotate + 90) % 360;
        draw();
      }
    });
    var resetBtn = el('button', {
      class: 'btn ghost sm', text: '轉向歸零', onclick: function () { st.rotate = 0; draw(); }
    });

    var grid = el('div', { class: 'ph-grid', id: 'v2StageGrid' });
    if (!pending.length) {
      grid.appendChild(el('div', { class: 'muted small', style: { gridColumn: '1/-1', padding: '12px 0' }, text: '暫存區是空的。先在上一個區塊加入照片。' }));
    } else {
      pending.forEach(function (p, i) {
        var wrap = el('div', { class: 'ph-item', dataset: { id: p.id } }, [
          el('img', { alt: p.name }),
          el('button', {
            class: 'ph-del', text: '✕', title: '從暫存區移除',
            onclick: function () {
              U.confirm({ title: '移除照片', body: '確定從暫存區移除「' + p.name + '」？', okText: '移除', danger: true })
                .then(function (ok) {
                  if (!ok) return;
                  pending.splice(i, 1);
                  delBlob(p.id);
                  U.toast('已移除', 'ok');
                  draw();
                });
            }
          }),
          el('div', { class: 'ph-cap', text: (i + 1) + '. ' + (p.wm ? '浮水印' : '無浮水印') + (p.rot ? ' · ' + p.rot + '°' : '') })
        ]);
        grid.appendChild(wrap);
      });
    }

    var count = el('span', { class: 'tag steel', text: pending.length + ' 張待上傳' });

    var commitBtn = el('button', { class: 'btn', text: '⬆ 上傳到歸檔（' + st.date + (st.pile ? '　' + st.pile : '') + '）' });
    commitBtn.disabled = !pending.length || !st.pile;
    if (commitBtn.disabled) commitBtn.title = !st.pile ? '請先選樁號' : '暫存區沒有照片';
    commitBtn.addEventListener('click', commitPending);

    var clearBtn = el('button', {
      class: 'btn ghost sm', text: '清空暫存', onclick: function () {
        if (!pending.length) return;
        U.confirm({ title: '清空暫存', body: '確定清除暫存區全部 ' + pending.length + ' 張？（不會影響已歸檔的照片）', okText: '清空', danger: true })
          .then(function (ok) {
            if (!ok) return;
            pending.forEach(function (p) { delBlob(p.id); });
            pending = [];
            U.toast('已清空暫存', 'ok');
            draw();
          });
      }
    });

    return el('div', { class: 'card' }, [
      el('div', { class: 'card-h' }, [
        el('div', { class: 'flex' }, [
          el('span', { class: 'step-badge', text: '2' }),
          el('div', {}, [
            el('h3', { text: '暫存區' }),
            el('div', { class: 'hint', text: '日期浮水印：' + (U.roc(st.date) || st.date) })
          ])
        ]),
        el('div', { class: 'hb' }, [count])
      ]),
      el('div', { class: 'card-b' }, [
        el('div', { class: 'row-actions', style: { marginBottom: '11px' } }, [
          el('label', { class: 'flex small', style: { gap: '6px' } }, [wmChk, document.createTextNode('壓上日期浮水印')]),
          posSel, rotBtn, resetBtn, el('div', { class: 'sp' }), clearBtn
        ]),
        grid,
        el('div', { class: 'row-actions', style: { marginTop: '12px' } }, [commitBtn])
      ])
    ]);
  }

  function archiveCard() {
    var list = readPhotos().filter(function (p) { return p.date === st.date; });
    var groups = {};
    list.forEach(function (p) {
      var k = p.pile || '（未填樁號）';
      (groups[k] = groups[k] || []).push(p);
    });
    var keys = Object.keys(groups).sort();

    var body = keys.length
      ? keys.map(function (k) {
          var items = groups[k];
          return el('div', { style: { marginBottom: '12px' } }, [
            el('div', { class: 'sec-t' }, [
              document.createTextNode(k),
              el('span', { class: 'tag mute', text: items.length + ' 張' }),
              el('div', { class: 'sp' }),
              el('button', {
                class: 'btn danger sm', text: '刪除這組',
                onclick: function () {
                  U.confirm({ title: '刪除照片', body: '確定刪除「' + k + '」的 ' + items.length + ' 張照片？', okText: '刪除', danger: true })
                    .then(function (ok) {
                      if (!ok) return;
                      var ids = {};
                      items.forEach(function (p) { ids[p.id] = 1; delBlob(p.id); });
                      writePhotos(readPhotos().filter(function (p) { return !ids[p.id]; }));
                      U.toast('已刪除 ' + items.length + ' 張', 'ok');
                      draw();
                      document.dispatchEvent(new CustomEvent('v2-data-changed'));
                    });
                }
              })
            ]),
            el('div', { class: 'ph-grid' }, items.map(function (p) {
              return el('div', { class: 'ph-item', dataset: { id: p.id } }, [
                el('img', { alt: p.name }),
                el('button', {
                  class: 'ph-del', text: '✕', title: '刪除這張',
                  onclick: function () {
                    U.confirm({ title: '刪除照片', body: '確定刪除這張（' + p.name + '）？', okText: '刪除', danger: true })
                      .then(function (ok) {
                        if (!ok) return;
                        delBlob(p.id);
                        writePhotos(readPhotos().filter(function (x) { return x.id !== p.id; }));
                        U.toast('已刪除 1 張', 'ok');
                        draw();
                        document.dispatchEvent(new CustomEvent('v2-data-changed'));
                      });
                  }
                }),
                el('div', { class: 'ph-cap', text: (p.archive || '') + ' ' + (p.watermark || '') })
              ]);
            }))
          ]);
        })
      : [el('div', { class: 'muted small', text: '這一天還沒有歸檔照片。' })];

    return el('div', { class: 'card' }, [
      el('div', { class: 'card-h' }, [
        el('div', { class: 'flex' }, [
          el('span', { class: 'step-badge', text: '3' }),
          el('div', {}, [el('h3', { text: '上傳區' }), el('div', { class: 'hint', text: U.roc(st.date) + ' 已歸檔 ' + list.length + ' 張' })])
        ])
      ]),
      el('div', { class: 'card-b' }, body)
    ]);
  }

  function listCard() {
    var all = readPhotos().slice().sort(function (a, b) { return String(b.uploadedAt).localeCompare(String(a.uploadedAt)); });
    var byDate = {};
    all.forEach(function (p) { (byDate[p.date] = byDate[p.date] || []).push(p); });
    var dates = Object.keys(byDate).sort().reverse();

    var body = dates.length
      ? dates.map(function (d) {
          var items = byDate[d];
          var piles = {};
          items.forEach(function (p) { U.splitCodes(p.pile).forEach(function (c) { piles[c] = (piles[c] || 0) + 1; }); });
          return el('details', { class: 'det' }, [
            el('summary', {}, [
              document.createTextNode(U.roc(d) + '　' + items.length + ' 張　'),
              el('span', { class: 'muted small', text: Object.keys(piles).join('、') })
            ]),
            el('div', { class: 'db' }, [
              el('div', { class: 'ph-grid' }, items.map(function (p) {
                return el('div', { class: 'ph-item', dataset: { id: p.id } }, [
                  el('img', { alt: p.name }),
                  el('div', { class: 'ph-cap', text: p.pile || '' })
                ]);
              }))
            ])
          ]);
        })
      : [el('div', { class: 'muted small', text: '尚未歸檔任何照片。' })];

    return el('div', { class: 'card' }, [
      el('div', { class: 'card-h' }, [el('div', {}, [el('h3', { text: '歸檔紀錄' }), el('div', { class: 'hint', text: '共 ' + all.length + ' 張 · ' + dates.length + ' 天' })])]),
      el('div', { class: 'card-b' }, body)
    ]);
  }

  function hydrateThumbs() {
    if (!root) return;
    var imgs = root.querySelectorAll('.ph-item img');
    Array.prototype.forEach.call(imgs, function (img) {
      var item = img.closest('.ph-item');
      var id = item && item.dataset.id;
      if (!id || img.dataset.done) return;
      img.dataset.done = '1';
      blobUrl(id).then(function (u) { if (u) img.src = u; });
    });
  }

  /* ---------- 對外 ---------- */
  global.V2Photo = {
    mount: function (node) { root = node; draw(); },
    draw: draw,
    readPhotos: readPhotos,
    photosOf: photosOf,
    missingPiles: missingPiles,
    inspectedPiles: inspectedPiles,
    getBlob: getBlob,
    putBlob: putBlob,
    delBlob: delBlob
  };
})(window);
