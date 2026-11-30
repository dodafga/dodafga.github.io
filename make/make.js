/*!
 * make.js — 「表單製作」頁面主邏輯
 *
 * 三個區塊：
 *   1 查驗單  → 產生 .docx（FormBuilder + assets/template-form.docx）
 *   2 相片表  → 產生 .docx（PhotoBuilder + assets/template-photo.docx）
 *   3 附件    → 產生 .xlsx（AttXlsx + att-template.js 內嵌範本），與查驗單一起勾選
 *
 * 附件第一列自動帶入查驗單的契約項次與契約名稱，因此兩者永遠一致。
 */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };

  var FIXED_PROJECT = (window.FormBuilder && window.FormBuilder.FIXED_PROJECT) || '布袋商港聯外道路新闢工程';
  var FIXED_CONTRACTOR = (window.FormBuilder && window.FormBuilder.FIXED_CONTRACTOR) || '義力營造股份有限公司';
  var FIXED_SITE = (window.FormBuilder && window.FormBuilder.FIXED_SITE) || '王振國';

  var DRAFT_KEY = 'inspection-make-draft-v1';

  /* ---------------- 小工具 ---------------- */

  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function todayISO() {
    var d = new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  function toast(msg, isErr) {
    var t = $('toast');
    t.textContent = msg;
    t.className = 'toast show' + (isErr ? ' err' : '');
    clearTimeout(t._tm);
    t._tm = setTimeout(function () { t.className = 'toast'; }, 3000);
  }
  function lines(v) {
    return String(v || '').split(/\r?\n/)
      .map(function (s) { return s.replace(/\s+$/, ''); })
      .filter(function (s) { return s.trim().length; });
  }
  function download(blob, name) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  }

  /* ---------------- 範本載入 ---------------- */

  function loadBuf(url, cache) {
    if (cache.v) return Promise.resolve(cache.v);
    return fetch(url, { cache: 'force-cache' }).then(function (r) {
      if (!r.ok) throw new Error('範本下載失敗 HTTP ' + r.status + '（' + url + '）');
      return r.arrayBuffer();
    }).then(function (b) { cache.v = b; return b; });
  }
  var cForm = {}, cPhoto = {}, cAtt = {};
  /* 範本檔已從 form/ photo/ 搬到 assets/；若 assets/ 尚未就緒，回退到原路徑 */
  function loadTplWithFallback(primary, fallback, cache) {
    return loadBuf(primary, cache).catch(function (e) {
      if (!fallback) throw e;
      return loadBuf(fallback, cache);
    });
  }
  function loadFormTpl() {
    return loadTplWithFallback('../assets/template-form.docx', '../form/template.docx', cForm);
  }
  function loadPhotoTpl() {
    return loadTplWithFallback('../assets/template-photo.docx', '../photo/template.docx', cPhoto);
  }
  function loadAttTpl() {
    if (cAtt.v) return Promise.resolve(cAtt.v);
    if (!window.AttTemplate) return Promise.reject(new Error('缺少 att-template.js'));
    return window.AttTemplate.buffer().then(function (b) { cAtt.v = b; return b; });
  }

  /* ---------------- 狀態 ---------------- */

  var state = {
    attach: { enabled: false, title: '', rows: [], supervisor: '' },
    photos: [],
    page: 0,
    pageDescs: []
  };

  /* ---------------- 查驗單 ---------------- */

  function formData() {
    return {
      project: $('fProject').value || FIXED_PROJECT,
      contractor: $('fContractor').value || FIXED_CONTRACTOR,
      site: $('fSite').value || FIXED_SITE,
      supervisor: $('fSupervisor').value || '',
      no: $('fNo').value || refreshFormNo(),
      itemNo: $('fItemNo').value,
      itemName: $('fItemName').value,
      unit: $('fUnit').value,
      detail: $('fDetail').value,
      date: $('fDate').value,
      time: $('fTime').value,
      apply: $('fApply').value,
      autoNum: $('fAutoNum').checked,
      pos: lines($('fPos').value).join('\n'),
      desc: lines($('fDesc').value).join('\n'),
      attach: null
    };
  }

  /* 編號：F-24-( )，括號內 = 查驗紀錄表總筆數 + 1（不分日期） */
  function refreshFormNo() {
    var d = $('fDate').value;
    var FN = window.FormNo;
    var cnt = 0, no = 'F-24-1';
    if (FN) {
      try {
        cnt = FN.countTotal ? FN.countTotal() : FN.countRowsOn(d);
        no = FN.makeNo(d);
      } catch (e) { console.error(e); }
    }
    if ($('fNo')) $('fNo').value = no;
    if ($('fNoCnt')) $('fNoCnt').textContent = cnt;
    if ($('fNoVal')) $('fNoVal').textContent = no;
    if ($('fNoFile')) $('fNoFile').textContent = no + '查驗單';
    return no;
  }

  function formFileName() {
    return refreshFormNo() + '查驗單';
  }

  function downloadForm() {
    var btn = $('btnForm');
    btn.disabled = true;
    var old = btn.textContent;
    btn.textContent = '產生中…';

    var fname = formFileName();
    loadFormTpl().then(function (tpl) {
      return window.FormBuilder.build({
        JSZip: window.JSZip,
        templateBuffer: tpl,
        data: formData(),
        outputType: 'blob'
      });
    }).then(function (blob) {
      download(blob, fname);
      /* 勾選「加入附件」→ 與查驗單一併產生活頁簿 */
      if (state.attach.enabled) {
        return loadAttTpl().then(function (tpl) {
          return window.AttXlsx.build({
            JSZip: window.JSZip,
            templateBuffer: tpl,
            data: attData(),
            outputType: 'blob'
          });
        }).then(function (ab) {
          download(ab, '活頁簿.xlsx');
          toast('已下載：' + fname + ' ＋ 活頁簿.xlsx');
        });
      }
      toast('已下載：' + fname);
    }).catch(function (err) {
      console.error(err);
      toast('產生失敗：' + (err && err.message ? err.message : '請重試'), true);
    }).then(function () {
      btn.disabled = false;
      btn.textContent = old;
    });
  }

  /* ---------------- 相片表 ---------------- */

  function photoData() {
    return {
      project: $('pProject').value || FIXED_PROJECT,
      title: $('pTitle').value || '照片記錄表',
      startNo: $('pStartNo').value,
      photos: state.photos,
      pageDescs: state.pageDescs
    };
  }

  function photoFileName() {
    /* 優先採用照片本身的日期（歸檔帶入的日期），其次批次套用日期，最後才用今天 */
    var iso = '';
    if (state.photos.length) {
      for (var i = 0; i < state.photos.length; i++) {
        if (state.photos[i] && state.photos[i].date) { iso = state.photos[i].date; break; }
      }
    }
    if (!iso) iso = $('gDate').value;
    if (!iso) iso = todayISO();
    return '查驗相片表_' + String(iso).replace(/[^0-9]/g, '').slice(0, 8) + '.docx';
  }

  function dataUrlToJpeg(dataUrl) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      img.onload = function () {
        var c = document.createElement('canvas');
        c.width = img.naturalWidth;
        c.height = img.naturalHeight;
        var x = c.getContext('2d');
        x.fillStyle = '#fff';
        x.fillRect(0, 0, c.width, c.height);
        x.drawImage(img, 0, 0);
        resolve(c.toDataURL('image/jpeg', 0.9));
      };
      img.onerror = function () { reject(new Error('圖片解碼失敗')); };
      img.src = dataUrl;
    });
  }

  /* ---------------- 從歸檔資料挑選照片 ---------------- */

  var ARCH_HIST_KEY = 'inspection-drive-photo-history';
  var arch = { list: [], picked: {}, loading: false };

  /* 讀本機歸檔紀錄（drive 頁上傳成功後寫入的 localStorage） */
  function readArchive() {
    var raw = null;
    try { raw = localStorage.getItem(ARCH_HIST_KEY); } catch (e) { raw = null; }
    if (!raw) return [];
    var arr;
    try { arr = JSON.parse(raw); } catch (e) { return []; }
    if (!Array.isArray(arr)) return [];
    return arr.filter(function (h) { return h && h.id; });
  }

  /* 依目前選的日期／樁號篩選；日期留空＝全部 */
  function filterArchive() {
    var d = $('archDate').value || '';
    var st = $('archStation').value || '';
    return readArchive().filter(function (h) {
      if (d && String(h.date || '') !== d) return false;
      if (st && String(h.item || '') !== st) return false;
      return true;
    }).sort(function (a, b) {
      var da = String(a.date || ''), db = String(b.date || '');
      if (da !== db) return da < db ? 1 : -1;
      return String(a.name || '').localeCompare(String(b.name || ''));
    });
  }

  /* 依現有歸檔紀錄重建樁號下拉選項 */
  function buildArchStations() {
    var sel = $('archStation');
    if (!sel) return;
    var all = readArchive();
    var seen = {}, order = [];
    all.forEach(function (h) {
      var s = String(h.item || '').trim();
      if (!s || seen[s]) return;
      seen[s] = 1; order.push(s);
    });
    order.sort();
    var d = $('archDate').value || '';
    if (d) {
      var inDay = {};
      all.forEach(function (h) {
        if (String(h.date || '') === d) {
          var s = String(h.item || '').trim();
          if (s) inDay[s] = 1;
        }
      });
      var kept = order.filter(function (s) { return inDay[s]; });
      if (kept.length) order = kept;
    }
    var prev = sel.value || '';
    var html = '<option value="">全部樁號</option>';
    order.forEach(function (s) {
      html += '<option value="' + escAttr(s) + '">' + escHtml(s) + '</option>';
    });
    sel.innerHTML = html;
    sel.value = order.indexOf(prev) >= 0 ? prev : '';
  }

  function escHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }
  function escAttr(s) { return escHtml(s).replace(/'/g, '&#39;'); }

  function archPickedCount() {
    var n = 0;
    for (var k in arch.picked) if (arch.picked[k]) n++;
    return n;
  }

  function renderArchList() {
    var box = $('archList');
    var stat = $('archStat');
    var btn = $('btnArchAdd');
    if (!box || !stat) return;

    var list = arch.list;
    if (!list.length) {
      box.style.display = 'none';
      box.innerHTML = '';
      if (btn) { btn.disabled = true; btn.textContent = '＋ 加入相片表（0）'; }
      return;
    }

    box.style.display = '';
    var html = '';
    list.forEach(function (h) {
      var on = !!arch.picked[h.id];
      var sub = [h.date || '', h.item || '', h.note || ''].filter(Boolean).join('　');
      html += '<label class="arcrow' + (on ? ' sel' : '') + '">' +
        '<input type="checkbox" data-arch="' + escAttr(h.id) + '"' + (on ? ' checked' : '') + '>' +
        '<span class="ath" data-th="' + escAttr(h.id) + '">' +
        (h._thumb ? '<img src="' + escAttr(h._thumb) + '" alt="">' : '…') +
        '</span>' +
        '<span class="ameta">' +
        '<span class="anm">' + escHtml(h.name || '') + '</span>' +
        '<span class="asub">' + escHtml(sub) + '</span>' +
        '</span>' +
        (h.date ? '<span class="aday">' + escHtml(String(h.date).replace(/-/g, '/')) + '</span>' : '') +
        '</label>';
    });
    box.innerHTML = html;

    var n = archPickedCount();
    if (btn) { btn.disabled = n === 0; btn.textContent = '＋ 加入相片表（' + n + '）'; }
    stat.textContent = '找到 ' + list.length + ' 張，已勾選 ' + n + ' 張。勾選後按「加入相片表」。';
  }

  /* 讀取縮圖（Drive 有連線就用 makeThumb，否則略過） */
  function loadArchThumbs() {
    var G = window.GDrive;
    if (!G || !G.hasToken || !G.hasToken() || !G.makeThumb) return;
    arch.list.forEach(function (h) {
      if (h._thumb || h._thumbTry) return;
      h._thumbTry = 1;
      G.makeThumb(h.id, 96).then(function (dataUrl) {
        if (!dataUrl) return;
        h._thumb = dataUrl;
        var cell = document.querySelector('[data-th="' + String(h.id).replace(/"/g, '\\"') + '"]');
        if (cell) cell.innerHTML = '<img src="' + dataUrl + '" alt="">';
      }).catch(function () { /* 縮圖失敗不影響挑選 */ });
    });
  }

  function archLoad() {
    if (arch.loading) return;
    var d = $('archDate').value || '';
    arch.loading = true;
    var btn = $('btnArchLoad');
    var old = btn.textContent;
    btn.disabled = true;
    btn.textContent = '讀取中…';

    var local = filterArchive();

    /* 本機沒有符合的紀錄時，若 Drive 已連線就從 Drive 抓當天的檔案 */
    var G = window.GDrive;
    var canDrive = !!(G && G.hasToken && G.hasToken() && G.listDayPhotos && d);

    function finish(list, fromDrive) {
      arch.list = list;
      arch.picked = {};
      arch.loading = false;
      btn.disabled = false;
      btn.textContent = old;
      buildArchStations();
      renderArchList();
      if (!list.length) {
        $('archStat').textContent = fromDrive
          ? 'Drive 上「' + d + '」沒有照片檔。'
          : '本機沒有符合的歸檔紀錄。先到「照片歸檔」上傳照片，或連線 Google Drive 後再讀取。';
      } else if (fromDrive) {
        $('archStat').textContent = '已從 Google Drive 讀取 ' + list.length + ' 張（' + d + '）。勾選後按「加入相片表」。';
      }
      loadArchThumbs();
    }

    if (local.length || !canDrive) {
      finish(local, false);
      return;
    }

    G.listDayPhotos(d).then(function (res) {
      var recs = (res && res.records) || [];
      var mapped = recs.map(function (r) {
        return {
          id: r.id, name: r.name, link: r.link, date: r.date || d,
          item: r.item || '', note: r.note || '', size: r.size || 0, source: 'drive'
        };
      });
      finish(mapped, true);
    }).catch(function (err) {
      finish([], false);
      $('archStat').textContent = '讀取 Drive 失敗：' + (err && err.message ? err.message : err) +
        '　可先到「照片歸檔」上傳，或按「連線 Google Drive」。';
    });
  }

  /* 把勾選的歸檔照片載入相片表 */
  function archAddPicked() {
    var ids = Object.keys(arch.picked).filter(function (k) { return arch.picked[k]; });
    if (!ids.length) { toast('請先勾選要加入的照片', true); return; }

    var G = window.GDrive;
    if (!G || !G.hasToken || !G.hasToken() || !G.fetchFile) {
      toast('需要連線 Google Drive 才能取回歸檔照片', true);
      return;
    }

    var btn = $('btnArchAdd');
    var old = btn.textContent;
    btn.disabled = true;

    var gPlace = $('gPlace').value.trim();
    var gItem = $('gItem').value.trim();
    var gDate = $('gDate').value || '';
    var total = ids.length, done = 0, fail = 0;

    function tick() {
      btn.textContent = '取回中… ' + done + ' / ' + total;
    }
    tick();

    var chain = Promise.resolve();
    ids.forEach(function (id) {
      chain = chain.then(function () {
        var rec = null;
        for (var i = 0; i < arch.list.length; i++) {
          if (arch.list[i].id === id) { rec = arch.list[i]; break; }
        }
        if (!rec) { fail++; done++; tick(); return; }
        return G.fetchFile(id).then(function (blob) {
          if (!blob) throw new Error('檔案為空');
          return blobToDataUrl(blob).then(function (dataUrl) {
            return new Promise(function (res, rej) {
              var img = new Image();
              img.onload = function () {
                state.photos.push({
                  name: rec.name || ('歸檔_' + id + '.png'),
                  dataUrl: dataUrl,
                  place: gPlace,
                  item: rec.item || gItem,
                  date: rec.date || gDate || todayISO(),
                  desc: rec.note || '',
                  rot: 0, rotUrl: null,
                  srcId: rec.id, srcLink: rec.link || ''
                });
                done++; tick(); res();
              };
              img.onerror = function () { rej(new Error('圖片解碼失敗')); };
              img.src = dataUrl;
            });
          });
        }).catch(function () { fail++; done++; tick(); });
      });
    });

    chain.then(function () {
      renderPhotos();
      btn.disabled = false;
      btn.textContent = old;
      if (fail) {
        toast('已加入 ' + (total - fail) + ' 張，' + fail + ' 張取回失敗', true);
      } else {
        toast('已從歸檔加入 ' + total + ' 張照片');
      }
      arch.picked = {};
      renderArchList();
    });
  }

  function blobToDataUrl(blob) {
    return new Promise(function (resolve, reject) {
      var fr = new FileReader();
      fr.onload = function () { resolve(fr.result); };
      fr.onerror = function () { reject(new Error('讀取失敗')); };
      fr.readAsDataURL(blob);
    });
  }

  /* ---------------- 相片清單 ---------------- */

  function renderPhotos() {
    var box = $('plist');
    if (!box) return;
    if (!state.photos.length) {
      box.innerHTML = '<div class="empty">尚未加入照片。可用上方「選擇檔案」或「從歸檔資料挑選」。</div>';
      if ($('photoCnt')) $('photoCnt').textContent = '0';
      return;
    }
    var html = '';
    state.photos.forEach(function (p, i) {
      html += '<div class="pitem" data-i="' + i + '">' +
        '<div class="pthumb"><img src="' + (p.rotUrl || p.dataUrl) + '" alt=""></div>' +
        '<div class="fields">' +
        '<input type="text" data-f="place" value="' + escAttr(p.place || '') + '" placeholder="拍攝地點">' +
        '<input type="text" data-f="item" value="' + escAttr(p.item || '') + '" placeholder="樁號／項目">' +
        '<input type="text" data-f="desc" value="' + escAttr(p.desc || '') + '" placeholder="說明">' +
        '</div>' +
        '<div class="pacts">' +
        '<button type="button" data-act="rot" title="旋轉">⟳</button>' +
        '<button type="button" data-act="del" title="移除">✕</button>' +
        '</div>' +
        '</div>';
    });
    box.innerHTML = html;
    if ($('photoCnt')) $('photoCnt').textContent = String(state.photos.length);
  }

  /* ---------------- 附件 ---------------- */

  function attData() {
    return {
      title: $('fAttTitle').value || '預壘樁工程-布袋港',
      itemNo: $('fItemNo').value,
      itemName: $('fItemName').value,
      rows: state.attach.rows,
      supervisor: $('fAttSupervisor').value || ''
    };
  }

  /* ---------------- 草稿 ---------------- */

  function saveDraft() {
    try {
      var d = {
        f: {}, a: state.attach, p: { project: $('pProject').value, title: $('pTitle').value, startNo: $('pStartNo').value }
      };
      ['fProject','fContractor','fSite','fSupervisor','fItemNo','fItemName','fUnit','fDetail','fDate','fTime','fApply','fPos','fDesc','fAttTitle','fAttSupervisor'].forEach(function (k) {
        if ($(k)) d.f[k] = $(k).value;
      });
      localStorage.setItem(DRAFT_KEY, JSON.stringify(d));
    } catch (e) { /* 忽略 */ }
  }

  function loadDraft() {
    try {
      var raw = localStorage.getItem(DRAFT_KEY);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch (e) { return null; }
  }

  /* ---------------- 初始化 ---------------- */

  function bind() {
    /* 從歸檔資料挑選 */
    $('btnArchLoad').addEventListener('click', archLoad);
    $('btnArchAdd').addEventListener('click', archAddPicked);
    $('archDate').addEventListener('change', function () {
      buildArchStations();
      if (arch.list.length) { arch.list = filterArchive(); arch.picked = {}; renderArchList(); }
    });
    $('archStation').addEventListener('change', function () {
      if (arch.list.length) { arch.list = filterArchive(); arch.picked = {}; renderArchList(); }
    });
    $('archList').addEventListener('change', function (e) {
      var cb = e.target;
      if (!cb || !cb.hasAttribute || !cb.hasAttribute('data-arch')) return;
      var id = cb.getAttribute('data-arch');
      if (cb.checked) arch.picked[id] = true; else delete arch.picked[id];
      var row = cb.closest ? cb.closest('.arcrow') : null;
      if (row) row.classList.toggle('sel', cb.checked);
      var n = archPickedCount();
      var b = $('btnArchAdd');
      b.disabled = n === 0;
      b.textContent = '＋ 加入相片表（' + n + '）';
      $('archStat').textContent = '找到 ' + arch.list.length + ' 張，已勾選 ' + n + ' 張。勾選後按「加入相片表」。';
    });

    $('btnForm').addEventListener('click', downloadForm);
    $('fDate').addEventListener('change', function () { refreshFormNo(); saveDraft(); });
    $('fDate').addEventListener('input', function () { refreshFormNo(); });

    $('fAttach').addEventListener('change', function () {
      state.attach.enabled = this.checked;
      if ($('attBox')) $('attBox').style.display = this.checked ? '' : 'none';
      if ($('attState')) $('attState').textContent = this.checked ? '已啟用' : '未啟用';
      if ($('btnAtt')) $('btnAtt').disabled = !this.checked;
    });

    if ($('btnAtt')) {
      $('btnAtt').addEventListener('click', function () {
        var btn = this;
        btn.disabled = true;
        var old = btn.textContent;
        btn.textContent = '產生中…';
        loadAttTpl().then(function (tpl) {
          return window.AttXlsx.build({
            JSZip: window.JSZip, templateBuffer: tpl, data: attData(), outputType: 'blob'
          });
        }).then(function (blob) {
          download(blob, '活頁簿.xlsx');
          toast('已下載：活頁簿.xlsx');
        }).catch(function (err) {
          console.error(err);
          toast('產生失敗：' + (err && err.message ? err.message : '請重試'), true);
        }).then(function () {
          btn.disabled = false;
          btn.textContent = old;
        });
      });
    }

    if ($('btnPhoto')) {
      $('btnPhoto').addEventListener('click', function () {
        if (!state.photos.length) { toast('尚未加入照片', true); return; }
        var btn = this;
        btn.disabled = true;
        var old = btn.textContent;
        btn.textContent = '產生中…';
        var fname = photoFileName();
        loadPhotoTpl().then(function (tpl) {
          return window.PhotoBuilder.build({
            JSZip: window.JSZip, templateBuffer: tpl, data: photoData(), outputType: 'blob'
          });
        }).then(function (blob) {
          download(blob, fname);
          toast('已下載：' + fname);
        }).catch(function (err) {
          console.error(err);
          toast('產生失敗：' + (err && err.message ? err.message : '請重試'), true);
        }).then(function () {
          btn.disabled = false;
          btn.textContent = old;
        });
      });
    }

    if ($('fileInput')) {
      $('fileInput').addEventListener('change', function () {
        var files = Array.prototype.slice.call(this.files || []);
        if (!files.length) return;
        var gPlace = $('gPlace').value.trim();
        var gItem = $('gItem').value.trim();
        var gDate = $('gDate').value || todayISO();
        var chain = Promise.resolve();
        files.forEach(function (f) {
          chain = chain.then(function () {
            return blobToDataUrl(f).then(function (dataUrl) {
              return new Promise(function (res) {
                var img = new Image();
                img.onload = function () {
                  state.photos.push({
                    name: f.name, dataUrl: dataUrl,
                    place: gPlace, item: gItem, date: gDate, desc: '',
                    rot: 0, rotUrl: null
                  });
                  res();
                };
                img.onerror = function () { res(); };
                img.src = dataUrl;
              });
            });
          });
        });
        chain.then(function () {
          renderPhotos();
          toast('已加入 ' + files.length + ' 張照片');
          this.value = '';
        }.bind(this));
      });
    }

    if ($('plist')) {
      $('plist').addEventListener('input', function (e) {
        var inp = e.target;
        if (!inp || !inp.getAttribute) return;
        var f = inp.getAttribute('data-f');
        if (!f) return;
        var item = inp.closest('.pitem');
        if (!item) return;
        var i = parseInt(item.getAttribute('data-i'), 10);
        if (state.photos[i]) state.photos[i][f] = inp.value;
      });
      $('plist').addEventListener('click', function (e) {
        var b = e.target.closest ? e.target.closest('button[data-act]') : null;
        if (!b) return;
        var item = b.closest('.pitem');
        if (!item) return;
        var i = parseInt(item.getAttribute('data-i'), 10);
        var p = state.photos[i];
        if (!p) return;
        var act = b.getAttribute('data-act');
        if (act === 'del') {
          state.photos.splice(i, 1);
          renderPhotos();
        } else if (act === 'rot') {
          p.rot = ((p.rot || 0) + 90) % 360;
          rotatePhoto(p).then(function () { renderPhotos(); });
        }
      });
    }

    if ($('btnApplyAll')) {
      $('btnApplyAll').addEventListener('click', function () {
        if (!state.photos.length) { toast('尚未上傳照片', true); return; }
        var gPlace = $('gPlace').value.trim();
        var gItem = $('gItem').value.trim();
        var gDate = $('gDate').value || '';
        state.photos.forEach(function (p) {
          if (gPlace) p.place = gPlace;
          if (gItem) p.item = gItem;
          if (gDate) p.date = gDate;
        });
        renderPhotos();
        toast('已套用到 ' + state.photos.length + ' 張照片');
      });
    }

    ['fProject','fContractor','fSite','fSupervisor','fItemNo','fItemName','fUnit','fDetail','fTime','fApply','fPos','fDesc','fAttTitle','fAttSupervisor'].forEach(function (k) {
      if ($(k)) $(k).addEventListener('input', saveDraft);
    });
  }

  function rotatePhoto(p) {
    return new Promise(function (resolve) {
      var img = new Image();
      img.onload = function () {
        var deg = p.rot || 0;
        var rad = deg * Math.PI / 180;
        var w = img.naturalWidth, h = img.naturalHeight;
        var nw = (deg === 90 || deg === 270) ? h : w;
        var nh = (deg === 90 || deg === 270) ? w : h;
        var c = document.createElement('canvas');
        c.width = nw; c.height = nh;
        var x = c.getContext('2d');
        x.translate(nw / 2, nh / 2);
        x.rotate(rad);
        x.drawImage(img, -w / 2, -h / 2);
        p.rotUrl = c.toDataURL('image/jpeg', 0.9);
        resolve();
      };
      img.onerror = function () { resolve(); };
      img.src = p.dataUrl;
    });
  }

  function init() {
    var t = todayISO();
    if ($('fDate') && !$('fDate').value) $('fDate').value = t;
    if ($('gDate') && !$('gDate').value) $('gDate').value = t;

    bind();

    /* 歸檔挑選：預設帶入查驗單日期，並建立樁號清單 */
    if ($('archDate')) {
      $('archDate').value = $('fDate').value || t;
      buildArchStations();
      var _archN = readArchive().length;
      if (_archN) {
        $('archStat').textContent = '本機有 ' + _archN + ' 筆歸檔紀錄，選日期後按「讀取歸檔照片」。';
      }
    }

    var draft = loadDraft();
    if (draft && draft.f) {
      Object.keys(draft.f).forEach(function (k) {
        if ($(k) && draft.f[k]) $(k).value = draft.f[k];
      });
    }

    refreshFormNo();
    renderPhotos();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
