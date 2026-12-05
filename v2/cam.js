/* ============================================================
   時間相機 (Time Camera) — v2 內建相機版
   1. 網頁自己開鏡頭（getUserMedia），全螢幕取景；觀景窗／快門／
      切換前後鏡頭／拍後縮圖，盡量模仿手機原生相機。
   2. 輸出 JPEG、鏡頭原生解析度、含 EXIF 拍攝時間。
   3. 壓日期時，日期依照片實際方向水平書寫（橫拍不會倒著或側著）。
   4. 相機按鈕旁一格為「相簿上傳」，可一次選多張。
   5. 一個紀錄表 = 一個資料夾；資料夾內以日期分類；
      資料夾名稱／標籤 = 紀錄表編號；可在相機內切換。
   6. 暫存區可轉向、壓日期。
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
  /* 一律先確保 DB 已開啟，避免從導覽列直接進相機頁時 _db 仍為 null */
  function dbPut(rec) {
    return openDB().then(function () {
      return new Promise(function (res, rej) {
        var q = store("readwrite").put(rec);
        q.onsuccess = function () { res(rec); };
        q.onerror = function () { rej(q.error); };
      });
    });
  }
  function dbDel(id) {
    return openDB().then(function () {
      return new Promise(function (res, rej) {
        var q = store("readwrite").delete(id);
        q.onsuccess = function () { res(); };
        q.onerror = function () { rej(q.error); };
      });
    });
  }
  function dbAll() {
    return openDB().then(function () {
      return new Promise(function (res, rej) {
        var q = store("readonly").getAll();
        q.onsuccess = function () { res(q.result || []); };
        q.onerror = function () { rej(q.error); };
      });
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
     重編碼後仍寫入拍攝時間與 Orientation=1（影像已轉正）。 */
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

  /* 把來源（video / img）旋轉 deg 度後畫到新 canvas，回傳轉正後的尺寸。 */
  function drawRotated(src, deg, w0, h0) {
    var r = ((deg % 360) + 360) % 360;
    var swap = r === 90 || r === 270;
    var w = swap ? h0 : w0, h = swap ? w0 : h0;
    var cv = document.createElement("canvas");
    cv.width = w; cv.height = h;
    var ctx = cv.getContext("2d");
    ctx.save();
    if (r === 90) { ctx.translate(w, 0); ctx.rotate(Math.PI / 2); }
    else if (r === 180) { ctx.translate(w, h); ctx.rotate(Math.PI); }
    else if (r === 270) { ctx.translate(0, h); ctx.rotate(-Math.PI / 2); }
    ctx.drawImage(src, 0, 0, w0, h0);
    ctx.restore();
    return { canvas: cv, w: w, h: h };
  }

  /* 壓日期：一律在「轉正後」的座標系右下角水平書寫，
     所以橫拍時日期是正的、不會側著或倒著。 */
  /* 時間浮水印：比照參考照片
     - 橘色 #FF7505、點號日期（2026.12.04）
     - 無底色、無陰影
     - 右下角：右距 2.1% 寬、下距 3.4% 高
     - 字級 = 短邊 3.6%（數字實際高度約照片高的 2.5%）
     - 一律在「轉正後」座標系書寫，橫拍時方向正確 */
  function stampOn(cv, w, h, dateISO) {
    var txt = dotDate(dateISO);
    if (!txt) return;
    var ctx = cv.getContext("2d");
    var short = Math.min(w, h);
    var fs = Math.max(16, Math.round(short * 0.036));
    ctx.save();
    ctx.font = "700 " + fs + "px 'DS-Digital','Courier New',ui-monospace,Menlo,Consolas,monospace";
    ctx.textAlign = "right";
    ctx.textBaseline = "alphabetic";
    var mx = Math.round(w * 0.021), my = Math.round(h * 0.034);
    ctx.fillStyle = "#FF7505";
    ctx.fillText(txt, w - mx, h - my);
    ctx.restore();
  }

  /* 依 rot 與是否壓日期輸出最終 JPEG bytes。
     相簿上傳且未轉向、未壓日期時，直接回傳原始位元組（EXIF 完整保留）。 */
  function renderFinal(item, dateISO) {
    var rot = ((item.rot || 0) % 360 + 360) % 360;
    if (rot === 0 && !item.stamp && item.origBytes) {
      return Promise.resolve({
        bytes: item.origBytes, w: item.w, h: item.h, dataUrl: item.dataUrl, native: true
      });
    }
    return loadImg(item.dataUrl).then(function (im) {
      var w0 = im.naturalWidth || im.width;
      var h0 = im.naturalHeight || im.height;
      var out = drawRotated(im, rot, w0, h0);
      if (item.stamp) stampOn(out.canvas, out.w, out.h, dateISO);
      var dataUrl = out.canvas.toDataURL("image/jpeg", 0.92);
      var bytes = dataUrlToBytes(dataUrl);
      var finalBytes = injectExif(bytes, nowStamp());
      return { bytes: finalBytes, w: out.w, h: out.h, dataUrl: bytesToDataUrl(finalBytes), native: false };
    });
  }

  /* ---------- 狀態 ---------- */
  var S = {
    sheetId: null,
    date: "",
    stamp: false,          /* 可選壓不壓日期 */
    grid: true,            /* 九宮格輔助線 */
    staging: [],
    photos: [],
    busy: false,
    cam: { on: false, stream: null, facing: "environment", err: "", w: 0, h: 0 }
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

  /* ============================================================
     全螢幕相機（覆蓋層，獨立於頁面 render 之外，避免重繪斷流）
     ============================================================ */
  var fsEl = null;

  function buildOverlay() {
    if (fsEl) return fsEl;
    var d = document.createElement("div");
    d.className = "camfs";
    d.id = "camFs";
    d.innerHTML =
      '<div class="camfs-top">' +
        '<button type="button" class="camfs-ico" id="camFsClose" aria-label="關閉相機">✕</button>' +
        '<div class="camfs-info"><b id="camFsFolder">—</b><i id="camFsDay">—</i></div>' +
        '<div class="camfs-pill">' +
          '<button type="button" class="camfs-pbtn" id="camFsStamp" aria-label="壓日期">📅</button>' +
          '<button type="button" class="camfs-pbtn on" id="camFsGridBtn" aria-label="九宮格">⊞</button>' +
        '</div>' +
      '</div>' +
      '<div class="camfs-stage" id="camFsStage">' +
        '<div class="camfs-frame" id="camFsFrame">' +
          '<video id="camVideo" playsinline autoplay muted></video>' +
          '<div class="camfs-grid" id="camFsGridEl"></div>' +
          '<div class="camfs-flash" id="camFsFlash"></div>' +
          '<div class="camfs-badge" id="camFsBadge"></div>' +
        '</div>' +
      '</div>' +
      '<div class="camfs-bot">' +
        '<div class="camfs-mode"><span class="on">拍照</span><span class="off">錄影</span></div>' +
        '<div class="camfs-row">' +
          '<button type="button" class="camfs-cell" id="camFsAlbum" aria-label="相簿上傳">' +
            '<img id="camFsLastImg" alt=""><span class="cico" id="camFsAlbumIco">🖼</span><i id="camFsCount">0</i>' +
          '</button>' +
          '<button type="button" class="camfs-shoot" id="camFsShoot" aria-label="拍照"><span></span></button>' +
          '<button type="button" class="camfs-cell camfs-flip" id="camFsFlip" aria-label="切換前後鏡頭">' +
            '<span class="cico">⇄</span><i>翻轉</i>' +
          '</button>' +
        '</div>' +
      '</div>' +
      '<div class="camfs-msg" id="camFsMsg"></div>' +
      '<input id="camAlbum" type="file" accept="image/*" multiple hidden>';
    document.body.appendChild(d);
    fsEl = d;

    d.querySelector("#camFsClose").addEventListener("click", closeCam);
    d.querySelector("#camFsShoot").addEventListener("click", shoot);
    d.querySelector("#camFsFlip").addEventListener("click", flip);
    /* 頂部膠囊：📅 切換壓／不壓日期、⊞ 切換九宮格 */
    d.querySelector("#camFsStamp").addEventListener("click", function () {
      S.stamp = !S.stamp;
      syncOverlay();
      A().render();
      toast(S.stamp ? "拍照時會壓日期" : "拍照時不壓日期");
    });
    d.querySelector("#camFsGridBtn").addEventListener("click", function () {
      S.grid = !S.grid;
      syncOverlay();
    });
    d.querySelector("#camFsAlbum").addEventListener("click", function () {
      var i = d.querySelector("#camAlbum");
      try { i.value = ""; } catch (e) {}
      i.click();
    });
    d.querySelector("#camAlbum").addEventListener("change", function (e) {
      var f = e.target.files;
      if (f && f.length) addFiles(f, "album");
      try { e.target.value = ""; } catch (err) {}
    });
    return d;
  }

  function setMsg(t) {
    var m = fsEl && fsEl.querySelector("#camFsMsg");
    if (m) m.textContent = t || "";
    if (m) m.style.display = t ? "block" : "none";
  }

  function syncOverlay() {
    if (!fsEl) return;
    var sh = curSheet();
    var f = fsEl.querySelector("#camFsFolder");
    var dy = fsEl.querySelector("#camFsDay");
    var cnt = fsEl.querySelector("#camFsCount");
    var limg = fsEl.querySelector("#camFsLastImg");
    var ico = fsEl.querySelector("#camFsAlbumIco");
    var badge = fsEl.querySelector("#camFsBadge");
    var stampBtn = fsEl.querySelector("#camFsStamp");
    var gridBtn = fsEl.querySelector("#camFsGridBtn");
    var gridEl = fsEl.querySelector("#camFsGridEl");
    if (f) f.textContent = "📁 " + folderNo(sh);
    if (dy) dy.textContent = dotDate(S.date) + " · 營建相片/" + folderNo(sh) + "/" + S.date + "/";
    if (cnt) cnt.textContent = String(S.staging.length);
    if (stampBtn) stampBtn.classList.toggle("on", !!S.stamp);
    if (gridBtn) gridBtn.classList.toggle("on", S.grid !== false);
    if (gridEl) gridEl.style.display = (S.grid === false) ? "none" : "block";
    if (badge) {
      badge.textContent = S.stamp ? dotDate(S.date) : "";
      badge.style.display = S.stamp ? "block" : "none";
    }
    if (limg) {
      var last = S.staging[S.staging.length - 1];
      if (last) {
        limg.src = last.dataUrl;
        limg.style.display = "block";
        if (ico) ico.style.display = "none";
      } else {
        limg.style.display = "none";
        if (ico) ico.style.display = "block";
      }
    }
  }

  function showOverlay() {
    var d = buildOverlay();
    d.classList.add("on");
    document.documentElement.classList.add("cam-lock");
    syncOverlay();
    tryFullscreen(d);
  }
  function tryFullscreen(el) {
    var req = el.requestFullscreen || el.webkitRequestFullscreen || el.mozRequestFullScreen;
    if (req) {
      try {
        var p = req.call(el);
        if (p && p.catch) p.catch(function () {});
      } catch (e) {}
    }
  }

  function stopStream() {
    if (S.cam.stream) {
      try {
        S.cam.stream.getTracks().forEach(function (t) { t.stop(); });
      } catch (e) {}
      S.cam.stream = null;
    }
    var v = document.getElementById("camVideo");
    if (v) { try { v.srcObject = null; } catch (e) {} }
  }

  function startStream() {
    stopStream();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setMsg("此瀏覽器不支援網頁鏡頭；仍可用左側「相簿上傳」加入照片。");
      return;
    }
    setMsg("鏡頭啟動中…");
    var cons = {
      audio: false,
      video: {
        facingMode: { ideal: S.cam.facing },
        width: { ideal: 4032 },
        height: { ideal: 3024 }
      }
    };
    navigator.mediaDevices.getUserMedia(cons).then(function (st) {
      S.cam.stream = st;
      S.cam.err = "";
      var v = document.getElementById("camVideo");
      if (!v) return;
      v.srcObject = st;
      var p = v.play();
      if (p && p.catch) p.catch(function () {});
      v.onloadedmetadata = function () { applyPreview(); syncOverlay(); };
      applyPreview();
      var t = st.getVideoTracks()[0];
      var g = (t && t.getSettings) ? t.getSettings() : {};
      S.cam.w = g.width || 0;
      S.cam.h = g.height || 0;
      setMsg("");
      syncOverlay();
    }).catch(function (e) {
      var m = (e && e.name === "NotAllowedError")
        ? "未取得鏡頭權限，可用左側「相簿上傳」加入照片。"
        : ("鏡頭無法開啟：" + ((e && e.message) || e));
      S.cam.err = m;
      setMsg(m);
      toast(m, "bad");
    });
  }

  function openCam() {
    var d = buildOverlay();
    /* 先嘗試在點擊事件中請求全螢幕，避免瀏覽器要求使用者手勢 */
    tryFullscreen(d);
    showOverlay();
    S.cam.on = true;
    startStream();
  }

  function closeCam() {
    stopStream();
    S.cam.on = false;
    if (fsEl) fsEl.classList.remove("on");
    document.documentElement.classList.remove("cam-lock");
    if (document.fullscreenElement && document.exitFullscreen) {
      try { document.exitFullscreen(); } catch (e) {}
    }
    setMsg("");
    A().render();
  }

  function flash() {
    if (!fsEl) return;
    var f = fsEl.querySelector("#camFsFlash");
    if (!f) return;
    f.classList.remove("go");
    void f.offsetWidth;
    f.classList.add("go");
  }

  /* 依螢幕方向與影格方向決定要不要先轉正：
     讓觀景窗與輸出照片兩者一致（都以 CSS transform 預覽同一個角度）。 */
  function bakeAngle(vw, vh) {
    var screenLand = window.innerWidth > window.innerHeight;
    var frameLand = vw > vh;
    if (screenLand === frameLand) return 0;
    return (screenLand && !frameLand) ? 270 : 90;
  }

  /* 4:3 取景框：在可用區域內置中，橫向 4:3、直向 3:4，範圍外留黑邊 */
  function layoutFrame() {
    if (!fsEl) return null;
    var stage = fsEl.querySelector("#camFsStage");
    var frame = fsEl.querySelector("#camFsFrame");
    if (!stage || !frame) return null;
    var sw = stage.clientWidth, sh = stage.clientHeight;
    if (!sw || !sh) return null;
    var land = window.innerWidth > window.innerHeight;
    var ta = land ? 4 / 3 : 3 / 4;
    var w = sw, h = Math.round(sw / ta);
    if (h > sh) { h = sh; w = Math.round(sh * ta); }
    frame.style.width = w + "px";
    frame.style.height = h + "px";
    return { w: w, h: h, land: land, ta: ta };
  }

  /* 依 4:3 取景框裁切目前畫面，輸出鏡頭可用的 4:3 尺寸 */
  function captureFrame() {
    var v = document.getElementById("camVideo");
    if (!v || !v.videoWidth) return null;
    var vw = v.videoWidth, vh = v.videoHeight;
    var land = window.innerWidth > window.innerHeight;
    var ta = land ? 4 / 3 : 3 / 4;
    var vLand = vw > vh;
    var rot = (land === vLand) ? 0 : (land ? 270 : 90);
    var rw = rot ? vh : vw, rh = rot ? vw : vh;
    var cw, ch;
    if (rw / rh > ta) { ch = rh; cw = Math.round(rh * ta); }
    else { cw = rw; ch = Math.round(rw / ta); }
    var cv = document.createElement("canvas");
    cv.width = cw; cv.height = ch;
    var ctx = cv.getContext("2d");
    ctx.save();
    ctx.translate(cw / 2, ch / 2);
    if (rot) ctx.rotate(rot * Math.PI / 180);
    ctx.drawImage(v, -vw / 2, -vh / 2, vw, vh);
    ctx.restore();
    return { canvas: cv, w: cw, h: ch, rot: rot };
  }

  /* 觀景窗預覽：若影格方向與螢幕不一致，就把 video 轉正（與輸出同步） */
  function applyPreview() {
    var v = document.getElementById("camVideo");
    if (!v) return;
    var vw = v.videoWidth, vh = v.videoHeight;
    if (!vw || !vh) return;
    var f = layoutFrame();
    if (!f) return;
    var vLand = vw > vh;
    var bake = (f.land === vLand) ? 0 : (f.land ? 270 : 90);
    S.cam.bake = bake;
    if (!bake) {
      v.style.width = "100%"; v.style.height = "100%";
      v.style.left = "0"; v.style.top = "0";
      v.style.transform = "";
    } else {
      v.style.width = f.h + "px";
      v.style.height = f.w + "px";
      v.style.left = ((f.w - f.h) / 2) + "px";
      v.style.top = ((f.h - f.w) / 2) + "px";
      v.style.transform = "rotate(" + bake + "deg)";
    }
  }

  function shoot() {
    var v = document.getElementById("camVideo");
    if (!v || !v.videoWidth) { setMsg("鏡頭尚未就緒，請稍候…"); return; }
    var out = captureFrame();
    if (!out) return;
    var dataUrl = out.canvas.toDataURL("image/jpeg", 0.92);
    S.staging.push({
      id: uid(), dataUrl: dataUrl, w: out.w, h: out.h,
      rot: 0, stamp: !!S.stamp, ts: Date.now(),
      bake: out.rot, from: "cam", origBytes: null
    });
    flash();
    syncOverlay();
    toast("已加入暫存區（" + S.staging.length + " 張）");
  }

  function flip() {
    S.cam.facing = S.cam.facing === "environment" ? "user" : "environment";
    toast(S.cam.facing === "user" ? "切換到前鏡頭" : "切換到後鏡頭");
    startStream();
  }

  /* 相簿／拍照檔案加入暫存區 */
  function addFiles(files, from) {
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
            bake: 0, from: from || "album",
            origBytes: dataUrlToBytes(u),
            origType: f.type || "image/jpeg",
            srcName: f.name || ""
          };
        });
      });
    });
    return Promise.all(jobs).then(function (items) {
      S.staging = S.staging.concat(items);
      if (fsEl && fsEl.classList.contains("on")) syncOverlay();
      A().render();
      toast("已加入暫存區（" + S.staging.length + " 張）");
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

  /* ---------- 頁面渲染 ---------- */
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
    h += '<div class="hint">App 內建相機（全螢幕取景、快門、切換前後鏡頭）；快門旁一格可「相簿上傳」多張。一個紀錄表一個資料夾，資料夾內以日期分類，資料夾名稱與標籤為紀錄表編號。可選壓不壓日期，暫存區可轉向與壓日期。</div>';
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

    /* ③ 拍照（App 內建相機） */
    h += '<div class="subcard"><div class="subcard-h"><div class="subcard-t">③ 拍照（App 內建相機）</div><div class="spacer"></div>' +
      '<span class="muted-sm">' + (S.cam.on ? "鏡頭使用中" : "全螢幕取景") + '</span></div>';
    h += '<div class="cam-native">';
    h += '<button type="button" class="cam-big" data-cam="opencam"><span class="cam-big-ico">📷</span>' +
      '<span class="cam-big-t">開啟相機</span>' +
      '<span class="cam-big-s">' + esc(folderNo(sh)) + ' · ' + esc(dotDate(S.date)) + ' · 全螢幕</span></button>';
    h += '<div class="cam-native-opt">';
    h += '<label class="chk"><input type="checkbox" data-cam="stamp"' + (S.stamp ? " checked" : "") + '> 壓日期</label>';
    h += '<button type="button" class="btn sm" data-cam="album">🖼 相簿上傳（可多張）</button>';
    h += '</div>';
    h += '<div class="muted-sm" style="margin-top:9px;line-height:1.7">' +
      '相機會以全螢幕開啟：左上角 ✕ 關閉、右上角 ⇄ 切換前後鏡頭、下方快門拍照、旁邊一格可從相簿一次選多張。' +
      '<br>輸出為 JPEG、鏡頭原生解析度，並寫入 EXIF 拍攝時間；壓日期時日期會依照片方向水平書寫（橫拍不會倒著或側著）。' +
      '<br>未轉向、未壓日期的相簿相片，會直接保留原始檔（EXIF 完整）。</div>';
    h += '</div>';
    h += '</div>';

    /* ④ 暫存區 */
    h += '<div class="subcard"><div class="subcard-h"><div class="subcard-t">④ 暫存區</div><div class="spacer"></div>' +
      '<div class="badge sm">' + S.staging.length + ' 張</div></div>';
    if (!S.staging.length) {
      h += '<div class="tbl-empty boxed">暫存區是空的。拍照或相簿上傳後會先放在這裡，可轉向、壓日期，確認後再歸檔。</div>';
    } else {
      h += '<div class="cam-grid">';
      S.staging.forEach(function (it, i) {
        var rot = ((it.rot || 0) % 360 + 360) % 360;
        h += '<div class="cam-item">';
        h += '<div class="cam-thumb"><img src="' + it.dataUrl + '" alt="" style="transform:rotate(' + rot + 'deg)">' +
          '<span class="cam-idx">' + (i + 1) + '</span>' +
          (it.stamp ? '<span class="cam-stamp">' + esc(dotDate(S.date)) + '</span>' : '') + '</div>';
        h += '<div class="cam-name">' + it.w + '×' + it.h + (it.from === "album" ? " · 相簿" : " · 相機") + '</div>';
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

  function afterRender() { }

  /* ---------- 事件 ---------- */
  function onClick(e) {
    var t = e.target.closest ? e.target.closest("[data-cam]") : null;
    if (!t) return;
    var act = t.getAttribute("data-cam");
    var id = t.getAttribute("data-id");

    if (act === "folder") {
      S.sheetId = id; S.date = todayISO(); S.staging = [];
      if (fsEl && fsEl.classList.contains("on")) syncOverlay();
      A().render(); return;
    }
    if (act === "pickdate") {
      S.date = t.getAttribute("data-date") || todayISO();
      if (fsEl && fsEl.classList.contains("on")) syncOverlay();
      A().render(); return;
    }
    if (act === "today") {
      S.date = todayISO();
      if (fsEl && fsEl.classList.contains("on")) syncOverlay();
      A().render(); return;
    }
    if (act === "opencam") { openCam(); return; }
    if (act === "album") {
      var d = buildOverlay();
      var i = d.querySelector("#camAlbum");
      try { i.value = ""; } catch (er) {}
      i.click();
      return;
    }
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
    if (act === "date") {
      S.date = t.value || todayISO();
      if (fsEl && fsEl.classList.contains("on")) syncOverlay();
      A().render(); return;
    }
    if (act === "stamp") {
      S.stamp = !!t.checked;
      if (fsEl && fsEl.classList.contains("on")) syncOverlay();
      A().render(); return;
    }
  }

  function onFileChange() { /* 檔案輸入由覆蓋層自行綁定 */ }

  /* ---------- 對外 ---------- */
  window.CAM = {
    render: render,
    afterRender: afterRender,
    onClick: onClick,
    onChange: onChange,
    onFileChange: onFileChange,
    openCam: openCam,
    closeCam: closeCam,
    shoot: shoot,
    addFiles: addFiles,
    state: function () { return S; },
    stop: function () { closeCam(); },
    /* 進入相機頁：預設資料夾 = 該紀錄表的表頭 */
    enter: function (sheetId) {
      var d = db();
      S.sheetId = sheetId || d.activeId || (d.sheets[0] && d.sheets[0].id) || null;
      S.date = todayISO();
      S.staging = [];
      return openDB().then(function () { return dbAll(); })
        .then(function (rows) { S.photos = rows || []; })
        .catch(function (e) { S.photos = []; });
    },
    load: function () {
      return openDB().then(function () { return dbAll(); })
        .then(function (rows) { S.photos = rows || []; })
        .catch(function () { S.photos = []; });
    }
  };

  /* 螢幕轉向時同步觀景窗上的日期位置 */
  window.addEventListener("orientationchange", function () {
    setTimeout(function () {
      if (fsEl && fsEl.classList.contains("on")) { applyPreview(); syncOverlay(); }
    }, 250);
  });
  window.addEventListener("resize", function () {
    if (fsEl && fsEl.classList.contains("on")) { applyPreview(); syncOverlay(); }
  });
})();
