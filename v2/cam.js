/* ============================================================
   時間相機 (Time Camera) — v2 App 內建相機 + 相簿
   1. 網頁自己開鏡頭（getUserMedia），全螢幕取景；4:3 取景框（橫 4:3 / 直 3:4），
      所見即所得，範圍外留黑邊。快門、變焦（滑桿＋1/2/3/5 快速鍵）、相簿上傳。
   2. 輸出 JPEG、4:3 裁切、含 EXIF 拍攝時間。
   3. 壓日期時，日期在「轉正後」座標系右下角水平書寫（橫拍不會倒著或側著）。
   4. 相簿：依紀錄表編號分資料夾、資料夾內依日期分組；可看大圖、左右切換、
      單張下載、整個資料夾下載（ZIP）。
   5. 一個紀錄表 = 一個資料夾；資料夾名稱／標籤 = 紀錄表編號；可在相機內切換。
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

  /* ---------- EXIF（APP1）---------- */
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

  /* 時間浮水印：比照參考照片
     - 橘色 #FF7505、點號日期（2026.12.04）
     - 無底色、無陰影
     - 右下角：右距 2.1% 寬、下距 3.4% 高
     - 字級 = 短邊 3.6%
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
    recId: null,           /* 指定紀錄：拍照直接歸檔到該筆編號的資料夾 */
    recNo: "",
    date: "",
    stamp: false,
    grid: true,
    zoom: 1,
    focus: 50,             /* 0..100 手動對焦；auto=true 時由鏡頭自動對焦 */
    focusAuto: true,
    view: "cam",           /* cam | album */
    staging: [],
    stgIdx: 0,             /* 暫存區單張預覽：目前顯示第幾張 */
    photos: [],
    busy: false,
    cam: { on: false, stream: null, facing: "environment", err: "", w: 0, h: 0, bake: 0, nativeZoom: false }
  };

  /* ---------- 暫存區單張預覽：索引維護 ---------- */
  function stgClamp() {
    var n = S.staging.length;
    if (!n) { S.stgIdx = 0; return 0; }
    if (S.stgIdx > n - 1) S.stgIdx = n - 1;
    if (S.stgIdx < 0) S.stgIdx = 0;
    return S.stgIdx;
  }
  function stgCur() {
    if (!S.staging.length) return null;
    return S.staging[stgClamp()] || null;
  }
  function stgGo(delta) {
    if (!S.staging.length) return;
    var i = stgClamp() + delta;
    if (i < 0) i = 0;
    if (i > S.staging.length - 1) i = S.staging.length - 1;
    S.stgIdx = i;
    A().render();
    if (fsEl && fsEl.classList.contains("on")) { syncOverlay(); renderSheet(); }
  }
  function stgRot() {
    var it = stgCur();
    if (!it) return;
    it.rot = ((it.rot || 0) + 90) % 360;
    A().render();
    if (fsEl && fsEl.classList.contains("on")) { syncOverlay(); renderSheet(); }
  }
  function stgStamp() {
    var it = stgCur();
    if (!it) return;
    it.stamp = !it.stamp;
    A().render();
    if (fsEl && fsEl.classList.contains("on")) { syncOverlay(); renderSheet(); }
  }
  function stgDel() {
    var it = stgCur();
    if (!it) return;
    S.staging = S.staging.filter(function (x) { return x.id !== it.id; });
    stgClamp();
    A().render();
    if (fsEl && fsEl.classList.contains("on")) { syncOverlay(); renderSheet(); }
    toast("已移除 1 張（剩 " + S.staging.length + " 張）");
  }
  function stgClear() {
    if (!S.staging.length) return;
    if (!confirm("確定清空暫存區的 " + S.staging.length + " 張照片？")) return;
    S.staging = [];
    S.stgIdx = 0;
    A().render();
    if (fsEl && fsEl.classList.contains("on")) { syncOverlay(); renderSheet(); }
    toast("已清空暫存區");
  }

  function db() { return A().getDB(); }
  function sheetById(id) {
    var d = db();
    return (d.sheets || []).filter(function (x) { return x.id === id; })[0] || null;
  }
  function targetNo(sh) {
    if (S.recNo) return S.recNo;
    return folderNo(sh);
  }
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
     全螢幕相機覆蓋層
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
          '<div class="camfs-fbox" id="camFsFbox"></div>' +
          '<div class="camfs-flash" id="camFsFlash"></div>' +
          '<div class="camfs-badge" id="camFsBadge"></div>' +
        '</div>' +
      '</div>' +
      '<div class="camfs-zoom">' +
        '<input type="range" id="camFsZoom" min="1" max="5" step="0.1" value="1" aria-label="變焦">' +
        '<div class="camfs-zq" id="camFsZq">' +
          '<button type="button" data-z="1">1×</button>' +
          '<button type="button" data-z="2">2×</button>' +
          '<button type="button" data-z="3">3×</button>' +
          '<button type="button" data-z="5">5×</button>' +
        '</div>' +
        '<span class="camfs-zval" id="camFsZoomVal">1.0×</span>' +
      '</div>' +
      '<div class="camfs-bot">' +
        '<div class="camfs-mode"><span class="on">拍照</span><span class="off">錄影</span></div>' +
        '<div class="camfs-row">' +
          '<button type="button" class="camfs-cell camfs-stgcell" id="camFsStageCell" aria-label="確認剛拍的照片">' +
            '<img id="camFsLastImg" alt=""><span class="cico" id="camFsAlbumIco">🖼</span><i id="camFsCount">0</i>' +
          '</button>' +
          '<button type="button" class="camfs-shoot" id="camFsShoot" aria-label="拍照"><span></span></button>' +
          '<span class="camfs-cell camfs-spacer" aria-hidden="true"></span>' +
        '</div>' +
      '</div>' +
      '<div class="camfs-sheet" id="camFsSheet">' +
        '<div class="camfs-sheet-h"><b>暫存區 <i id="camFsSheetN">0</i> 張</b>' +
          '<button type="button" class="camfs-sheet-x" id="camFsSheetClose" aria-label="關閉">✕</button></div>' +
        '<div class="camfs-sheet-b" id="camFsSheetBody"></div>' +
        '<div class="camfs-sheet-f">' +
          '<button type="button" class="camfs-sbtn ghost" id="camFsSheetClear">清空</button>' +
          '<button type="button" class="camfs-sbtn go" id="camFsSheetCommit">☁ 歸檔</button>' +
        '</div>' +
      '</div>' +
      '<div class="camfs-msg" id="camFsMsg"></div>';
    document.body.appendChild(d);
    fsEl = d;

    d.querySelector("#camFsClose").addEventListener("click", closeCam);
    d.querySelector("#camFsShoot").addEventListener("click", shoot);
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
    /* 左下角：點縮圖 → 開大圖確認（暫存區） */
    d.querySelector("#camFsStageCell").addEventListener("click", function () {
      if (!S.staging.length) { toast("還沒有照片，先按快門拍照"); return; }
      openReview(S.staging.length - 1);
    });
    /* 長按左下角 → 開暫存區清單（可歸檔） */
    var lpTimer = null, lpFired = false;
    var stgCell = d.querySelector("#camFsStageCell");
    stgCell.addEventListener("touchstart", function () {
      lpFired = false;
      lpTimer = setTimeout(function () { lpFired = true; openSheet(); }, 550);
    }, { passive: true });
    stgCell.addEventListener("touchend", function () {
      if (lpTimer) { clearTimeout(lpTimer); lpTimer = null; }
    }, { passive: true });
    stgCell.addEventListener("touchmove", function () {
      if (lpTimer) { clearTimeout(lpTimer); lpTimer = null; }
    }, { passive: true });
    stgCell.addEventListener("contextmenu", function (e) { e.preventDefault(); openSheet(); });

    /* 暫存區面板 */
    d.querySelector("#camFsSheetClose").addEventListener("click", closeSheet);
    d.querySelector("#camFsSheetClear").addEventListener("click", function () {
      stgClear();
    });
    d.querySelector("#camFsSheetCommit").addEventListener("click", function () {
      if (!S.staging.length) { toast("暫存區沒有照片", "bad"); return; }
      closeSheet();
      commit();
    });
    d.querySelector("#camFsSheetBody").addEventListener("click", function (e) {
      var b = e.target.closest ? e.target.closest("[data-sact]") : null;
      if (!b) return;
      var act = b.getAttribute("data-sact");
      if (act === "prev") { stgGo(-1); return; }
      if (act === "next") { stgGo(1); return; }
      if (act === "rot") { stgRot(); return; }
      if (act === "stamp") { stgStamp(); return; }
      if (act === "del") { stgDel(); return; }
    });

    /* 變焦：快速鍵 */
    d.querySelector("#camFsZq").addEventListener("click", function (e) {
      var b = e.target.closest ? e.target.closest("[data-z]") : null;
      if (!b) return;
      setZoom(parseFloat(b.getAttribute("data-z")));
    });
    /* 變焦：滑桿 */
    var sl = d.querySelector("#camFsZoom");
    sl.addEventListener("input", function () { setZoom(parseFloat(sl.value)); });

    /* 對焦：點按畫面任意位置 → 以該點為中心自動對焦 */
    var frame = d.querySelector("#camFsFrame");
    frame.addEventListener("click", function (e) {
      if (e.target.closest && e.target.closest("button")) return;
      var r = frame.getBoundingClientRect();
      tapFocus(e.clientX - r.left, e.clientY - r.top, r.width, r.height);
    });
    return d;
  }

  /* 點按對焦：顯示對焦框動畫，並對鏡頭下對焦指令 */
  function tapFocus(x, y, fw, fh) {
    if (!fsEl) return;
    var box = fsEl.querySelector("#camFsFbox");
    if (box) {
      box.style.left = x + "px";
      box.style.top = y + "px";
      box.classList.remove("go");
      void box.offsetWidth;
      box.classList.add("go");
    }
    var t = S.cam.stream && S.cam.stream.getVideoTracks ? S.cam.stream.getVideoTracks()[0] : null;
    if (!t) return;
    var nx = fw ? Math.max(0, Math.min(1, x / fw)) : 0.5;
    var ny = fh ? Math.max(0, Math.min(1, y / fh)) : 0.5;
    S.cam.focusPoint = { x: nx, y: ny };
    var caps = null;
    try { caps = t.getCapabilities ? t.getCapabilities() : null; } catch (e) { caps = null; }
    var modes = (caps && caps.focusMode) || [];
    var adv = [];
    if (modes.indexOf("single-shot") >= 0) adv.push({ focusMode: "single-shot" });
    else if (modes.indexOf("manual") >= 0) adv.push({ focusMode: "manual" });
    if (caps && caps.pointsOfInterest) adv.push({ pointsOfInterest: [{ x: nx, y: ny }] });
    if (adv.length) {
      try {
        var p = t.applyConstraints({ advanced: adv });
        if (p && p.catch) p.catch(function () {});
      } catch (e) {}
    }
    /* 不支援原生對焦時，用短暫的預覽銳化示意（不影響輸出） */
    var v = document.getElementById("camVideo");
    if (v && !(modes.length)) {
      v.style.filter = "contrast(1.06)";
      setTimeout(function () { if (v) v.style.filter = ""; }, 420);
    }
  }

  /* 焦距：優先使用鏡頭原生 focusDistance；不支援時以 CSS 模糊模擬（僅預覽） */
  /* 對焦：改為點按畫面自動對焦（tapFocus）；鏡頭啟動時先要求連續自動對焦 */
  function applyFocus() {
    var t = S.cam.stream && S.cam.stream.getVideoTracks ? S.cam.stream.getVideoTracks()[0] : null;
    if (!t) return;
    var modes = [];
    try { modes = (t.getCapabilities && t.getCapabilities().focusMode) || []; } catch (e) { modes = []; }
    if (modes.indexOf("continuous") >= 0) {
      try {
        var p = t.applyConstraints({ advanced: [{ focusMode: "continuous" }] });
        if (p && p.catch) p.catch(function () {});
      } catch (e) {}
    }
  }

  function syncFocusUI() { /* 已改為點按對焦，無滑桿 UI */ }

  function nearestStep(z) {
    var seq = [1, 2, 3, 5], best = 1, bd = 99;
    seq.forEach(function (v) { var d = Math.abs(v - z); if (d < bd) { bd = d; best = v; } });
    return best;
  }

  function setZoom(z) {
    z = Math.max(1, Math.min(5, Math.round(z * 10) / 10));
    S.zoom = z;
    applyZoom();
    syncZoomUI();
  }

  function syncZoomUI() {
    if (!fsEl) return;
    var sl = fsEl.querySelector("#camFsZoom");
    var val = fsEl.querySelector("#camFsZoomVal");
    var z = S.zoom || 1;
    if (sl && Math.abs(parseFloat(sl.value) - z) > 0.05) sl.value = String(z);
    if (val) val.textContent = z.toFixed(1) + "×";
    var qs = fsEl.querySelectorAll("#camFsZq [data-z]");
    for (var i = 0; i < qs.length; i++) {
      var v = parseFloat(qs[i].getAttribute("data-z"));
      qs[i].classList.toggle("on", Math.abs(v - z) < 0.05);
    }
  }

  /* 變焦：優先使用鏡頭原生 zoom；不支援時用數位裁切（在 captureFrame 內） */
  function applyZoom() {
    var v = document.getElementById("camVideo");
    var z = S.zoom || 1;
    var t = S.cam.stream && S.cam.stream.getVideoTracks ? S.cam.stream.getVideoTracks()[0] : null;
    var native = false;
    if (t && t.getCapabilities) {
      try {
        var cap = t.getCapabilities();
        if (cap && cap.zoom && typeof cap.zoom.max === "number") {
          var lo = typeof cap.zoom.min === "number" ? cap.zoom.min : 1;
          var hi = cap.zoom.max;
          if (hi > lo) {
            native = true;
            try {
              t.applyConstraints({ advanced: [{ zoom: Math.min(hi, Math.max(lo, z)) }] });
            } catch (e) { native = false; }
          }
        }
      } catch (e) { native = false; }
    }
    S.cam.nativeZoom = native;
    if (v) {
      var rot = S.cam.bake ? "rotate(" + S.cam.bake + "deg) " : "";
      v.style.transform = rot + (native ? "" : "scale(" + z + ")");
    }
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
    if (f) f.textContent = "📁 " + targetNo(sh);
    if (dy) dy.textContent = dotDate(S.date) + " · 查驗助手/V2/" + targetNo(sh) + "/" + S.date + "/";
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
    /* 左下角確認格：縮圖＋張數 */
    var stgCell = fsEl.querySelector("#camFsStageCell");
    if (stgCell) stgCell.classList.toggle("has", !!S.staging.length);
    syncZoomUI();
    syncFocusUI();
    if (sheetOpen) renderSheet();
  }

  /* ---------- 相機內暫存區面板 ---------- */
  var sheetOpen = false;

  function openSheet() {
    if (!fsEl) return;
    sheetOpen = true;
    renderSheet();
    var s = fsEl.querySelector("#camFsSheet");
    if (s) s.classList.add("on");
  }
  function closeSheet() {
    sheetOpen = false;
    if (!fsEl) return;
    var s = fsEl.querySelector("#camFsSheet");
    if (s) s.classList.remove("on");
  }
  function renderSheet() {
    if (!fsEl) return;
    var body = fsEl.querySelector("#camFsSheetBody");
    var n = fsEl.querySelector("#camFsSheetN");
    if (n) n.textContent = String(S.staging.length);
    if (!body) return;
    if (!S.staging.length) {
      var cb0 = fsEl.querySelector("#camFsSheetCommit");
      if (cb0) cb0.textContent = "\u2601 \u6b78\u6a94";
      body.innerHTML = '<div class="camfs-sheet-empty">暫存區是空的。拍完照會先放在這裡，可轉向、壓日期，確認後再歸檔。</div>';
      return;
    }
    /* 單張預覽：一次只顯示一張，可上一張／下一張、轉 90 度 */
    var i = stgClamp();
    var it = S.staging[i];
    var rot = ((it.rot || 0) % 360 + 360) % 360;
    var n = S.staging.length;
    var h = '<div class="camfs-single">';
    h += '<div class="camfs-sview">' +
      '<img src="' + it.dataUrl + '" alt="" style="transform:rotate(' + rot + 'deg)">' +
      (it.stamp ? '<span class="camfs-sstamp">' + esc(dotDate(S.date)) + '</span>' : '') +
      '<span class="camfs-srot">' + rot + '°</span>' +
      '</div>';
    h += '<div class="camfs-snav">' +
      '<button type="button" class="camfs-sarrow" data-sact="prev"' + (i <= 0 ? ' disabled' : '') + '>‹ 上一張</button>' +
      '<span class="camfs-scount"><b>' + (i + 1) + '</b> / ' + n + '</span>' +
      '<button type="button" class="camfs-sarrow" data-sact="next"' + (i >= n - 1 ? ' disabled' : '') + '>下一張 ›</button>' +
      '</div>';
    h += '<div class="camfs-smeta">' + it.w + '×' + it.h + (it.zoom && it.zoom > 1 ? ' · ' + it.zoom + '×' : '') +
      (it.from === "cam" ? ' · 相機' : ' · 相簿') + '</div>';
    h += '<div class="camfs-sctrl">' +
      '<button type="button" data-sact="rot">↻ 轉 90°</button>' +
      '<button type="button" class="' + (it.stamp ? 'on' : '') + '" data-sact="stamp">📅 壓日期</button>' +
      '<button type="button" class="del" data-sact="del">✕ 移除</button>' +
      '</div>';
    h += '</div>';
    body.innerHTML = h;
    var cb = fsEl.querySelector("#camFsSheetCommit");
    if (cb) cb.textContent = "\u2601 \u6b78\u6a94\uff08" + n + " \u5f35\uff09";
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
      setMsg("此瀏覽器不支援網頁鏡頭，無法使用時間相機。");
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
      applyZoom();
      applyFocus();
    }).catch(function (e) {
      var m = (e && e.name === "NotAllowedError")
        ? "未取得鏡頭權限，請在瀏覽器設定允許相機後重試。"
        : ("鏡頭無法開啟：" + ((e && e.message) || e));
      S.cam.err = m;
      setMsg(m);
      toast(m, "bad");
    });
  }

  function openCam() {
    var d = buildOverlay();
    tryFullscreen(d);
    showOverlay();
    S.cam.on = true;
    startStream();
  }

  function closeCam() {
    stopStream();
    S.cam.on = false;
    if (rvEl) { rvEl.classList.remove("on"); rvZoom = 1; rvPanX = 0; rvPanY = 0; }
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

  /* 依 4:3 取景框裁切目前畫面，輸出鏡頭可用的 4:3 尺寸；變焦以裁切實現 */
  function captureFrame() {
    var v = document.getElementById("camVideo");
    if (!v || !v.videoWidth) return null;
    var vw = v.videoWidth, vh = v.videoHeight;
    var land = window.innerWidth > window.innerHeight;
    var ta = land ? 4 / 3 : 3 / 4;
    var vLand = vw > vh;
    var rot = (land === vLand) ? 0 : (land ? 270 : 90);
    var rw = rot ? vh : vw, rh = rot ? vw : vh;

    /* 先轉正到中間畫布 */
    var A2 = document.createElement("canvas");
    A2.width = rw; A2.height = rh;
    var ac = A2.getContext("2d");
    ac.save();
    if (rot === 90) { ac.translate(rw, 0); ac.rotate(Math.PI / 2); }
    else if (rot === 270) { ac.translate(0, rh); ac.rotate(-Math.PI / 2); }
    ac.drawImage(v, 0, 0, vw, vh);
    ac.restore();

    /* 4:3 裁切框 */
    var cw, ch;
    if (rw / rh > ta) { ch = rh; cw = Math.round(rh * ta); }
    else { cw = rw; ch = Math.round(rw / ta); }

    /* 變焦：數位裁切（原生 zoom 已由鏡頭處理時不再裁） */
    var z = S.cam.nativeZoom ? 1 : Math.max(1, Math.min(5, S.zoom || 1));
    var sw = Math.max(2, Math.round(cw / z)), sh2 = Math.max(2, Math.round(ch / z));
    var sx = Math.round((rw - sw) / 2), sy = Math.round((rh - sh2) / 2);

    var cv = document.createElement("canvas");
    cv.width = cw; cv.height = ch;
    var ctx = cv.getContext("2d");
    ctx.drawImage(A2, sx, sy, sw, sh2, 0, 0, cw, ch);
    return { canvas: cv, w: cw, h: ch, rot: rot };
  }

  /* 觀景窗預覽：若影格方向與螢幕不一致就轉正（與輸出同步），再套用變焦 */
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
    } else {
      v.style.width = f.h + "px";
      v.style.height = f.w + "px";
      v.style.left = ((f.w - f.h) / 2) + "px";
      v.style.top = ((f.h - f.w) / 2) + "px";
    }
    applyZoom();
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
      bake: out.rot, from: "cam", origBytes: null, zoom: S.zoom || 1
    });
    S.stgIdx = S.staging.length - 1;
    flash();
    syncOverlay();
    A().render();
    toast("已加入暫存區（" + S.staging.length + " 張）");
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
      S.stgIdx = S.staging.length - 1;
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
    var no = targetNo(sh);
    var recNo = S.recNo || "";
    S.busy = true;
    A().render();

    var seqBase = photosOf(sh.id).filter(function (p) { return p.date === date; }).length;
    var jobs = S.staging.map(function (it, i) {
      return renderFinal(it, date).then(function (r) {
        var seq = seqBase + i + 1;
        var _d=new Date();var _hh=pad2(_d.getHours())+pad2(_d.getMinutes())+pad2(_d.getSeconds());var _rnd=Math.random().toString(36).slice(2,6);var name = date.replace(/-/g, "") + "_" + _hh + "_" + _rnd + ".jpg";
        var rec = {
          id: uid(), sheetId: sh.id, sheetNo: no, recNo: recNo,
          recId: S.recId || "", date: date,
          name: name, path: "查驗助手/V2/" + date + "/" + no + "/" + name,
          dataUrl: r.dataUrl, w: r.w, h: r.h,
          stamped: !!it.stamp, rot: it.rot || 0, native: !!r.native,
          zoom: it.zoom || 1,
          ts: Date.now() + i
        };
        return dbPut(rec).then(function () { return rec; });
      });
    });

    Promise.all(jobs).then(function (recs) {
      S.photos = S.photos.concat(recs);
      S.staging = [];
      S.stgIdx = 0;
      S.busy = false;
      A().render();
      toast("已歸檔 " + recs.length + " 張到「" + no + " / " + date + "」");
      /* 上傳雲端（背景進行，失敗不影響本機已歸檔的結果） */
      /* ① Google Drive：查驗助手 / V2 / 日期 /（主要存檔路徑） */
      var driveJob = window.V2DRIVE
        ? window.V2DRIVE.uploadMany(recs, no, {
            concurrency: 2,
            onProgress: function (p) {
              if (p && p.total > 1) toast("☁ 上傳中 " + p.done + " / " + p.total + " 張…");
            }
          }).then(function (r) {
            var ok = (r && r.ok) || 0, fail = (r && r.fail) || 0;
            if (ok > 0 && fail === 0) {
              toast("☁ 已上傳 " + ok + " 張到 Google Drive（查驗助手/V2/" + date + "/" + no + "）");
            } else if (ok > 0 && fail > 0) {
              var firstErr = "";
              for (var i = 0; i < (r.results || []).length; i++) {
                if (r.results[i] && !r.results[i].ok) { firstErr = r.results[i].error || ""; break; }
              }
              toast("⚠ 已上傳 " + ok + " 張，" + fail + " 張失敗" + (firstErr ? "：" + firstErr : "") + "（失敗的照片仍在本機）", "bad");
            } else {
              var e0 = "";
              for (var j = 0; j < (r.results || []).length; j++) {
                if (r.results[j] && !r.results[j].ok) { e0 = r.results[j].error || ""; break; }
              }
              toast("⚠ Google Drive 未上傳" + (e0 ? "：" + e0 : "") + "，照片仍在本機", "bad");
            }
            return ok;
          }).catch(function (e) {
            var msg = (e && e.message) || "未知錯誤";
            toast("⚠ Google Drive 未上傳：" + msg + "，照片仍在本機", "bad");
            return 0;
          })
        : Promise.resolve(0);
      /* ② Supabase Storage：跨裝置備援 */
      driveJob.then(function () {
        if (!window.V2CLOUD) return;
        window.V2CLOUD.uploadMany(recs).then(function (n) {
          if (n > 0) toast("☁ 已同步 " + n + " 張到雲端資料庫");
        });
      });
    }).catch(function (e) {
      S.busy = false;
      A().render();
      toast("歸檔失敗：" + (e.message || e), "bad");
    });
  }

  /* ============================================================
     相簿
     ============================================================ */
  function albumGroups() {
    var map = {}, order = [];
    S.photos.forEach(function (p) {
      var k = p.sheetId || "_";
      if (!map[k]) { map[k] = { id: k, no: p.sheetNo || "—", photos: [] }; order.push(k); }
      map[k].photos.push(p);
    });
    order.sort();
    return order.map(function (k) {
      var g = map[k];
      var sh = sheetById(k);
      g.no = sh ? folderNo(sh) : (g.no || "—");
      g.photos.sort(function (a, b) {
        if (a.date !== b.date) return a.date < b.date ? 1 : -1;
        return a.name < b.name ? -1 : 1;
      });
      return g;
    });
  }

  function renderAlbum() {
    var h = "";
    h += '<section class="card"><div class="card-h"><div class="card-h-main">';
    h += '<div class="subcard-t" style="font-size:17px">🖼 相簿</div>';
    h += '<div class="hint">依紀錄表編號分資料夾、資料夾內依日期分組。點縮圖看大圖，可左右切換上一張／下一張；可單張下載，或一次下載整個資料夾（ZIP）。</div>';
    h += '</div><div class="badge">' + S.photos.length + ' 張</div></div><div class="card-b">';
    h += '<div class="btnrow"><button type="button" class="btn sm" data-cam="view" data-view="cam">← 回時間相機</button>';
    h += '<button type="button" class="btn sm" data-cam="view" data-view="cam" data-open="1">📷 去拍照</button></div>';

    if (!S.photos.length) {
      h += '<div class="tbl-empty boxed">相簿還是空的。到時間相機拍照或從相簿上傳後歸檔，就會出現在這裡。</div>';
    } else {
      albumGroups().forEach(function (g) {
        h += '<div class="subcard"><div class="subcard-h"><div class="subcard-t">📁 ' + esc(g.no) + '</div>' +
          '<div class="spacer"></div><span class="muted-sm">' + g.photos.length + ' 張</span></div>';
        var dates = [];
        g.photos.forEach(function (p) { if (dates.indexOf(p.date) < 0) dates.push(p.date); });
        dates.forEach(function (dt) {
          var day = g.photos.filter(function (p) { return p.date === dt; });
          h += '<div class="alb-day"><div class="alb-day-h">' +
            '<b>' + esc(dotDate(dt)) + '</b><i>' + day.length + ' 張</i><div class="spacer"></div>' +
            '<button type="button" class="btn sm" data-cam="dlfolder" data-sheet="' + esc(g.id) + '" data-date="' + esc(dt) + '">⬇ 下載整個資料夾</button>' +
            '</div><div class="alb-grid">';
          day.forEach(function (p) {
            h += '<button type="button" class="alb-th" data-cam="open" data-id="' + esc(p.id) + '">' +
              '<img src="' + p.dataUrl + '" alt="">' +
              '<span>' + esc(p.name) + '</span></button>';
          });
          h += '</div></div>';
        });
        h += '</div>';
      });
    }
    h += '</div></section>';
    return h;
  }

  /* ---------- 大圖檢視（lightbox） ---------- */
  var lbEl = null, lbList = [], lbIdx = 0;

  function buildLightbox() {
    if (lbEl) return lbEl;
    var d = document.createElement("div");
    d.className = "alblb";
    d.id = "albLb";
    d.innerHTML =
      '<div class="alblb-top">' +
        '<button type="button" class="alblb-ico" id="albLbClose" aria-label="關閉">✕</button>' +
        '<div class="alblb-info"><b id="albLbName">—</b><i id="albLbMeta">—</i></div>' +
        '<button type="button" class="alblb-ico" id="albLbDl" aria-label="下載">⬇</button>' +
      '</div>' +
      '<div class="alblb-stage" id="albLbStage" data-zoomable>' +
        '<img id="albLbImg" alt="">' +
        '<button type="button" class="alblb-nav prev" id="albLbPrev" aria-label="上一張">‹</button>' +
        '<button type="button" class="alblb-nav next" id="albLbNext" aria-label="下一張">›</button>' +
      '</div>' +
      '<div class="alblb-bot"><span id="albLbCount">0 / 0</span></div>';
    document.body.appendChild(d);
    lbEl = d;

    d.querySelector("#albLbClose").addEventListener("click", closeLightbox);
    d.querySelector("#albLbPrev").addEventListener("click", function () { lbGo(-1); });
    d.querySelector("#albLbNext").addEventListener("click", function () { lbGo(1); });
    d.querySelector("#albLbDl").addEventListener("click", function () {
      var p = lbList[lbIdx];
      if (p) downloadOne(p);
    });
    d.querySelector("#albLbStage").addEventListener("click", function (e) {
      if (e.target.id === "albLbStage") closeLightbox();
    });

    /* 觸控左右滑 */
    var sx = 0, sy = 0, moved = false;
    d.querySelector("#albLbStage").addEventListener("touchstart", function (e) {
      var t = e.touches[0]; sx = t.clientX; sy = t.clientY; moved = false;
    }, { passive: true });
    d.querySelector("#albLbStage").addEventListener("touchmove", function (e) {
      var t = e.touches[0];
      if (Math.abs(t.clientX - sx) > 12 && Math.abs(t.clientX - sx) > Math.abs(t.clientY - sy)) moved = true;
    }, { passive: true });
    d.querySelector("#albLbStage").addEventListener("touchend", function (e) {
      if (!moved) return;
      var t = e.changedTouches[0];
      var dx = t.clientX - sx;
      if (Math.abs(dx) > 45) lbGo(dx < 0 ? 1 : -1);
    }, { passive: true });

    document.addEventListener("keydown", function (e) {
      if (!lbEl || !lbEl.classList.contains("on")) return;
      if (e.key === "ArrowLeft") lbGo(-1);
      else if (e.key === "ArrowRight") lbGo(1);
      else if (e.key === "Escape") closeLightbox();
    });
    return d;
  }

  function openLightbox(id) {
    var d = buildLightbox();
    lbList = S.photos.slice().sort(function (a, b) {
      if ((a.sheetNo || "") !== (b.sheetNo || "")) return (a.sheetNo || "") < (b.sheetNo || "") ? -1 : 1;
      if (a.date !== b.date) return a.date < b.date ? -1 : 1;
      return a.name < b.name ? -1 : 1;
    });
    lbIdx = 0;
    for (var i = 0; i < lbList.length; i++) { if (lbList[i].id === id) { lbIdx = i; break; } }
    d.classList.add("on");
    document.documentElement.classList.add("cam-lock");
    lbShow();
  }
  function closeLightbox() {
    if (!lbEl) return;
    lbEl.classList.remove("on");
    document.documentElement.classList.remove("cam-lock");
  }
  function lbGo(delta) {
    if (!lbList.length) return;
    lbIdx = (lbIdx + delta + lbList.length) % lbList.length;
    lbShow();
  }
  function lbShow() {
    if (!lbEl) return;
    var p = lbList[lbIdx];
    if (!p) return;
    var img = lbEl.querySelector("#albLbImg");
    img.src = p.dataUrl;
    lbEl.querySelector("#albLbName").textContent = p.name;
    lbEl.querySelector("#albLbMeta").textContent =
      (p.sheetNo || "") + " · " + dotDate(p.date) + " · " + p.w + "×" + p.h + (p.stamped ? " · 已壓日期" : "");
    lbEl.querySelector("#albLbCount").textContent = (lbIdx + 1) + " / " + lbList.length;
  }

  /* ============================================================
     相機內確認（Review）— 不離開相機，直接看大圖、左右切換、保留／刪除重拍
     ============================================================ */
  var rvEl = null, rvIdx = 0, rvZoom = 1, rvPanX = 0, rvPanY = 0;

  function buildReview() {
    if (rvEl) return rvEl;
    var d = document.createElement("div");
    d.className = "camrv";
    d.id = "camRv";
    d.innerHTML =
      '<div class="camrv-top">' +
        '<button type="button" class="camrv-ico" id="camRvClose" aria-label="關閉確認">✕</button>' +
        '<div class="camrv-info"><b id="camRvName">—</b><i id="camRvMeta">—</i></div>' +
        '<button type="button" class="camrv-ico" id="camRvRot" aria-label="轉向">↻</button>' +
        '<button type="button" class="camrv-ico" id="camRvStamp" aria-label="壓日期">📅</button>' +
      '</div>' +
      '<div class="camrv-stage" id="camRvStage" data-zoomable>' +
        '<img id="camRvImg" alt="">' +
        '<button type="button" class="camrv-nav prev" id="camRvPrev" aria-label="上一張">‹</button>' +
        '<button type="button" class="camrv-nav next" id="camRvNext" aria-label="下一張">›</button>' +
        '<div class="camrv-zoomhint" id="camRvZoomHint">1.0×</div>' +
      '</div>' +
      '<div class="camrv-bot">' +
        '<div class="camrv-count" id="camRvCount">0 / 0</div>' +
        '<div class="camrv-acts">' +
          '<button type="button" class="camrv-btn del" id="camRvDel">🗑 刪除重拍</button>' +
          '<button type="button" class="camrv-btn keep" id="camRvKeep">✓ 保留</button>' +
        '</div>' +
      '</div>';
    /* 掛進相機覆蓋層內：全螢幕時只有 #camFs 會被渲染，掛在 body 會看不到 */
    (fsEl || document.body).appendChild(d);
    rvEl = d;

    d.querySelector("#camRvClose").addEventListener("click", closeReview);
    d.querySelector("#camRvPrev").addEventListener("click", function () { rvGo(-1); });
    d.querySelector("#camRvNext").addEventListener("click", function () { rvGo(1); });
    d.querySelector("#camRvKeep").addEventListener("click", function () {
      closeReview();
      toast("已保留（暫存區 " + S.staging.length + " 張）");
    });
    d.querySelector("#camRvDel").addEventListener("click", function () {
      var it = S.staging[rvIdx];
      if (!it) return;
      S.staging = S.staging.filter(function (x) { return x.id !== it.id; });
      if (fsEl && fsEl.classList.contains("on")) syncOverlay();
      A().render();
      toast("已刪除，可重拍");
      if (!S.staging.length) { closeReview(); return; }
      if (rvIdx >= S.staging.length) rvIdx = S.staging.length - 1;
      rvShow();
    });
    d.querySelector("#camRvRot").addEventListener("click", function () {
      var it = S.staging[rvIdx];
      if (!it) return;
      it.rot = ((it.rot || 0) + 90) % 360;
      rvShow();
      if (fsEl && fsEl.classList.contains("on")) syncOverlay();
      A().render();
    });
    d.querySelector("#camRvStamp").addEventListener("click", function () {
      var it = S.staging[rvIdx];
      if (!it) return;
      it.stamp = !it.stamp;
      rvShow();
      if (fsEl && fsEl.classList.contains("on")) syncOverlay();
      A().render();
    });

    /* 點背景關閉 */
    d.querySelector("#camRvStage").addEventListener("click", function (e) {
      if (e.target.id === "camRvStage") closeReview();
    });

    /* 雙擊放大 / 縮回 */
    var lastTap = 0;
    d.querySelector("#camRvStage").addEventListener("touchend", function (e) {
      if (e.touches && e.touches.length) return;
      var now = Date.now();
      if (now - lastTap < 300) {
        rvZoom = rvZoom > 1 ? 1 : 2.5;
        rvPanX = 0; rvPanY = 0;
        rvApplyZoom();
        lastTap = 0;
      } else lastTap = now;
    }, { passive: true });

    /* 雙指縮放 + 單指拖曳 + 左右滑切換 */
    var pinch0 = 0, z0 = 1, sx = 0, sy = 0, px0 = 0, py0 = 0, moved = false, dragging = false;
    var stage = d.querySelector("#camRvStage");
    stage.addEventListener("touchstart", function (e) {
      if (e.touches.length === 2) {
        pinch0 = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
        z0 = rvZoom; dragging = false;
      } else if (e.touches.length === 1) {
        sx = e.touches[0].clientX; sy = e.touches[0].clientY;
        px0 = rvPanX; py0 = rvPanY; moved = false; dragging = rvZoom > 1;
      }
    }, { passive: true });
    stage.addEventListener("touchmove", function (e) {
      if (e.touches.length === 2 && pinch0 > 0) {
        var dd = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
        rvZoom = Math.max(1, Math.min(6, z0 * (dd / pinch0)));
        rvApplyZoom();
        return;
      }
      if (e.touches.length === 1) {
        var dx = e.touches[0].clientX - sx, dy = e.touches[0].clientY - sy;
        if (Math.abs(dx) > 10 || Math.abs(dy) > 10) moved = true;
        if (dragging) { rvPanX = px0 + dx; rvPanY = py0 + dy; rvApplyZoom(); }
      }
    }, { passive: true });
    stage.addEventListener("touchend", function (e) {
      if (e.touches && e.touches.length) return;
      if (pinch0 > 0) { pinch0 = 0; if (rvZoom < 1.05) { rvZoom = 1; rvPanX = 0; rvPanY = 0; rvApplyZoom(); } return; }
      if (dragging) { dragging = false; return; }
      if (!moved) return;
      var t = e.changedTouches[0];
      var ddx = t.clientX - sx;
      if (Math.abs(ddx) > 45) rvGo(ddx < 0 ? 1 : -1);
    }, { passive: true });

    document.addEventListener("keydown", function (e) {
      if (!rvEl || !rvEl.classList.contains("on")) return;
      if (e.key === "ArrowLeft") rvGo(-1);
      else if (e.key === "ArrowRight") rvGo(1);
      else if (e.key === "Escape") closeReview();
    });
    return d;
  }

  function rvApplyZoom() {
    if (!rvEl) return;
    var img = rvEl.querySelector("#camRvImg");
    if (img) {
      img.style.transform = "translate(" + rvPanX + "px," + rvPanY + "px) scale(" + rvZoom + ")";
      img.style.cursor = rvZoom > 1 ? "grab" : "zoom-in";
    }
    var hint = rvEl.querySelector("#camRvZoomHint");
    if (hint) {
      hint.textContent = rvZoom.toFixed(1) + "×";
      hint.style.opacity = rvZoom > 1.02 ? "1" : "0";
    }
  }

  function openReview(idx) {
    if (!S.staging.length) return;
    var d = buildReview();
    rvIdx = Math.max(0, Math.min(S.staging.length - 1, idx || 0));
    rvZoom = 1; rvPanX = 0; rvPanY = 0;
    d.classList.add("on");
    document.documentElement.classList.add("cam-lock");
    rvShow();
  }
  function closeReview() {
    if (!rvEl) return;
    rvEl.classList.remove("on");
    rvZoom = 1; rvPanX = 0; rvPanY = 0;
    if (!(fsEl && fsEl.classList.contains("on"))) {
      document.documentElement.classList.remove("cam-lock");
    }
  }
  function rvGo(delta) {
    if (!S.staging.length) return;
    rvIdx = (rvIdx + delta + S.staging.length) % S.staging.length;
    rvZoom = 1; rvPanX = 0; rvPanY = 0;
    rvShow();
  }
  function rvShow() {
    if (!rvEl) return;
    var it = S.staging[rvIdx];
    if (!it) { closeReview(); return; }
    var img = rvEl.querySelector("#camRvImg");
    var rot = ((it.rot || 0) % 360 + 360) % 360;
    img.src = it.dataUrl;
    img.style.transform = "translate(0px,0px) scale(1) rotate(" + rot + "deg)";
    rvZoom = 1; rvPanX = 0; rvPanY = 0;
    rvApplyZoom();
    rvEl.querySelector("#camRvName").textContent = "第 " + (rvIdx + 1) + " 張";
    rvEl.querySelector("#camRvMeta").textContent =
      it.w + "×" + it.h + (it.from === "album" ? " · 相簿" : " · 相機") +
      (it.zoom && it.zoom > 1 ? " · " + it.zoom + "×" : "") +
      (it.stamp ? " · 已壓日期" : "");
    rvEl.querySelector("#camRvCount").textContent = (rvIdx + 1) + " / " + S.staging.length;
    var sb = rvEl.querySelector("#camRvStamp");
    if (sb) sb.classList.toggle("on", !!it.stamp);
    var prev = rvEl.querySelector("#camRvPrev"), next = rvEl.querySelector("#camRvNext");
    if (prev) prev.style.display = S.staging.length > 1 ? "flex" : "none";
    if (next) next.style.display = S.staging.length > 1 ? "flex" : "none";
  }

  function downloadOne(p) {
    var a = document.createElement("a");
    a.href = p.dataUrl; a.download = p.name;
    document.body.appendChild(a); a.click();
    setTimeout(function () { a.remove(); }, 800);
  }

  function downloadFolder(sheetId, date) {
    var list = S.photos.filter(function (p) {
      return (p.sheetId || "_") === sheetId && p.date === date;
    }).sort(function (a, b) { return a.name < b.name ? -1 : 1; });
    if (!list.length) { toast("這個資料夾沒有照片", "bad"); return; }
    if (!window.MiniZip) { toast("ZIP 模組未載入", "bad"); return; }
    toast("打包中…（" + list.length + " 張）");
    var files = list.map(function (p) {
      return { name: p.name, data: dataUrlToBytes(p.dataUrl) };
    });
    try {
      var bytes = window.MiniZip.zip(files);
      var blob = new Blob([bytes], { type: "application/zip" });
      var url = URL.createObjectURL(blob);
      var a = document.createElement("a");
      a.href = url;
      a.download = (list[0].sheetNo || "photos") + "_" + date + ".zip";
      document.body.appendChild(a); a.click();
      setTimeout(function () { a.remove(); URL.revokeObjectURL(url); }, 1500);
      toast("已下載 " + list.length + " 張（ZIP）");
    } catch (e) {
      toast("打包失敗：" + (e.message || e), "bad");
    }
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
    h += '<div class="hint">App 內建相機（全螢幕、4:3 取景框、快門、1～5 倍變焦、點按畫面對焦）。一個紀錄表一個資料夾，資料夾內以日期分類，資料夾名稱與標籤為紀錄表編號。可選壓不壓日期；拍完在相機內左下角點縮圖確認，可轉向、壓日期，確認後直接歸檔。</div>';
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
    h += '<div class="cam-path">歸檔路徑：<b>查驗助手</b> / <b>V2</b> / <b>' + esc(targetNo(sh)) + '</b> / <b>' + esc(S.date) + '</b> /</div>';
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

    /* ③ 拍照 */
    h += '<div class="subcard"><div class="subcard-h"><div class="subcard-t">④ 拍照（App 內建相機）</div><div class="spacer"></div>' +
      '<span class="muted-sm">' + (S.cam.on ? "鏡頭使用中" : "全螢幕 4:3 取景") + '</span></div>';
    h += '<div class="cam-native">';
    h += '<button type="button" class="cam-big" data-cam="opencam"><span class="cam-big-ico">📷</span>' +
      '<span class="cam-big-t">開啟相機</span>' +
      '<span class="cam-big-s">' + esc(targetNo(sh)) + ' · ' + esc(dotDate(S.date)) + ' · 4:3 · 1～5 倍變焦</span></button>';
    h += '<div class="cam-native-opt">';
    h += '<label class="chk"><input type="checkbox" data-cam="stamp"' + (S.stamp ? " checked" : "") + '> 壓日期</label>';
    h += '</div>';
    h += '<div class="muted-sm" style="margin-top:9px;line-height:1.7">' +
      '相機以全螢幕開啟：左上角 ✕ 關閉、右上角 📅 切換壓日期／⊞ 九宮格、下方快門拍照、' +
      '快門上方可拖曳滑桿或點 1×／2×／3×／5× 變焦（變焦會實際作用在拍出的照片上）、' +
      '點畫面上任何位置即以該點自動對焦（有對焦框動畫）。' +
      '<br>拍完後左下角會出現剛拍照片的縮圖與張數，點下去可看大圖確認（可放大、左右切換、保留／刪除重拍）；' +
      '長按左下角可開暫存區清單，可轉向、壓日期，確認後直接歸檔。' +
      '<br>輸出為 JPEG、4:3 裁切、含 EXIF 拍攝時間；壓日期時日期會在右下角水平書寫（橫拍不會倒著或側著）。</div>';
    h += '</div>';
    h += '</div>';

    /* ④ 暫存區（單張預覽） */
    var stgN = S.staging.length;
    var stgI = stgClamp();
    var stgIt = stgN ? S.staging[stgI] : null;
    h += '<div class="subcard"><div class="subcard-h"><div class="subcard-t">③ 暫存區</div><div class="spacer"></div>' +
      '<div class="badge sm">' + stgN + ' 張</div></div>';
    if (!stgN) {
      h += '<div class="tbl-empty boxed">暫存區是空的。按上方「開啟相機」拍照，拍完會先放在這裡，可轉向、壓日期，確認後再歸檔。</div>';
    } else {
      var srot = ((stgIt.rot || 0) % 360 + 360) % 360;
      h += '<div class="stg-single">';
      h += '<div class="stg-view"><img src="' + stgIt.dataUrl + '" alt="" style="transform:rotate(' + srot + 'deg)">' +
        (stgIt.stamp ? '<span class="stg-stamp">' + esc(dotDate(S.date)) + '</span>' : '') +
        '<span class="stg-rot">' + srot + '°</span></div>';
      h += '<div class="stg-nav">' +
        '<button type="button" class="btn sm" data-cam="sprev"' + (stgI <= 0 ? ' disabled' : '') + '>‹ 上一張</button>' +
        '<span class="stg-count"><b>' + (stgI + 1) + '</b> / ' + stgN + '</span>' +
        '<button type="button" class="btn sm" data-cam="snext"' + (stgI >= stgN - 1 ? ' disabled' : '') + '>下一張 ›</button>' +
        '</div>';
      h += '<div class="stg-meta">' + stgIt.w + '×' + stgIt.h +
        (stgIt.zoom && stgIt.zoom > 1 ? ' · ' + stgIt.zoom + '×' : '') +
        (stgIt.from === "cam" ? ' · 相機' : ' · 相簿') + '</div>';
      h += '<div class="stg-ctrl">' +
        '<button type="button" class="btn sm" data-cam="srot">↻ 轉 90°</button>' +
        '<button type="button" class="btn sm' + (stgIt.stamp ? ' primary' : '') + '" data-cam="ststamp">📅 壓日期</button>' +
        '<button type="button" class="btn sm" data-cam="sopen" data-id="' + esc(stgIt.id) + '">🔍 看大圖</button>' +
        '<button type="button" class="xbtn" data-cam="sdel" title="移除這一張">×</button>' +
        '</div>';
      h += '</div>';
      h += '<div class="btnrow" style="margin-top:10px">' +
        '<button type="button" class="btn ghost sm" data-cam="sclear">清空暫存區</button>' +
        '<button type="button" class="btn primary" data-cam="commit"' + (S.busy ? ' disabled' : '') + '>☁ 歸檔（' + stgN + ' 張）</button>' +
        '</div>';
    }
    h += '</div>';

    /* ④ 已歸檔 */
    h += '<div class="subcard"><div class="subcard-h"><div class="subcard-t">⑤ 已歸檔</div><div class="spacer"></div>' +
      '<div class="badge sm">' + dayList.length + ' 張 · ' + esc(dotDate(S.date)) + '</div></div>';
    if (!dayList.length) {
      h += '<div class="tbl-empty boxed">這個日期還沒有照片。</div>';
    } else {
      h += '<div class="cam-grid">';
      dayList.forEach(function (p) {
        h += '<div class="cam-item">';
        h += '<div class="cam-thumb" data-cam="open" data-id="' + esc(p.id) + '" style="cursor:zoom-in"><img src="' + p.dataUrl + '" alt="">' +
          '<span class="cam-idx">' + p.w + '×' + p.h + '</span></div>';
        h += '<div class="cam-name" title="' + esc(p.path) + '">' + esc(p.name) + '</div>';
        h += '<div class="cam-item-ctrl">';
        h += '<button type="button" class="btn sm" data-cam="open" data-id="' + esc(p.id) + '">🔍 看大圖</button>';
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

    if (act === "view") {
      S.view = t.getAttribute("data-view") || "cam";
      A().render();
      window.scrollTo({ top: 0, behavior: "smooth" });
      if (t.getAttribute("data-open")) setTimeout(openCam, 120);
      return;
    }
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
    if (act === "sprev") { stgGo(-1); return; }
    if (act === "snext") { stgGo(1); return; }
    if (act === "srot") { stgRot(); return; }
    if (act === "ststamp") { stgStamp(); return; }
    if (act === "sdel") { stgDel(); return; }
    if (act === "sclear") { stgClear(); return; }
    if (act === "sopen") {
      var si = -1;
      for (var k = 0; k < S.staging.length; k++) { if (S.staging[k].id === id) { si = k; break; } }
      if (si >= 0) openReview(si);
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
    if (act === "open") { openLightbox(id); return; }
    if (act === "dl") {
      var p = S.photos.filter(function (x) { return x.id === id; })[0];
      if (p) downloadOne(p);
      return;
    }
    if (act === "dlfolder") {
      downloadFolder(t.getAttribute("data-sheet"), t.getAttribute("data-date"));
      return;
    }
    if (act === "pdel") {
      var p2 = S.photos.filter(function (x) { return x.id === id; })[0];
      if (!p2) return;
      if (!confirm("確定刪除「" + p2.name + "」？\n（雲端照片會移到「_已刪除暫存」，不會永久刪除）")) return;
      if (window.V2DRIVE && window.V2DRIVE.trashFile && p2.driveId) {
        window.V2DRIVE.trashFile({ driveId: p2.driveId, name: p2.name }).catch(function () {});
      }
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

  function onFileChange() { }

  /* ---------- 對外 ---------- */
  window.CAM = {
    render: render,
    afterRender: afterRender,
    onClick: onClick,
    onChange: onChange,
    onFileChange: onFileChange,
    openCam: openCam,
    closeCam: closeCam,
    openReview: openReview,
    shoot: shoot,
    addFiles: addFiles,
    setZoom: setZoom,
    state: function () { return S; },
    stop: function () { closeCam(); },
    enter: function (sheetId) {
      var d = db();
      S.sheetId = sheetId || d.activeId || (d.sheets[0] && d.sheets[0].id) || null;
      S.recId = null;
      S.recNo = "";
      S.date = todayISO();
      S.staging = [];
      S.view = "cam";
      return openDB().then(function () { return dbAll(); })
        .then(function (rows) { S.photos = rows || []; })
        .catch(function (e) { S.photos = []; });
    },
    /* 由紀錄表的「📷 拍照」進入：直接歸檔到該筆編號的資料夾 */
    enterRecord: function (sheetId, recId) {
      var d = db();
      S.sheetId = sheetId || d.activeId || null;
      var sh = sheetById(S.sheetId);
      var rec = null;
      if (sh) {
        var rs = sh.records || [];
        for (var i = 0; i < rs.length; i++) if (rs[i].id === recId) { rec = rs[i]; break; }
      }
      S.recId = rec ? rec.id : null;
      S.recNo = rec ? String(rec.no || "").trim() : "";
      S.date = (rec && rec.date) ? rec.date : todayISO();
      S.staging = [];
      S.view = "cam";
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

  window.addEventListener("orientationchange", function () {
    setTimeout(function () {
      if (fsEl && fsEl.classList.contains("on")) { applyPreview(); syncOverlay(); }
    }, 250);
  });
  window.addEventListener("resize", function () {
    if (fsEl && fsEl.classList.contains("on")) { applyPreview(); syncOverlay(); }
  });
})();