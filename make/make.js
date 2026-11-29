/*!
 * make.js — 「表單製作」頁面主邏輯
 *
 * 三個區塊：
 *   1 查驗單  → 產生 .docx（FormBuilder + form/template.docx）
 *   2 相片表  → 產生 .docx（PhotoBuilder + photo/template.docx）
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
  function loadFormTpl() { return loadBuf('../form/template.docx', cForm); }
  function loadPhotoTpl() { return loadBuf('../photo/template.docx', cPhoto); }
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

  /* 編號：F-24-( )，括號內 = 查驗日期當日紀錄筆數 + 1 */
  function refreshFormNo() {
    var d = $('fDate').value;
    var FN = window.FormNo;
    var cnt = 0, no = 'F-24-1';
    if (FN && d) {
      try { cnt = FN.countRowsOn(d); no = FN.makeNo(d); } catch (e) { console.error(e); }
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
    var iso = $('gDate').value;
    if (!iso && state.photos.length) {
      for (var i = 0; i < state.photos.length; i++) {
        if (state.photos[i] && state.photos[i].date) { iso = state.photos[i].date; break; }
      }
    }
    if (!iso) iso = todayISO();
    return '查驗相片表_' + String(iso).replace(/[^0-9]/g, '').slice(0, 8) + '.docx';
  }

  function dataUrlToJpeg(dataUrl) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      img.onload = function () {
        var MAX = 1600;
        var w = img.naturalWidth, h = img.naturalHeight;
        if (w > MAX || h > MAX) {
          var s = Math.min(MAX / w, MAX / h);
          w = Math.round(w * s); h = Math.round(h * s);
        }
        var c = document.createElement('canvas');
        c.width = w; c.height = h;
        var ctx = c.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        var out = c.toDataURL('image/jpeg', 0.88);
        var bin = atob(out.split(',')[1]);
        var arr = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
        resolve(arr);
      };
      img.onerror = function () { reject(new Error('圖片轉檔失敗')); };
      img.src = dataUrl;
    });
  }

  function downloadPhoto() {
    if (!state.photos.length) { toast('請先上傳至少一張照片', true); return; }
    var btn = $('btnPhoto');
    btn.disabled = true;
    var old = btn.textContent;
    btn.textContent = '產生中…';

    loadPhotoTpl().then(function (buf) {
      return Promise.all(state.photos.map(function (ph) {
        return dataUrlToJpeg(ph.rotUrl || ph.dataUrl).then(function (bytes) {
          return { place: ph.place, item: ph.item, date: ph.date, desc: ph.desc, data: bytes };
        });
      })).then(function (photos) {
        var d = photoData();
        d.photos = photos;
        return window.PhotoBuilder.build({
          JSZip: window.JSZip,
          templateBuffer: buf,
          data: d,
          outputType: 'blob'
        });
      });
    }).then(function (blob) {
      download(blob, photoFileName());
      toast('已產生相片表（' + state.photos.length + ' 張照片）');
    }).catch(function (err) {
      console.error(err);
      toast('產生失敗：' + (err && err.message ? err.message : err), true);
    }).then(function () {
      btn.disabled = false;
      btn.textContent = old;
    });
  }

  /* ---------------- 附件（活頁簿 Excel） ---------------- */

  function attData() {
    return {
      title: $('fAttTitle').value || '預壘樁工程-布袋港',
      contractor: $('fContractor').value || FIXED_CONTRACTOR,
      supervisor: $('fAttSupervisor').value || '',
      itemNo: $('fItemNo').value,
      itemName: $('fItemName').value,
      rows: state.attach.rows
    };
  }

  function downloadAtt() {
    if (!state.attach.enabled) { toast('請先勾選「加入附件」', true); return; }
    var btn = $('btnAtt');
    btn.disabled = true;
    var old = btn.textContent;
    btn.textContent = '產生中…';

    loadAttTpl().then(function (tpl) {
      return window.AttXlsx.build({
        JSZip: window.JSZip,
        templateBuffer: tpl,
        data: attData(),
        outputType: 'blob'
      });
    }).then(function (blob) {
      download(blob, '活頁簿.xlsx');
      toast('已下載：活頁簿.xlsx');
    }).catch(function (err) {
      console.error(err);
      toast('產生失敗：' + (err && err.message ? err.message : err), true);
    }).then(function () {
      btn.disabled = false;
      btn.textContent = old;
    });
  }

  var ATT_FIELDS = [
    { key: 'no', label: '契約項次', ph: '壹.二.43' },
    { key: 'desc', label: '項目及說明', ph: '預壘樁，280kgf/cm²，直徑=60cm' },
    { key: 'unit', label: '單位', ph: '支' },
    { key: 'qty', label: '查驗數量', ph: '60' },
    { key: 'check', label: '監造覆核', ph: '（留空）' }
  ];

  function renderAttRows() {
    var box = $('attRows');
    if (!box) return;
    box.innerHTML = '';
    state.attach.rows.forEach(function (r, i) {
      var wrap = document.createElement('div');
      wrap.className = 'attrow';

      var head = document.createElement('div');
      head.className = 'rhead';
      var no = document.createElement('span');
      no.className = 'rno';
      no.textContent = '第 ' + (i + 1) + ' 列';
      var del = document.createElement('button');
      del.type = 'button';
      del.className = 'rdel';
      del.textContent = '×';
      del.title = '刪除此列';
      del.addEventListener('click', function () {
        state.attach.rows.splice(i, 1);
        renderAttRows();
        saveDraft();
      });
      head.appendChild(no); head.appendChild(del);
      wrap.appendChild(head);

      var grid = document.createElement('div');
      grid.className = 'rgrid';
      ATT_FIELDS.forEach(function (f) {
        var d = document.createElement('div');
        if (f.key === 'desc') d.className = 'full';
        var lb = document.createElement('label');
        lb.textContent = f.label;
        var inp = document.createElement('input');
        inp.type = 'text';
        inp.value = r[f.key] == null ? '' : r[f.key];
        inp.placeholder = f.ph;
        inp.addEventListener('input', function () {
          r[f.key] = inp.value;
          saveDraft();
        });
        d.appendChild(lb); d.appendChild(inp);
        grid.appendChild(d);
      });
      wrap.appendChild(grid);
      box.appendChild(wrap);
    });
  }

  function addAttRow(data) {
    state.attach.rows.push(data || { no: '', desc: '', unit: '', qty: '', check: '' });
    renderAttRows();
    saveDraft();
  }

  function syncAttFirst() {
    if ($('attFirstNo')) $('attFirstNo').value = $('fItemNo').value;
    if ($('attFirstDesc')) $('attFirstDesc').value = $('fItemName').value;
  }

  function bindAttach() {
    var cb = $('fAttach');
    cb.addEventListener('change', function () {
      state.attach.enabled = cb.checked;
      $('attBox').style.display = cb.checked ? 'block' : 'none';
      $('attState').textContent = cb.checked ? '已啟用' : '未啟用';
      $('btnAtt').disabled = !cb.checked;
      if (cb.checked && !state.attach.rows.length) addAttRow();
      saveDraft();
    });

    $('fAttTitle').addEventListener('input', function () {
      state.attach.title = $('fAttTitle').value;
      saveDraft();
    });
    $('fAttSupervisor').addEventListener('input', function () {
      state.attach.supervisor = $('fAttSupervisor').value;
      saveDraft();
    });
    $('btnAttAdd').addEventListener('click', function () { addAttRow(); });
    $('btnAttSample').addEventListener('click', function () {
      state.attach.rows = [
        { no: '-', desc: '東岸預壘樁鋼筋籠尺寸', unit: '支', qty: '4', check: '' },
        { no: '-', desc: '預壘樁樁位放樣及樁長確認', unit: '支', qty: '4', check: '' }
      ];
      if (!$('fAttTitle').value) {
        $('fAttTitle').value = '預壘樁工程-布袋港';
        state.attach.title = $('fAttTitle').value;
      }
      renderAttRows();
      saveDraft();
      toast('已填入附件範例列');
    });
  }

  /* ---------------- 相片清單 ---------------- */

  function renderPhotos() {
    var box = $('plist');
    box.innerHTML = '';
    $('emptyHint').style.display = state.photos.length ? 'none' : 'block';
    $('photoCnt').textContent = state.photos.length + ' 張';

    state.photos.forEach(function (ph, i) {
      var d = document.createElement('div');
      d.className = 'pitem';

      var top = document.createElement('div');
      top.className = 'top';

      var thumb = document.createElement('div');
      thumb.className = 'thumb';
      var im = document.createElement('img');
      im.src = ph.rotUrl || ph.dataUrl;
      im.alt = '';
      thumb.appendChild(im);

      var meta = document.createElement('div');
      meta.className = 'meta';
      var no = document.createElement('span');
      no.className = 'no';
      no.textContent = '第 ' + (i + 1) + ' 張';
      var fn = document.createElement('div');
      fn.className = 'fname';
      fn.textContent = ph.name;
      meta.appendChild(no);
      meta.appendChild(fn);

      var del = document.createElement('div');
      del.className = 'del';
      var up = document.createElement('button');
      up.type = 'button'; up.title = '上移'; up.textContent = '↑';
      up.addEventListener('click', function () {
        if (i === 0) return;
        var t = state.photos[i - 1]; state.photos[i - 1] = state.photos[i]; state.photos[i] = t;
        renderPhotos();
      });
      var down = document.createElement('button');
      down.type = 'button'; down.title = '下移'; down.textContent = '↓';
      down.addEventListener('click', function () {
        if (i >= state.photos.length - 1) return;
        var t = state.photos[i + 1]; state.photos[i + 1] = state.photos[i]; state.photos[i] = t;
        renderPhotos();
      });
      var rm = document.createElement('button');
      rm.type = 'button'; rm.title = '移除'; rm.textContent = '×';
      rm.addEventListener('click', function () {
        state.photos.splice(i, 1);
        renderPhotos();
      });
      del.appendChild(up); del.appendChild(down); del.appendChild(rm);
      top.appendChild(thumb); top.appendChild(meta); top.appendChild(del);

      var fields = document.createElement('div');
      fields.className = 'fields';
      function mkField(labelText, key, type) {
        var wrap = document.createElement('div');
        if (key === 'item') wrap.className = 'full';
        var lb = document.createElement('label');
        lb.textContent = labelText;
        var inp = document.createElement('input');
        inp.type = type;
        inp.value = ph[key] == null ? '' : ph[key];
        inp.addEventListener('input', function () { ph[key] = inp.value; });
        wrap.appendChild(lb); wrap.appendChild(inp);
        return wrap;
      }
      fields.appendChild(mkField('照片地點', 'place', 'text'));
      fields.appendChild(mkField('拍攝項目', 'item', 'text'));
      fields.appendChild(mkField('日期', 'date', 'date'));

      var rotbar = document.createElement('div');
      rotbar.className = 'rotbar';
      var rlab = document.createElement('span');
      rlab.className = 'rlab';
      rlab.textContent = '手動轉向';
      rotbar.appendChild(rlab);
      var bL = document.createElement('button');
      bL.type = 'button'; bL.textContent = '↺ 左轉 90°';
      bL.addEventListener('click', function () { applyRot(ph, -90); });
      var bR = document.createElement('button');
      bR.type = 'button'; bR.className = 'primary'; bR.textContent = '↻ 右轉 90°';
      bR.addEventListener('click', function () { applyRot(ph, 90); });
      var bZ = document.createElement('button');
      bZ.type = 'button'; bZ.textContent = '⟲ 重設';
      bZ.addEventListener('click', function () { applyRot(ph, 0, true); });
      var rdeg = document.createElement('span');
      rdeg.className = 'rdeg' + (ph.rot ? ' on' : '');
      rdeg.textContent = ph.rot ? ('已轉 ' + ph.rot + '°') : '原始方向';
      rotbar.appendChild(bL); rotbar.appendChild(bR); rotbar.appendChild(bZ); rotbar.appendChild(rdeg);

      d.appendChild(top);
      d.appendChild(rotbar);
      d.appendChild(fields);
      box.appendChild(d);
    });
  }

  function rotateDataUrl(dataUrl, deg) {
    return new Promise(function (resolve, reject) {
      if (!deg) { resolve(dataUrl); return; }
      var img = new Image();
      img.onload = function () {
        var w = img.naturalWidth, h = img.naturalHeight;
        var swap = (deg % 180) !== 0;
        var c = document.createElement('canvas');
        c.width = swap ? h : w;
        c.height = swap ? w : h;
        var ctx = c.getContext('2d');
        ctx.translate(c.width / 2, c.height / 2);
        ctx.rotate(deg * Math.PI / 180);
        ctx.drawImage(img, -w / 2, -h / 2);
        resolve(c.toDataURL('image/jpeg', 0.92));
      };
      img.onerror = function () { reject(new Error('旋轉失敗')); };
      img.src = dataUrl;
    });
  }

  function applyRot(ph, delta, reset) {
    var next = reset ? 0 : ((((ph.rot || 0) + delta) % 360) + 360) % 360;
    ph.rot = next;
    if (!next) { ph.rotUrl = null; renderPhotos(); return; }
    rotateDataUrl(ph.dataUrl, next).then(function (u) {
      ph.rotUrl = u;
      renderPhotos();
    }).catch(function () { toast('旋轉失敗', true); });
  }

  function addFiles(files) {
    var arr = Array.prototype.slice.call(files || []).filter(function (f) {
      return /^image\//.test(f.type);
    });
    if (!arr.length) { toast('請選擇圖片檔（JPG / PNG）', true); return; }

    var gPlace = $('gPlace').value.trim();
    var gItem = $('gItem').value.trim();
    var gDate = $('gDate').value || todayISO();

    var pending = arr.length;
    arr.forEach(function (file) {
      var reader = new FileReader();
      reader.onload = function (e) {
        var dataUrl = e.target.result;
        var img = new Image();
        img.onload = function () {
          state.photos.push({
            name: file.name, dataUrl: dataUrl,
            place: gPlace, item: gItem, date: gDate,
            desc: '', rot: 0, rotUrl: null
          });
          if (--pending === 0) { renderPhotos(); toast('已加入 ' + arr.length + ' 張照片'); }
        };
        img.onerror = function () {
          if (--pending === 0) renderPhotos();
          toast('無法讀取：' + file.name, true);
        };
        img.src = dataUrl;
      };
      reader.onerror = function () {
        if (--pending === 0) renderPhotos();
        toast('讀取失敗：' + file.name, true);
      };
      reader.readAsDataURL(file);
    });
  }

  /* ---------------- 草稿 ---------------- */

  function saveDraft() {
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify({
        form: {
          project: $('fProject').value, no: $('fNo').value,
          itemNo: $('fItemNo').value, itemName: $('fItemName').value,
          unit: $('fUnit').value, detail: $('fDetail').value,
          date: $('fDate').value, time: $('fTime').value, apply: $('fApply').value,
          contractor: $('fContractor').value, site: $('fSite').value,
          supervisor: $('fSupervisor').value, autoNum: $('fAutoNum').checked
        },
        photo: {
          project: $('pProject').value, title: $('pTitle').value, startNo: $('pStartNo').value
        },
        attach: state.attach
      }));
    } catch (e) {}
  }

  function loadDraft() {
    try {
      var raw = localStorage.getItem(DRAFT_KEY);
      if (!raw) return null;
      var d = JSON.parse(raw);
      return (d && typeof d === 'object') ? d : null;
    } catch (e) { return null; }
  }

  function applyDraft(d) {
    if (!d) return;
    if (d.form) {
      var f = d.form;
      if (f.project) $('fProject').value = f.project;
      /* fNo 為自動編號，不由草稿還原 */
      if (f.itemNo != null) $('fItemNo').value = f.itemNo;
      if (f.itemName != null) $('fItemName').value = f.itemName;
      if (f.unit != null) $('fUnit').value = f.unit;
      if (f.detail != null) $('fDetail').value = f.detail;
      if (f.date) $('fDate').value = f.date;
      if (f.time) $('fTime').value = f.time;
      if (f.apply) $('fApply').value = f.apply;
      if (f.contractor) $('fContractor').value = f.contractor;
      if (f.site) $('fSite').value = f.site;
      if (f.supervisor != null) $('fSupervisor').value = f.supervisor;
      if (f.autoNum != null) $('fAutoNum').checked = !!f.autoNum;
    }
    if (d.photo) {
      if (d.photo.project) $('pProject').value = d.photo.project;
      if (d.photo.title) $('pTitle').value = d.photo.title;
      if (d.photo.startNo != null) $('pStartNo').value = d.photo.startNo;
    }
    if (d.attach && typeof d.attach === 'object') {
      state.attach = {
        enabled: !!d.attach.enabled,
        title: String(d.attach.title || ''),
        rows: Array.isArray(d.attach.rows) ? d.attach.rows : [],
        supervisor: String(d.attach.supervisor || '')
      };
      $('fAttach').checked = state.attach.enabled;
      $('attBox').style.display = state.attach.enabled ? 'block' : 'none';
      $('attState').textContent = state.attach.enabled ? '已啟用' : '未啟用';
      $('btnAtt').disabled = !state.attach.enabled;
      if (state.attach.title) $('fAttTitle').value = state.attach.title;
      if (state.attach.supervisor) $('fAttSupervisor').value = state.attach.supervisor;
    }
  }

  /* ---------------- 綁定 ---------------- */

  function bind() {
    /* 查驗單欄位 → 存草稿 + 同步附件第一列 */
    ['fProject', 'fNo', 'fItemNo', 'fItemName', 'fUnit', 'fDetail',
     'fDate', 'fTime', 'fApply', 'fContractor', 'fSite', 'fSupervisor'].forEach(function (id) {
      var el = $(id);
      if (!el) return;
      el.addEventListener('input', function () { syncAttFirst(); saveDraft(); });
      el.addEventListener('change', function () { syncAttFirst(); saveDraft(); });
    });
    $('fAutoNum').addEventListener('change', saveDraft);

    /* 查驗日期變更 → 重算編號 */
    $('fDate').addEventListener('change', function () { refreshFormNo(); saveDraft(); });
    $('fDate').addEventListener('input', function () { refreshFormNo(); });

    /* 單位位置 ⇄ 查驗位置 雙向同步（沿用原查驗單行為） */
    var syncing = false;
    function syncUnitPos(srcId) {
      if (syncing) return;
      syncing = true;
      try {
        var src = $(srcId);
        var dst = $(srcId === 'fUnit' ? 'fPos' : 'fUnit');
        if (src && dst && dst.value !== src.value) dst.value = src.value;
      } finally { syncing = false; }
      saveDraft();
    }
    $('fUnit').addEventListener('input', function () { syncUnitPos('fUnit'); });
    $('fPos').addEventListener('input', function () { syncUnitPos('fPos'); });

    $('btnForm').addEventListener('click', downloadForm);
    $('btnSample').addEventListener('click', function () {
      $('fItemNo').value = '壹.二.43';
      $('fItemName').value = '預壘樁，280kgf/cm²，直徑=60cm';
      $('fDate').value = '2026-11-05';
      $('fTime').value = '10:30';
      $('fApply').value = todayISO();
      $('fPos').value = ['PR1-1（0K+120）', 'PR1-7（0K+186）', 'PR1-5（0K+154）'].join('\n');
      $('fDesc').value = [
        '預壘樁，280kgf/cm²，直徑=60cm，樁長 18.5m',
        '預壘樁，280kgf/cm²，直徑=60cm，樁長 19.0m',
        '預壘樁，280kgf/cm²，直徑=60cm，樁長 18.8m'
      ].join('\n');
      $('fUnit').value = $('fPos').value;
      $('fAutoNum').checked = true;
      syncAttFirst();
      saveDraft();
      toast('已填入範例資料');
    });
    $('btnClear').addEventListener('click', function () {
      ['fItemNo', 'fItemName', 'fUnit', 'fDetail', 'fPos', 'fDesc'].forEach(function (id) {
        $(id).value = '';
      });
      $('fDate').value = '';
      $('fTime').value = '10:30';
      $('fApply').value = todayISO();
      $('fAutoNum').checked = true;
      syncAttFirst();
      refreshFormNo();
      saveDraft();
      toast('已清除查驗單');
    });

    /* 相片表 */
    $('pProject').addEventListener('input', saveDraft);
    $('pTitle').addEventListener('input', saveDraft);
    $('pStartNo').addEventListener('input', saveDraft);

    var drop = $('drop'), fi = $('fileInput');
    drop.addEventListener('click', function () { fi.click(); });
    fi.addEventListener('change', function () { addFiles(fi.files); fi.value = ''; });
    ['dragenter', 'dragover'].forEach(function (ev) {
      drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add('over'); });
    });
    ['dragleave', 'drop'].forEach(function (ev) {
      drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove('over'); });
    });
    drop.addEventListener('drop', function (e) {
      if (e.dataTransfer && e.dataTransfer.files) addFiles(e.dataTransfer.files);
    });

    $('btnApplyAll').addEventListener('click', function () {
      if (!state.photos.length) { toast('尚未上傳照片', true); return; }
      var p = $('gPlace').value.trim();
      var it = $('gItem').value.trim();
      var dt = $('gDate').value;
      state.photos.forEach(function (ph) {
        if (p) ph.place = p;
        if (it) ph.item = it;
        if (dt) ph.date = dt;
      });
      renderPhotos();
      toast('已套用至全部 ' + state.photos.length + ' 張照片');
    });

    $('btnPhoto').addEventListener('click', downloadPhoto);
    $('btnPhotoClear').addEventListener('click', function () {
      if (!state.photos.length) return;
      if (!confirm('確定要清除全部 ' + state.photos.length + ' 張照片嗎？')) return;
      state.photos = [];
      renderPhotos();
      toast('已清除照片');
    });

    /* 附件 */
    bindAttach();
    $('btnAtt').addEventListener('click', downloadAtt);
  }

  /* ---------------- 初始化 ---------------- */

  function init() {
    var t = todayISO();
    $('fProject').value = FIXED_PROJECT;
    $('fContractor').value = FIXED_CONTRACTOR;
    $('fSite').value = FIXED_SITE;
    $('fSupervisor').value = '';
    $('fApply').value = t;
    $('fDate').value = t;
    $('pProject').value = FIXED_PROJECT;
    $('gDate').value = t;

    bind();

    var draft = loadDraft();
    if (draft) applyDraft(draft);

    syncAttFirst();
    refreshFormNo();
    renderAttRows();
    renderPhotos();

    /* 預先抓範本（失敗不阻斷，下載時會再提示） */
    loadFormTpl().catch(function () {});
    loadPhotoTpl().catch(function () {});
    loadAttTpl().catch(function () {});
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
