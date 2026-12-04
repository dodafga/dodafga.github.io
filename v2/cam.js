/* ============================================================
   時間相機 (Time Camera) — v2
   - 使用手機「原生相機（系統相機）」拍照，可連續拍多張
   - 一個紀錄表 = 一個資料夾；資料夾內以日期分類
   - 資料夾名稱／標籤 = 紀錄表編號
   - 可選壓不壓日期
   - 暫存區可轉向、壓日期
   - 未轉向且未壓日期時，直接輸出原生相片原始位元組（EXIF 完整保留）
   ============================================================ */
(function () {
  "use strict";

  var DB_NAME = "v2cam-db", STORE = "photos", VER = 1;
  var _db = null;

  /* ---------- IndexedDB ---------- */
  function openDB() {
    return new Promise(function (res, rej) {
      if (_db) return res(_db);
      if (!window.indexedDB) return rej(new Error("此瀏覽器不支援 IndexedDB"));
      var r = indexedDB.open(DB_NAME, VER);
      r.onupgradeneeded = function (e) {
        var d = e.target.result;
        if (!d.objectStoreNames.contains(STORE)) {
          var s = d.createObjectStore(STORE, { keyPath: "id" });
          s.createIndex("sheet", "sheetId", { unique: false });
        }
      };
      r.onsuccess = function () { _db = r.result; res(_db); };
      r.onerror = function () { rej(r.error || new Error("IndexedDB 開啟失敗")); };
    });
  }
  function store(mode) { return _db.transaction(STORE, mode).objectStore(STORE); }
  function dbPut(rec) {
    return new Promise(function (res, rej) {
      var q = store("readwrite").put(rec);
      q.onsuccess = function () { res(rec); };
      q.onerror = function () { rej(q.error); };
    });
  }
  function dbDel(id) {
    return new Promise(function (res, rej) {
      var q = store("readwrite").delete(id);
      q.onsuccess = function () { res(); };
      q.onerror = function () { rej(q.error); };
    });
  }
  function dbAll() {
    return new Promise(function (res, rej) {
      var q = store("readonly").getAll();
      q.onsuccess = function () { res(q.result || []); };
      q.onerror = function () { rej(q.error); };
    });
  }

  /* ---------- 小工具 ---------- */
  function A() { return window.V2APP; }
  function esc(s) { return A().esc(s); }
  function uid() { return A().uid(); }
  function todayISO() { return A().todayISO(); }
  function toast(m, k) { A().toast(m, k); }
  function pad2(n) { return (n < 10 ? "0" : "") + n; }

  function nowStamp() {
    var d = new Date();
    return d.getFullYear() + ":" + pad2(d.getMonth() + 1) + ":" + pad2(d.getDate()) + " " +
      pad2(d.getHours()) + ":" + pad2(d.getMinutes()) + ":" + pad2(d.getSeconds());
  }
  function dotDate(iso) {
    if (!iso) return "";
    var p = String(iso).split("-");
    if (p.length !== 3) return iso;
    return p[0] + "." + p[1] + "." + p[2];
  }

  /* ---------- EXIF（APP1）----------
     僅在「有轉向」或「有壓日期」而必須重新編碼時使用，
     讓重編碼後的檔案仍帶有拍攝時間等 EXIF。 */
  function exifApp1(dtStr) {
    function ascii(s) {
      var a = [];
      for (var i = 0; i < s.length; i++) a.push(s.charCodeAt(i) & 0xff);
      a.push(0);
      return a;
    }
    var make = ascii("Teamily");
    var model = ascii("TimeCamera");
    var dt = ascii(dtStr);

    var IFD0_OFF = 8;
    var n0 = 5;
    var ifd0Len = 2 + n0 * 12 + 4;
    var dataOff = IFD0_OFF + ifd0Len;
    var makeOff = dataOff;
    var modelOff = makeOff + make.length;
    var dtOff = modelOff + model.length;
    var exifIfdOff = dtOff + dt.length;
    var exifIfdLen = 2 + 1 * 12 + 4;
    var dtoOff = exifIfdOff + exifIfdLen;
    var total = dtoOff + dt.length;

    var b = new Uint8Array(total);
    var p = 0;
    function u8(v) { b[p++] = v & 0xff; }
    function u16(v) { b[p++] = v & 0xff; b[p++] = (v >> 8) & 0xff; }
    function u32(v) { b[p++] = v & 0xff; b[p++] = (v >> 8) & 0xff; b[p++] = (v >> 16) & 0xff; b[p++] = (v >> 24) & 0xff; }
    function bytes(arr) { for (var i = 0; i < arr.length; i++) b[p++] = arr[i]; }

    u8(0x49); u8(0x49); u16(0x2a); u32(8);

    u16(n0);
    u16(0x010f); u16(2); u32(make.length); u32(makeOff);
    u16(0x0110); u16(2); u32(model.length); u32(modelOff);
    u16(0x0112); u16(3); u32(1); u16(1); u16(0);
    u16(0x0132); u16(2); u32(dt.length); u32(dtOff);
    u16(0x8769); u16(4); u32(1); u32(exifIfdOff);
    u32(0);

    bytes(make);
    bytes(model);
    bytes(dt);

    u16(1);
    u16(0x9003); u16(2); u32(dt.length); u32(dtoOff);
    u32(0);
    bytes(dt);

    var segLen = 2 + 6 + total;
    var out = new Uint8Array(2 + segLen);
    out[0] = 0xff; out[1] = 0xe1;
    out[2] = (segLen >> 8) & 0xff; out[3] = segLen & 0xff;
    out[4] = 0x45; out[5] = 0x78; out[6] = 0x69; out[7] = 0x66; out[8] = 0x00; out[9] = 0x00;
    out.set(b, 10);
    return out;
  }

  function injectExif(jpegBytes, dtStr) {
    if (jpegBytes[0] !== 0xff || jpegBytes[1] !== 0xd8) return jpegBytes;
    var app1 = exifApp1(dtStr);
    var out = new Uint8Array(2 + app1.length + (jpegBytes.length - 2));
    out[0] = 0xff; out[1] = 0xd8;
    out.set(app1, 2);
    out.set(jpegBytes.subarray(2), 2 + app1.length);
    return out;
  }

  /* ---------- 影像處理 ---------- */
  function loadImg(src) {
    return new Promise(function (res, rej) {
      var im = new Image();
      im.onload = function () { res(im); };
      im.onerror = function () { rej(new Error("圖片載入失敗")); };
      im.src = src;
    });
  }
  function dataUrlToBytes(u) {
    var b64 = String(u).split(",")[1] || "";
    var bin = atob(b64);
    var a = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i);
    return a;
  }
  function bytesToDataUrl(bytes) {
    var out = "", CH = 0x8000;
    for (var k = 0; k < bytes.length; k += CH) {
      out += String.fromCharCode.apply(null, bytes.subarray(k, k + CH));
    }
    return "data:image/jpeg;base64," + btoa(out);
  }
  function readFile(file) {
    return new Promise(function (res, rej) {
      var fr = new FileReader();
      fr.onload = function () { res(fr.result); };
      fr.onerror = function () { rej(fr.error || new Error("讀取檔案失敗")); };
      fr.readAsDataURL(file);
    });
  }

  /* 依 rot（0/90/180/270）與是否壓日期，輸出最終 JPEG bytes。
     若「未轉向且未壓日期」，直接回傳原生相片原始位元組（EXIF 完整保留）。 */
  function renderFinal(item, dateISO) {
    var rot = ((item.rot || 0) % 360 + 360) % 360;
    if (rot === 0 && !item.stamp && item.origBytes) {
      return Promise.resolve({
        bytes: item.origBytes, w: item.w, h: item.h, dataUrl: item.dataUrl, native: true
      });
    }
    return loadImg(item.dataUrl).then(function (im) {
      var swap = rot === 90 || rot === 270;
      var w = swap ? im.height : im.width;
      var h = swap ? im.width : im.height;
      var cv = document.createElement("canvas");
      cv.width = w; cv.height = h;
      var ctx = cv.getContext("2d");
      ctx.save();
      if (rot === 90) { ctx.translate(w, 0); ctx.rotate(Math.PI / 2); }
      else if (rot === 180) { ctx.translate(w, h); ctx.rotate(Math.PI); }
      else if (rot === 270) { ctx.translate(0, h); ctx.rotate(-Math.PI / 2); }
      ctx.drawImage(im, 0, 0);
      ctx.restore();

      if (item.stamp) {
        var txt = dotDate(dateISO);
        var short = Math.min(w, h);
        var fs = Math.max(14, Math.round(short * 0.035));
        ctx.font = "700 " + fs + "px -apple-system,'Noto Sans TC','PingFang TC','Microsoft JhengHei',sans-serif";
        ctx.textAlign = "right";
        ctx.textBaseline = "bottom";
        var mx = Math.round(w * 0.022), my = Math.round(h * 0.022);
        var tw = ctx.measureText(txt).width;
        ctx.fillStyle = "rgba(0,0,0,.35)";
        ctx.fillRect(w - mx - tw - fs * 0.5, h - my - fs * 1.35, tw + fs, fs * 1.55);
        ctx.fillStyle = "#FF7505";
        ctx.fillText(txt, w - mx, h - my);
      }

      var dataUrl = cv.toDataURL("image/jpeg", 0.92);
      var bytes = dataUrlToBytes(dataUrl);
      var finalBytes = injectExif(bytes, nowStamp());
      return { bytes: finalBytes, w: w, h: h, dataUrl: bytesToDataUrl(finalBytes), native: false };
    });
  }

  /* ---------- 狀態 ---------- */
  var S = {
    sheetId: null,
    date: "",
    stamp: false,   /* 預設不壓日期：原生相機照片保留原始檔（EXIF 完整） */
    cont: true,          /* 連續拍攝：拍完自動再開相機 */
    staging: [],
    photos: [],
    err: "",
    busy: false,
    lastCount: 0
  };

  function db() { return A().getDB(); }
  function sheetById(id) {
    var d = db();
    return (d.sheets || []).filter(function (x) { return x.id === id; })[0] || null;
  }
  /* 資料夾名稱／標籤 = 紀錄表編號 */
  function folderNo(sh) {
    if (!sh) return "未命名";
    var recs = sh.records || [];
    for (var i = 0; i < recs.length; i++) {
      if (recs[i].no && String(recs[i].no).trim()) return String(recs[i].no).trim();
    }
    if (sh.project && sh.project.item) return sh.project.item;
    return sh.title || "未命名";
  }

  function curSheet() {
    var d = db();
    if (!S.sheetId) S.sheetId = d.activeId || (d.sheets[0] && d.sheets[0].id) || null;
    var sh = sheetById(S.sheetId);
    if (!sh && d.sheets.length) { sh = d.sheets[0]; S.sheetId = sh.id; }
    return sh;
  }

  function photosOf(sheetId) {
    return S.photos.filter(function (p) { return p.sheetId === sheetId; })
      .sort(function (a, b) { return (b.ts || 0) - (a.ts || 0); });
  }
  function datesOf(sheetId) {
    var m = {}, out = [];
    photosOf(sheetId).forEach(function (p) {
      if (p.date && !m[p.date]) { m[p.date] = 1; out.push(p.date); }
    });
    out.sort(function (a, b) { return a < b ? 1 : -1; });
    return out;
  }

  /* ---------- 原生相機 ---------- */
  function fileInput() { return document.getElementById("camFile"); }

  function openNative() {
    var el = fileInput();
    if (!el) { toast("相機元件尚未就緒，請稍候再試", "bad"); return; }
    try { el.value = ""; } catch (e) {}
    el.click();
  }

  /* 連續拍攝：拍完一張後自動再開相機 */
  function reopen() {
    if (!S.cont) return;
    setTimeout(function () {
      if (!S.cont) return;
      var el = fileInput();
      if (!el) return;
      try { el.value = ""; el.click(); } catch (e) {}
    }, 420);
  }

  function addFiles(files) {
    var arr = [].slice.call(files || []);
    if (!arr.length) return Promise.resolve();
    var jobs = arr.map(function (f) {
      return readFile(f).then(function (u) {
        return loadImg(u).then(function (im) {
          return {
            id: uid(), dataUrl: u,
            w: im.naturalWidth || im.width,
            h: im.naturalHeight || im.height,
            rot: 0, stamp: !!S.stamp, ts: Date.now(),
            origBytes: dataUrlToBytes(u),
            origType: f.type || "image/jpeg",
            srcName: f.name || ""
          };
        });
      });
    });
    return Promise.all(jobs).then(function (items) {
      S.staging = S.staging.concat(items);
      S.lastCount = items.length;
      A().render();
      toast("已加入暫存區（" + S.staging.length + " 張）");
      reopen();
    }).catch(function (e) {
      toast("讀取相片失敗：" + (e.message || e), "bad");
    });
  }

  /* ---------- 歸檔 ---------- */
  function commit() {
    if (!S.staging.length) { toast("暫存區沒有照片", "bad"); return; }
    var sh = curSheet();
    if (!sh) { toast("請先建立查驗紀錄表", "bad"); return; }
    var date = S.date || todayISO();
    var no = folderNo(sh);
    S.busy = true;
    A().render();

    var seqBase = photosOf(sh.id).filter(function (p) { return p.date === date; }).length;
    var jobs = S.staging.map(function (it, i) {
      return renderFinal(it, date).then(function (r) {
        var seq = seqBase + i + 1;
        var name = no + "_" + date.replace(/-/g, "") + "_" + pad2(seq) + ".jpg";
        var rec = {
          id: uid(), sheetId: sh.id, sheetNo: no, date: date,
          name: name, path: "營建相片/" + no + "/" + date + "/" + name,
          dataUrl: r.dataUrl, w: r.w, h: r.h,
          stamped: !!it.stamp, rot: it.rot || 0, native: !!r.native,
          ts: Date.now() + i
        };
        return dbPut(rec).then(function () { return rec; });
      });
    });

    Promise.all(jobs).then(function (recs) {
      S.photos = S.photos.concat(recs);
      S.staging = [];
      S.busy = false;
      A().render();
      toast("已歸檔 " + recs.length + " 張到「" + no + " / " + date + "」");
    }).catch(function (e) {
      S.busy = false;
      A().render();
      toast("歸檔失敗：" + (e.message || e), "bad");
    });
  }

  /* ---------- 渲染 ---------- */
  function render() {
    var d = db();
    var sh = curSheet();
    var h = "";

    if (!d.sheets.length) {
      return '<section class="card empty-card"><div class="empty-ico">📷</div>' +
        "<h2>還沒有查驗紀錄表</h2>" +
        '<p class="muted">時間相機以「一個紀錄表 = 一個資料夾」歸檔，請先建立一張查驗紀錄表。</p>' +
        '<button type="button" class="btn primary" data-act="page" data-page="sheet">← 回查驗紀錄表</button></section>';
    }

    if (!S.date) S.date = todayISO();
    var list = photosOf(sh.id);
    var dates = datesOf(sh.id);
    var dayList = list.filter(function (p) { return p.date === S.date; });

    h += '<section class="card"><div class="card-h"><div class="card-h-main">';
    h += '<div class="subcard-t" style="font-size:17px">📷 時間相機</div>';
    h += '<div class="hint">使用手機原生相機拍照，可連續拍多張；一個紀錄表一個資料夾，資料夾內以日期分類，資料夾名稱與標籤為紀錄表編號。可選壓不壓日期，暫存區可轉向與壓日期。</div>';
    h += '</div><div class="badge">' + list.length + ' 張</div></div><div class="card-b">';

    /* ① 歸檔資料夾 */
    h += '<div class="subcard"><div class="subcard-h"><div class="subcard-t">① 歸檔資料夾</div><div class="spacer"></div>' +
      '<span class="muted-sm">一個紀錄表 = 一個資料夾</span></div>';
    h += '<div class="chips cam-folders">';
    d.sheets.forEach(function (s) {
      var on = s.id === sh.id;
      h += '<button type="button" class="cam-folder' + (on ? " on" : "") + '" data-cam="folder" data-id="' + esc(s.id) + '">' +
        '<span class="cf-ico">📁</span><span class="cf-no">' + esc(folderNo(s)) + '</span>' +
        (s.project && s.project.item ? '<span class="cf-it">' + esc(s.project.item) + '</span>' : '') +
        '</button>';
    });
    h += '</div>';
    h += '<div class="cam-path">歸檔路徑：<b>營建相片</b> / <b>' + esc(folderNo(sh)) + '</b> / <b>' + esc(S.date) + '</b> /</div>';
    h += '</div>';

    /* ② 日期分類 */
    h += '<div class="subcard"><div class="subcard-h"><div class="subcard-t">② 日期分類</div><div class="spacer"></div>' +
      '<span class="muted-sm">' + dates.length + ' 個日期</span></div>';
    h += '<div class="opt-add" style="margin-bottom:9px">';
    h += '<label class="proj-fld" style="max-width:200px"><span>歸檔日期</span>' +
      '<input class="cell-input" type="date" data-cam="date" value="' + esc(S.date) + '"></label>';
    h += '<button type="button" class="btn sm" data-cam="today">今天</button>';
    h += '</div>';
    h += '<div class="chips">';
    if (!dates.length) h += '<span class="muted-sm">此資料夾尚無照片</span>';
    dates.forEach(function (dt) {
      var n = list.filter(function (p) { return p.date === dt; }).length;
      h += '<button type="button" class="cam-date' + (dt === S.date ? " on" : "") + '" data-cam="pickdate" data-date="' + esc(dt) + '">' +
        esc(dotDate(dt)) + ' <i>' + n + '</i></button>';
    });
    h += '</div></div>';

    /* ③ 拍照（原生相機） */
    h += '<div class="subcard"><div class="subcard-h"><div class="subcard-t">③ 拍照（手機原生相機）</div><div class="spacer"></div>' +
      '<span class="muted-sm">' + (S.cont ? "連續拍攝中" : "單張拍攝") + '</span></div>';
    h += '<input id="camFile" type="file" accept="image/*" capture="environment" multiple hidden>';
    h += '<div class="cam-native">';
    h += '<button type="button" class="cam-big" data-cam="shot"><span class="cam-big-ico">📷</span>' +
      '<span class="cam-big-t">開啟手機相機</span>' +
      '<span class="cam-big-s">' + esc(folderNo(sh)) + ' · ' + esc(dotDate(S.date)) + '</span></button>';
    h += '<div class="cam-native-opt">';
    h += '<label class="chk"><input type="checkbox" data-cam="cont"' + (S.cont ? " checked" : "") + '> 連續拍攝（拍完自動再開相機）</label>';
    h += '<label class="chk"><input type="checkbox" data-cam="stamp"' + (S.stamp ? " checked" : "") + '> 壓日期</label>';
    h += '</div>';
    h += '<div class="muted-sm" style="margin-top:9px;line-height:1.7">' +
      '按「開啟手機相機」會叫出手機的系統相機；拍完一張按確認即進暫存區，' +
      (S.cont ? '並自動再開相機讓你接著拍下一張，按「完成拍攝」或返回即停止。' : '可再按一次繼續拍。') +
      '<br>未轉向、未壓日期時，直接保留原生相片原始檔（EXIF 完整）；轉向或壓日期時才重新編碼。</div>';
    h += '</div>';
    h += '</div>';

    /* ④ 暫存區 */
    h += '<div class="subcard"><div class="subcard-h"><div class="subcard-t">④ 暫存區</div><div class="spacer"></div>' +
      '<div class="badge sm">' + S.staging.length + ' 張</div></div>';
    if (!S.staging.length) {
      h += '<div class="tbl-empty boxed">暫存區是空的。拍照後會先放在這裡，可轉向、壓日期，確認後再歸檔。</div>';
    } else {
      h += '<div class="cam-grid">';
      S.staging.forEach(function (it, i) {
        var rot = ((it.rot || 0) % 360 + 360) % 360;
        h += '<div class="cam-item">';
        h += '<div class="cam-thumb"><img src="' + it.dataUrl + '" alt="" style="transform:rotate(' + rot + 'deg)">' +
          '<span class="cam-idx">' + (i + 1) + '</span>' +
          (it.stamp ? '<span class="cam-stamp">' + esc(dotDate(S.date)) + '</span>' : '') + '</div>';
        h += '<div class="cam-item-ctrl">';
        h += '<button type="button" class="btn sm" data-cam="rot" data-id="' + esc(it.id) + '">↻ 轉向</button>';
        h += '<button type="button" class="btn sm' + (it.stamp ? " primary" : "") + '" data-cam="tstamp" data-id="' + esc(it.id) + '">' +
          (it.stamp ? "✓ 已壓日期" : "壓日期") + '</button>';
        h += '<button type="button" class="xbtn" data-cam="sdel" data-id="' + esc(it.id) + '" title="移除">×</button>';
        h += '</div></div>';
      });
      h += '</div>';
      h += '<div class="opt-add" style="margin-top:11px">';
      h += '<button type="button" class="btn primary" data-cam="commit"' + (S.busy ? " disabled" : "") + '>' +
        (S.busy ? "歸檔中…" : "☁ 歸檔到「" + esc(folderNo(sh)) + " / " + esc(S.date) + "」（" + S.staging.length + " 張）") + '</button>';
      h += '<button type="button" class="btn ghost sm" data-cam="sclear">清空暫存區</button>';
      h += '</div>';
    }
    h += '</div>';

    /* ⑤ 已歸檔 */
    h += '<div class="subcard"><div class="subcard-h"><div class="subcard-t">⑤ 已歸檔</div><div class="spacer"></div>' +
      '<div class="badge sm">' + dayList.length + ' 張 · ' + esc(dotDate(S.date)) + '</div></div>';
    if (!dayList.length) {
      h += '<div class="tbl-empty boxed">這個日期還沒有照片。</div>';
    } else {
      h += '<div class="cam-grid">';
      dayList.forEach(function (p) {
        h += '<div class="cam-item">';
        h += '<div class="cam-thumb"><img src="' + p.dataUrl + '" alt="">' +
          '<span class="cam-idx">' + p.w + '×' + p.h + '</span></div>';
        h += '<div class="cam-name" title="' + esc(p.path) + '">' + esc(p.name) + '</div>';
        h += '<div class="cam-item-ctrl">';
        h += '<button type="button" class="btn sm" data-cam="dl" data-id="' + esc(p.id) + '">⬇ 下載</button>';
        h += '<button type="button" class="xbtn" data-cam="pdel" data-id="' + esc(p.id) + '" title="刪除">×</button>';
        h += '</div></div>';
      });
      h += '</div>';
    }
    h += '</div>';

    h += '<div class="btnrow"><button type="button" class="btn ghost sm" data-act="page" data-page="sheet">← 回查驗紀錄表</button></div>';
    h += '</div></section>';
    return h;
  }

  function afterRender() {
    /* 原生相機模式：不需要把串流接回 video */
  }

  /* ---------- 事件 ---------- */
  function onClick(e) {
    var t = e.target.closest ? e.target.closest("[data-cam]") : null;
    if (!t) return;
    var act = t.getAttribute("data-cam");
    var id = t.getAttribute("data-id");

    if (act === "folder") {
      S.sheetId = id; S.date = todayISO(); S.staging = [];
      A().render(); return;
    }
    if (act === "pickdate") {
      S.date = t.getAttribute("data-date") || todayISO();
      A().render(); return;
    }
    if (act === "today") { S.date = todayISO(); A().render(); return; }
    if (act === "shot") { openNative(); return; }
    if (act === "rot") {
      var it = S.staging.filter(function (x) { return x.id === id; })[0];
      if (it) { it.rot = ((it.rot || 0) + 90) % 360; A().render(); }
      return;
    }
    if (act === "tstamp") {
      var it2 = S.staging.filter(function (x) { return x.id === id; })[0];
      if (it2) { it2.stamp = !it2.stamp; A().render(); }
      return;
    }
    if (act === "sdel") {
      S.staging = S.staging.filter(function (x) { return x.id !== id; });
      A().render(); return;
    }
    if (act === "sclear") {
      if (!S.staging.length) return;
      if (!confirm("確定清空暫存區的 " + S.staging.length + " 張照片？")) return;
      S.staging = []; A().render(); return;
    }
    if (act === "commit") { commit(); return; }
    if (act === "dl") {
      var p = S.photos.filter(function (x) { return x.id === id; })[0];
      if (!p) return;
      var a = document.createElement("a");
      a.href = p.dataUrl; a.download = p.name;
      document.body.appendChild(a); a.click();
      setTimeout(function () { a.remove(); }, 800);
      return;
    }
    if (act === "pdel") {
      var p2 = S.photos.filter(function (x) { return x.id === id; })[0];
      if (!p2) return;
      if (!confirm("確定刪除「" + p2.name + "」？")) return;
      dbDel(id).then(function () {
        S.photos = S.photos.filter(function (x) { return x.id !== id; });
        A().render(); toast("已刪除");
      }).catch(function (e) { toast("刪除失敗：" + (e.message || e), "bad"); });
      return;
    }
  }

  function onChange(e) {
    var t = e.target;
    if (!t.getAttribute) return;
    var act = t.getAttribute("data-cam");
    if (act === "date") { S.date = t.value || todayISO(); A().render(); return; }
    if (act === "stamp") { S.stamp = !!t.checked; A().render(); return; }
    if (act === "cont") { S.cont = !!t.checked; A().render(); return; }
  }

  /* 檔案選擇（原生相機） */
  function onFileChange(e) {
    var t = e.target;
    if (!t || t.id !== "camFile") return;
    var files = t.files;
    if (!files || !files.length) return;
    addFiles(files);
  }

  /* ---------- 對外 ---------- */
  window.CAM = {
    render: render,
    afterRender: afterRender,
    onClick: onClick,
    onChange: onChange,
    onFileChange: onFileChange,
    stop: function () { /* 原生相機無需關閉串流 */ },
    /* 進入相機頁：預設資料夾 = 該紀錄表的表頭 */
    enter: function (sheetId) {
      var d = db();
      S.sheetId = sheetId || d.activeId || (d.sheets[0] && d.sheets[0].id) || null;
      S.date = todayISO();
      S.staging = [];
      S.err = "";
      return openDB().then(function () { return dbAll(); })
        .then(function (rows) { S.photos = rows || []; })
        .catch(function (e) { S.photos = []; S.err = "照片資料庫無法開啟：" + (e.message || e); });
    },
    load: function () {
      return openDB().then(function () { return dbAll(); })
        .then(function (rows) { S.photos = rows || []; })
        .catch(function () { S.photos = []; });
    }
  };
})();
