/* robust.js — 查驗助手 v2 穩健性核心層
 * 1. 記憶體(OOM)：照片 base64 改存 IndexedDB，localStorage 只留 blobId；物件 URL 主動 revoke；上傳前壓縮
 * 2. 非同步競態：請求序號 + sheetId 守衛；進行中鎖定
 * 3. 弱網假成功：本機已儲存/雲端已同步；待同步佇列 + 重試 + 恢復連線自動補傳
 * 4. 資料結構改版：schemaVersion + 正規化補齊；算式除零/空值/非數字防呆
 * 5. 全域錯誤與誤關頁面：error/unhandledrejection 轉提示；beforeunload 提醒
 */
(function (global) {
  "use strict";

  var SCHEMA_VERSION = 6;
  var BLOB_DB = "v2blobs";
  var BLOB_STORE = "blobs";
  var BLOB_VER = 1;
  var _bdb = null;

  function isObj(o) { return o && typeof o === "object" && !Array.isArray(o); }
  function arr(o) { return Array.isArray(o) ? o : []; }
  function str(o) { return typeof o === "string" ? o : (o == null ? "" : String(o)); }
  function num(o) { var n = parseFloat(String(o == null ? "" : o).replace(/[,\s]/g, "")); return isFinite(n) ? n : NaN; }
  function clone(o) { try { return JSON.parse(JSON.stringify(o)); } catch (e) { return null; } }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function toast(m, k) {
    try { if (global.V2APP && global.V2APP.toast) global.V2APP.toast(m, k); } catch (e) {}
  }

  function openBlobDB() {
    return new Promise(function (res, rej) {
      if (_bdb) return res(_bdb);
      if (!global.indexedDB) return rej(new Error("此瀏覽器不支援 IndexedDB"));
      var r = indexedDB.open(BLOB_DB, BLOB_VER);
      r.onupgradeneeded = function (e) {
        var d = e.target.result;
        if (!d.objectStoreNames.contains(BLOB_STORE)) d.createObjectStore(BLOB_STORE, { keyPath: "id" });
      };
      r.onsuccess = function () { _bdb = r.result; res(_bdb); };
      r.onerror = function () { rej(r.error || new Error("IndexedDB 開啟失敗")); };
    });
  }
  function blobPut(rec) {
    return openBlobDB().then(function () {
      return new Promise(function (res, rej) {
        var q = _bdb.transaction(BLOB_STORE, "readwrite").objectStore(BLOB_STORE).put(rec);
        q.onsuccess = function () { res(rec); };
        q.onerror = function () { rej(q.error); };
      });
    });
  }
  function blobGet(id) {
    return openBlobDB().then(function () {
      return new Promise(function (res, rej) {
        var q = _bdb.transaction(BLOB_STORE, "readonly").objectStore(BLOB_STORE).get(id);
        q.onsuccess = function () { res(q.result || null); };
        q.onerror = function () { rej(q.error); };
      });
    });
  }
  function blobDel(id) {
    return openBlobDB().then(function () {
      return new Promise(function (res) {
        var q = _bdb.transaction(BLOB_STORE, "readwrite").objectStore(BLOB_STORE).delete(id);
        q.onsuccess = function () { res(true); };
        q.onerror = function () { res(false); };
      });
    });
  }

  var _urls = {};
  function objectUrlFor(blobId, dataUrl) {
    if (_urls[blobId]) return _urls[blobId];
    try {
      var blob = dataUrlToBlob(dataUrl);
      var u = URL.createObjectURL(blob);
      _urls[blobId] = u;
      return u;
    } catch (e) { return dataUrl || ""; }
  }
  function revokeUrl(blobId) {
    if (_urls[blobId]) { try { URL.revokeObjectURL(_urls[blobId]); } catch (e) {} delete _urls[blobId]; }
  }
  function revokeAll() {
    Object.keys(_urls).forEach(function (k) { try { URL.revokeObjectURL(_urls[k]); } catch (e) {} });
    _urls = {};
  }
  function dataUrlToBlob(dataUrl) {
    var p = String(dataUrl).split(",");
    var mime = (p[0].match(/:(.*?);/) || [])[1] || "image/jpeg";
    var bin = atob(p[1] || "");
    var u8 = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return new Blob([u8], { type: mime });
  }

  var MAX_EDGE = 2400;
  var MAX_EDGE_THUMB = 1200;
  function compressDataUrl(dataUrl, maxEdge, quality) {
    maxEdge = maxEdge || MAX_EDGE;
    quality = quality || 0.86;
    return new Promise(function (res) {
      if (!dataUrl || String(dataUrl).indexOf("data:") !== 0) return res({ dataUrl: dataUrl, w: 0, h: 0, compressed: false });
      var im = new Image();
      im.onload = function () {
        var w = im.naturalWidth || im.width, h = im.naturalHeight || im.height;
        var longEdge = Math.max(w, h);
        if (longEdge <= maxEdge) return res({ dataUrl: dataUrl, w: w, h: h, compressed: false });
        var scale = maxEdge / longEdge;
        var cw = Math.max(1, Math.round(w * scale)), ch = Math.max(1, Math.round(h * scale));
        var cv = document.createElement("canvas");
        cv.width = cw; cv.height = ch;
        var ctx = cv.getContext("2d");
        ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, cw, ch);
        ctx.drawImage(im, 0, 0, cw, ch);
        var out;
        try { out = cv.toDataURL("image/jpeg", quality); } catch (e) { return res({ dataUrl: dataUrl, w: w, h: h, compressed: false }); }
        res({ dataUrl: out, w: cw, h: ch, compressed: true });
      };
      im.onerror = function () { res({ dataUrl: dataUrl, w: 0, h: 0, compressed: false }); };
      im.src = dataUrl;
    });
  }

  function slimForStorage(db) {
    var out = clone(db);
    if (!out || !Array.isArray(out.sheets)) return out;
    var pending = [];
    out.sheets.forEach(function (sh) {
      arr(sh.photos).forEach(function (g) {
        if (g && typeof g === "object" && g.dataUrl && String(g.dataUrl).indexOf("data:") === 0) {
          if (!g.blobId) g.blobId = "b_" + uid();
          pending.push({ id: g.blobId, dataUrl: g.dataUrl, w: g.w || 0, h: g.h || 0, ext: g.ext || "jpeg" });
          g.dataUrl = "";
        }
        if (g && typeof g === "object" && g.name && g.dataUrl && String(g.dataUrl).indexOf("data:") === 0) {
          if (!g.blobId) g.blobId = "b_" + uid();
          pending.push({ id: g.blobId, dataUrl: g.dataUrl, w: g.w || 0, h: g.h || 0, ext: g.ext || "jpeg" });
          g.dataUrl = "";
        }
        arr(g.imgs).forEach(function (im) {
          if (!im || typeof im !== "object") return;
          if (im.dataUrl && String(im.dataUrl).indexOf("data:") === 0) {
            if (!im.blobId) im.blobId = "b_" + uid();
            pending.push({ id: im.blobId, dataUrl: im.dataUrl, w: im.w || 0, h: im.h || 0, ext: im.ext || "jpeg" });
            im.dataUrl = "";
          }
        });
      });
    });
    pending.forEach(function (p) {
      blobPut(p).catch(function () {});
    });
    return out;
  }

  function hydrateAll(db) {
    if (!db || !Array.isArray(db.sheets)) return Promise.resolve(0);
    var jobs = [];
    db.sheets.forEach(function (sh) {
      arr(sh.photos).forEach(function (g) {
        if (g && g.blobId && !g.dataUrl) {
          jobs.push(blobGet(g.blobId).then(function (rec) {
            if (rec && rec.dataUrl) { g.dataUrl = rec.dataUrl; return 1; }
            return 0;
          }).catch(function () { return 0; }));
        }
        arr(g.imgs).forEach(function (im) {
          if (im && im.blobId && !im.dataUrl) {
            jobs.push(blobGet(im.blobId).then(function (rec) {
              if (rec && rec.dataUrl) { im.dataUrl = rec.dataUrl; if (!im.w && rec.w) im.w = rec.w; if (!im.h && rec.h) im.h = rec.h; return 1; }
              return 0;
            }).catch(function () { return 0; }));
          }
        });
      });
    });
    if (!jobs.length) return Promise.resolve(0);
    return Promise.all(jobs).then(function (rs) { return rs.reduce(function (a, b) { return a + b; }, 0); });
  }

  function hydrateSheet(sh) {
    if (!sh) return Promise.resolve(sh);
    var jobs = [];
    arr(sh.photos).forEach(function (g) {
      arr(g.imgs).forEach(function (im) {
        if (im && im.blobId && !im.dataUrl) {
          jobs.push(blobGet(im.blobId).then(function (rec) { if (rec && rec.dataUrl) im.dataUrl = rec.dataUrl; }).catch(function () {}));
        }
      });
    });
    return Promise.all(jobs).then(function () { return sh; });
  }

  function imgSrc(im) {
    if (!im) return "";
    if (im.dataUrl) return im.dataUrl;
    if (im.blobId && _urls[im.blobId]) return _urls[im.blobId];
    return "";
  }
  function imgTag(im, cls, alt) {
    var src = imgSrc(im);
    var attr = im && im.blobId && !im.dataUrl ? ' data-blob="' + im.blobId + '"' : "";
    return '<img src="' + (src || "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7") + '"' +
      (cls ? ' class="' + cls + '"' : "") + attr + ' alt="' + (alt || "") + '">';
  }
  function fillBlobs(root) {
    root = root || document;
    var list = root.querySelectorAll("img[data-blob]");
    if (!list.length) return;
    Array.prototype.forEach.call(list, function (el) {
      var id = el.getAttribute("data-blob");
      if (!id || el.getAttribute("data-filled") === "1") return;
      blobGet(id).then(function (rec) {
        if (rec && rec.dataUrl) {
          el.src = objectUrlFor(id, rec.dataUrl);
          el.setAttribute("data-filled", "1");
        }
      }).catch(function () {});
    });
  }

  var _reqSeq = 0;
  var _activeReq = {};
  function newRequest(scope, sheetId) {
    _reqSeq++;
    _activeReq[scope] = { id: _reqSeq, sheetId: sheetId || "" };
    return _reqSeq;
  }
  function isCurrent(scope, reqId, sheetId) {
    var a = _activeReq[scope];
    if (!a) return false;
    if (a.id !== reqId) return false;
    if (sheetId != null && a.sheetId !== sheetId) return false;
    return true;
  }
  function cancelScope(scope) { delete _activeReq[scope]; }

  var _locks = {};
  function lock(key) { if (_locks[key]) return false; _locks[key] = true; return true; }
  function unlock(key) { delete _locks[key]; }
  function isLocked(key) { return !!_locks[key]; }

  var SYNC_KEY = "v2-sync-queue-v1";
  function loadQueue() {
    try { var r = localStorage.getItem(SYNC_KEY); return r ? (JSON.parse(r) || []) : []; } catch (e) { return []; }
  }
  function saveQueue(q) {
    try { localStorage.setItem(SYNC_KEY, JSON.stringify(q || [])); } catch (e) {}
  }
  /* SPEC-20261218a 規格四-3：唯一 taskId 去重 + 重試退避上限 */
  var MAX_ATTEMPTS = 5;
  function taskIdOf(item) {
    if (!item) return "";
    if (item.taskId) return String(item.taskId);
    return [item.kind || "photo", item.sheetId || "", item.no || "", item.name || item.id || ""].join("|");
  }
  function enqueue(item) {
    if (!item) return loadQueue().length;
    var q = loadQueue();
    var tid = taskIdOf(item);
    item.taskId = tid;
    if (typeof item.attempts !== "number") item.attempts = 0;
    if (typeof item.nextAt !== "number") item.nextAt = 0;
    var hit = q.filter(function (x) { return taskIdOf(x) === tid; })[0];
    if (hit) {
      /* 同一任務已在佇列：不重複寫入，只更新時間戳 */
      hit.ts = item.ts || hit.ts;
      saveQueue(q);
      updateSyncBadge();
      return q.length;
    }
    q.push(item);
    saveQueue(q);
    updateSyncBadge();
    return q.length;
  }
  function markAttempt(taskId) {
    var q = loadQueue(), hit = null;
    q.forEach(function (x) { if (taskIdOf(x) === taskId) hit = x; });
    if (!hit) return null;
    hit.attempts = (hit.attempts || 0) + 1;
    /* 退避：2s, 4s, 8s, 16s, 32s（上限 60s） */
    var wait = Math.min(60000, 2000 * Math.pow(2, hit.attempts - 1));
    hit.nextAt = Date.now() + wait;
    if (hit.attempts >= MAX_ATTEMPTS) hit.giveUp = true;
    saveQueue(q);
    updateSyncBadge();
    return hit;
  }
  function dueQueue(now) {
    now = now || Date.now();
    return loadQueue().filter(function (x) { return !x.giveUp && (!x.nextAt || x.nextAt <= now); });
  }
  function dequeue(key) {
    var q = loadQueue().filter(function (x) { return (x.id || x.fileId || x.name) !== key && taskIdOf(x) !== key; });
    saveQueue(q);
    updateSyncBadge();
    return q.length;
  }
  function queueSize() { return loadQueue().length; }

  function updateSyncBadge() {
    var el = document.getElementById("cloudBadge");
    if (!el) return;
    var n = queueSize();
    var online = navigator.onLine !== false;
    if (!online) {
      el.textContent = "⚠ 離線（本機暫存" + (n ? " · " + n + " 待同步" : "") + "）";
      el.className = "cloud-badge off";
    } else if (n > 0) {
      el.textContent = "☁ 已連線 · " + n + " 筆待同步";
      el.className = "cloud-badge warn";
    } else {
      el.textContent = "☁ 已連線雲端";
      el.className = "cloud-badge on";
    }
  }

  function normDB(db) {
    if (!isObj(db)) db = {};
    if (!Array.isArray(db.sheets)) db.sheets = [];
    if (!isObj(db.people)) db.people = { insp: [], sup: [] };
    if (!Array.isArray(db.people.insp)) db.people.insp = [];
    if (!Array.isArray(db.people.sup)) db.people.sup = [];
    if (!Array.isArray(db.zones)) db.zones = [];
    if (!Array.isArray(db.nos)) db.nos = [];
    if (["sheet", "forms", "info", "cam"].indexOf(db.page) < 0) db.page = "sheet";
    if (!isObj(db.infoQuery)) db.infoQuery = { mode: "date", kw: "", day: "", show: { rec: true, data: true, mat: true } };
    if (!isObj(db.infoQuery.show)) db.infoQuery.show = { rec: true, data: true, mat: true };
    ["rec", "data", "mat"].forEach(function (k) { if (typeof db.infoQuery.show[k] !== "boolean") db.infoQuery.show[k] = true; });
    db.sheets.forEach(normSheet);
    if (db.schemaVersion !== SCHEMA_VERSION) db.schemaVersion = SCHEMA_VERSION;
    return db;
  }
  function normSheet(sh) {
    if (!isObj(sh)) return sh;
    if (!sh.id) sh.id = uid();
    if (typeof sh.title !== "string") sh.title = "未命名查驗記錄表";
    if (typeof sh.locked !== "boolean") sh.locked = true;
    if (!Array.isArray(sh.dataCols)) sh.dataCols = [];
    if (!Array.isArray(sh.mats)) sh.mats = [];
    if (!Array.isArray(sh.photos)) sh.photos = [];
    if (!Array.isArray(sh.records)) sh.records = [];
    if (!isObj(sh.project)) sh.project = { name: "", item: "", contract: "", contractNo: "", contractText: "" };
    ["name", "item", "contract", "contractNo", "contractText"].forEach(function (k) {
      if (typeof sh.project[k] !== "string") sh.project[k] = str(sh.project[k]);
    });
    if (typeof sh.sheetId !== "string") sh.sheetId = str(sh.sheetId);
    /* ---- SPEC-20261218a 規格二：SheetHeader 擴充（只補不刪） ---- */
    if (!isObj(sh.header)) sh.header = {};
    var H = sh.header;
    if (typeof H.status !== "string" || ["draft", "notified", "inspecting", "locked"].indexOf(H.status) < 0) H.status = "draft";
    if (typeof H.formCode !== "string" || !H.formCode) H.formCode = "F-24-19";
    ["officialNo", "scheduledTime", "unlockedAt", "workItemShort", "workItemFull", "ownerOrg", "pcmOrg", "supervisorOrg", "contractor", "siteManager", "projectName", "applyDate"].forEach(function (k) {
      if (typeof H[k] !== "string") H[k] = str(H[k]);
    });
    if (typeof H.schemaVersion !== "number") H.schemaVersion = 1;
    sh.records.forEach(function (r) {
      if (!isObj(r)) return;
      try {
        if (!r.id) r.id = uid();
        ["date", "insp", "sup", "no", "applyDate", "zone", "inspectTime", "overallResult"].forEach(function (k) { if (typeof r[k] !== "string") r[k] = str(r[k]); });
        if (!isObj(r.vals) || Array.isArray(r.vals)) r.vals = {};
        /* inspectors：字串 → 陣列（舊值 split），並與 insp/sup 保持同步 */
        if (!Array.isArray(r.inspectors)) {
          if (typeof r.inspectors === "string" && r.inspectors) r.inspectors = r.inspectors.split(/[、,，]/).map(function (s) { return String(s).trim(); }).filter(Boolean);
          else r.inspectors = [];
        }
        if (!r.inspectors.length) {
          [r.insp, r.sup].forEach(function (s) { if (s && r.inspectors.indexOf(s) < 0) r.inspectors.push(s); });
        }
        if (!Array.isArray(r.dimensions)) r.dimensions = [];
        r.dimensions.forEach(function (d) {
          if (!isObj(d)) return;
          ["item", "spec", "actual"].forEach(function (k) { if (typeof d[k] !== "string") d[k] = str(d[k]); });
          if (typeof d.pass !== "boolean" && d.pass !== null) d.pass = null;
          if (!isObj(d.rule)) d.rule = null;
        });
        if (typeof r.overallManual !== "boolean") r.overallManual = false;
        if (!Array.isArray(r.photos)) r.photos = [];
        r.photos.forEach(function (p) {
          if (!isObj(p)) return;
          ["photoId", "fileName", "drivePath", "takenDate", "caption"].forEach(function (k) { if (typeof p[k] !== "string") p[k] = str(p[k]); });
          if (typeof p.usedInRow !== "number" && p.usedInRow !== null) p.usedInRow = null;
        });
      } catch (e) { /* 單筆失敗只補預設值，不中斷整張表 */ }
    });
    sh.dataCols.forEach(function (c) {
      if (!isObj(c)) return;
      if (!c.id) c.id = uid();
      if (typeof c.std !== "string") c.std = str(c.std);
      if (typeof c.tmpl !== "string" || !c.tmpl) c.tmpl = "{}";
      if (typeof c.calc !== "string") c.calc = "";
    });
    sh.mats.forEach(function (m) {
      if (!isObj(m)) return;
      if (!m.id) m.id = uid();
      if (typeof m.name !== "string") m.name = "";
      if (typeof m.unit !== "string") m.unit = "";
      if (typeof m.zone !== "string") m.zone = "";
      if (!Array.isArray(m.entries)) m.entries = [];
      m.entries.forEach(function (e) { if (isObj(e)) { if (!e.id) e.id = uid(); if (typeof e.v !== "string") e.v = str(e.v); } });
    });
    sh.photos.forEach(function (g) {
      if (!isObj(g)) return;
      if (!g.id) g.id = uid();
      ["place", "item", "date", "note"].forEach(function (k) { if (typeof g[k] !== "string") g[k] = str(g[k]); });
      if (!Array.isArray(g.imgs)) g.imgs = [];
      g.imgs.forEach(function (im) { if (isObj(im)) { if (typeof im.dataUrl !== "string") im.dataUrl = str(im.dataUrl); } });
    });
    return sh;
  }

  function safeCalc(fn) {
    try {
      var r = fn();
      if (r == null) return { na: 1 };
      if (typeof r === "number") {
        if (!isFinite(r)) return { err: "除以零" };
        return { v: Math.round(r * 1000) / 1000 };
      }
      return r;
    } catch (e) {
      return { err: "無法計算" };
    }
  }

  var _errCount = 0;
  function installErrorHandlers() {
    global.addEventListener("error", function (ev) {
      if (ev && ev.target && ev.target.tagName === "IMG") return;
      _errCount++;
      var msg = ev && ev.message ? ev.message : "未知錯誤";
      if (_errCount <= 3) toast("⚠ 發生錯誤，已略過：" + String(msg).slice(0, 60), "bad");
      try { console.warn("[V2ROBUST] error:", msg, ev && ev.filename, ev && ev.lineno); } catch (e) {}
    }, true);
    global.addEventListener("unhandledrejection", function (ev) {
      _errCount++;
      var r = ev && ev.reason;
      var msg = r && r.message ? r.message : String(r || "未知");
      if (_errCount <= 3) toast("⚠ 背景作業失敗：" + String(msg).slice(0, 60), "bad");
      try { console.warn("[V2ROBUST] rejection:", msg); } catch (e) {}
      if (ev && ev.preventDefault) ev.preventDefault();
    });
  }

  var _dirty = {};
  function addDirty(k) { _dirty[k] = true; }
  function clearDirty(k) { delete _dirty[k]; }
  function isDirty() { return Object.keys(_dirty).length > 0 || queueSize() > 0; }
  function installUnloadGuard() {
    global.addEventListener("beforeunload", function (ev) {
      if (!isDirty()) return;
      var msg = "尚有未同步或暫存的變更，確定要離開嗎？";
      ev.preventDefault();
      ev.returnValue = msg;
      return msg;
    });
  }

  var _retryFn = null;
  function setRetryHandler(fn) { _retryFn = fn; }
  function installOnlineWatcher() {
    global.addEventListener("online", function () {
      updateSyncBadge();
      toast("☁ 已恢復連線，開始補傳待同步資料…");
      if (typeof _retryFn === "function") { try { _retryFn(); } catch (e) {} }
    });
    global.addEventListener("offline", function () {
      updateSyncBadge();
      toast("⚠ 目前離線，資料會先存本機，恢復連線後自動補傳", "bad");
    });
  }

  function boot() {
    installErrorHandlers();
    installUnloadGuard();
    installOnlineWatcher();
    updateSyncBadge();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();

  /* ============================================================
     V2DATA：統一存取器（規格二 R4 緩解）
     ============================================================ */
  function inspectorsOf(rec) {
    if (!rec) return [];
    if (Array.isArray(rec.inspectors)) return rec.inspectors.slice();
    if (typeof rec.inspectors === "string" && rec.inspectors) {
      return rec.inspectors.split(/[、,，]/).map(function (s) { return String(s).trim(); }).filter(Boolean);
    }
    var out = [];
    [rec.insp, rec.sup].forEach(function (s) { if (s && out.indexOf(s) < 0) out.push(s); });
    return out;
  }
  function overallOf(rec) {
    if (!rec) return null;
    if (rec.overallManual && rec.overallResult) return rec.overallResult;
    var dims = Array.isArray(rec.dimensions) ? rec.dimensions : [];
    if (!dims.length) return rec.overallResult || null;
    var anyFail = false, anyNull = false;
    dims.forEach(function (d) {
      if (!d) return;
      if (d.pass === false) anyFail = true;
      else if (d.pass !== true) anyNull = true;
    });
    if (anyFail) return "不合格";
    if (anyNull) return "待複查";
    return "合格";
  }
  function statusOf(sh) {
    var h = (sh && sh.header) || {};
    return h.status || "draft";
  }
  global.V2DATA = {
    inspectors: inspectorsOf,
    overall: overallOf,
    status: statusOf,
    STATUS_LABEL: { draft: "草稿", notified: "已報驗", inspecting: "查驗中", locked: "已核章歸檔" }
  };

  global.V2ROBUST = {
    SCHEMA_VERSION: SCHEMA_VERSION,
    blobPut: blobPut, blobGet: blobGet, blobDel: blobDel,
    slimForStorage: slimForStorage, hydrateAll: hydrateAll, hydrateSheet: hydrateSheet,
    imgSrc: imgSrc, imgTag: imgTag, fillBlobs: fillBlobs,
    objectUrlFor: objectUrlFor, revokeUrl: revokeUrl, revokeAll: revokeAll,
    compressDataUrl: compressDataUrl, MAX_EDGE: MAX_EDGE, MAX_EDGE_THUMB: MAX_EDGE_THUMB,
    newRequest: newRequest, isCurrent: isCurrent, cancelScope: cancelScope,
    lock: lock, unlock: unlock, isLocked: isLocked,
    enqueue: enqueue, dequeue: dequeue, queueSize: queueSize, updateSyncBadge: updateSyncBadge,
    taskIdOf: taskIdOf, markAttempt: markAttempt, dueQueue: dueQueue, MAX_ATTEMPTS: MAX_ATTEMPTS,
    setRetryHandler: setRetryHandler,
    normDB: normDB, normSheet: normSheet, safeCalc: safeCalc,
    addDirty: addDirty, clearDirty: clearDirty, isDirty: isDirty,
    isObj: isObj, arr: arr, str: str, num: num, clone: clone, uid: uid
  };
})(typeof window !== "undefined" ? window : this);
