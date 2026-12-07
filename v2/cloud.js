/* ============================================================
   查驗助手 v2 — 雲端後端（Supabase）
   ------------------------------------------------------------
   1. 紀錄表資料：public.v2_state（key/value jsonb），與 localStorage 雙寫。
      本機是快取，雲端是正本；離線時照常可用，恢復連線自動補推。
   2. 照片：public.v2_photos（中繼資料）＋ Storage bucket「v2-photos」（檔案本體）。
      歸檔時上傳雲端，本機 IndexedDB 仍保留一份，離線可看。
   3. 衝突處理：以 updated_at 為準（last-write-wins），
      但照片清單採「聯集」合併，避免兩台裝置互相覆蓋掉照片。
   ============================================================ */
(function () {
  "use strict";

  var URL_BASE = "https://ohwrzcrmdmqnxbxjfuus.supabase.co";
  var ANON = "sb_publishable_QRBZ59wj7F4iTJTCraJzHQ_SvL8AbMv";
  var BUCKET = "v2-photos";
  var STATE_TABLE = "v2_state";
  var PHOTO_TABLE = "v2_photos";
  var STATE_KEY = "v2-sheets-v1";
  var META_KEY = "v2-cloud-meta-v1";

  var info = {
    ready: false, online: true, lastError: "",
    lastPull: "", lastPush: "", pending: 0, photos: 0
  };
  var listeners = [];

  function emit(evt, d) {
    for (var i = 0; i < listeners.length; i++) {
      try { listeners[i](evt, d); } catch (e) {}
    }
    try {
      window.dispatchEvent(new CustomEvent("v2cloud", { detail: { evt: evt, info: info } }));
    } catch (e) {}
  }

  /* ---------- HTTP ---------- */
  function headers(extra) {
    var h = {
      apikey: ANON,
      Authorization: "Bearer " + ANON,
      "Content-Type": "application/json"
    };
    if (extra) for (var k in extra) if (extra.hasOwnProperty(k)) h[k] = extra[k];
    return h;
  }
  function req(path, opt) {
    opt = opt || {};
    var o = { method: opt.method || "GET", headers: headers(opt.headers), cache: "no-store" };
    if (opt.body !== undefined) o.body = JSON.stringify(opt.body);
    return fetch(URL_BASE + path, o).then(function (r) {
      if (r.status === 204) return null;
      return r.text().then(function (t) {
        if (!r.ok) throw new Error("HTTP " + r.status + " " + String(t || "").slice(0, 200));
        if (!t) return null;
        try { return JSON.parse(t); } catch (e) { return t; }
      });
    });
  }

  /* ---------- 本機 meta（記錄每把 key 的本機修改時間） ---------- */
  function readMeta() {
    try {
      var raw = localStorage.getItem(META_KEY);
      var d = raw ? JSON.parse(raw) : null;
      return d && typeof d === "object" ? d : {};
    } catch (e) { return {}; }
  }
  function writeMeta(m) {
    try { localStorage.setItem(META_KEY, JSON.stringify(m)); } catch (e) {}
  }
  function touch(key) {
    var m = readMeta();
    m[key] = new Date().toISOString();
    writeMeta(m);
  }

  /* ---------- 狀態：拉取 ---------- */
  function pullState() {
    return req("/rest/v1/" + STATE_TABLE + "?select=key,value,updated_at&key=eq." +
      encodeURIComponent(STATE_KEY)).then(function (rows) {
      var row = rows && rows[0];
      info.ready = true; info.online = true; info.lastError = "";
      info.lastPull = new Date().toISOString();
      if (!row) { emit("pull", { changed: false, empty: true }); return { changed: false }; }

      var cloudVal = row.value;
      var cloudAt = String(row.updated_at || "");
      var localRaw = null;
      try { localRaw = localStorage.getItem(STATE_KEY); } catch (e) {}
      var localAt = readMeta()[STATE_KEY] || "";

      // 本機較新 → 推上去；雲端較新或本機沒有 → 拉下來
      if (localRaw && localAt && cloudAt && localAt > cloudAt) {
        emit("pull", { changed: false, localNewer: true });
        return pushState();
      }
      var cloudStr = typeof cloudVal === "string" ? cloudVal : JSON.stringify(cloudVal);
      if (localRaw === cloudStr) { emit("pull", { changed: false }); return { changed: false }; }

      try { localStorage.setItem(STATE_KEY, cloudStr); } catch (e) {}
      var m = readMeta(); m[STATE_KEY] = cloudAt; writeMeta(m);
      emit("pull", { changed: true });
      return { changed: true };
    }).catch(function (e) {
      info.online = false; info.lastError = String(e && e.message || e);
      emit("error", { where: "pullState", message: info.lastError });
      return { changed: false, error: info.lastError };
    });
  }

  /* ---------- 狀態：推送 ---------- */
  function pushState() {
    var raw = null;
    try { raw = localStorage.getItem(STATE_KEY); } catch (e) {}
    if (raw == null) return Promise.resolve(0);
    var val;
    try { val = JSON.parse(raw); } catch (e) { return Promise.resolve(0); }
    info.pending++;
    return req("/rest/v1/" + STATE_TABLE + "?on_conflict=key", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: [{ key: STATE_KEY, value: val, updated_at: new Date().toISOString() }]
    }).then(function () {
      info.pending = Math.max(0, info.pending - 1);
      info.online = true; info.lastError = "";
      info.lastPush = new Date().toISOString();
      var m = readMeta(); m[STATE_KEY] = info.lastPush; writeMeta(m);
      emit("push", { count: 1 });
      return 1;
    }).catch(function (e) {
      info.pending = Math.max(0, info.pending - 1);
      info.online = false; info.lastError = String(e && e.message || e);
      emit("error", { where: "pushState", message: info.lastError });
      return 0;
    });
  }

  /* ---------- 照片：上傳 ---------- */
  function dataUrlToBlob(dataUrl) {
    var p = String(dataUrl).split(",");
    var mime = (p[0].match(/:(.*?);/) || [])[1] || "image/jpeg";
    var bin = atob(p[1] || "");
    var len = bin.length, u8 = new Uint8Array(len);
    for (var i = 0; i < len; i++) u8[i] = bin.charCodeAt(i);
    return new Blob([u8], { type: mime });
  }

  function uploadPhoto(rec) {
    if (!rec || !rec.dataUrl) return Promise.resolve(null);
    var objPath = String(rec.sheetNo || "unknown") + "/" + String(rec.date || "nodate") + "/" + String(rec.name || (rec.id + ".jpg"));
    var blob;
    try { blob = dataUrlToBlob(rec.dataUrl); } catch (e) { return Promise.resolve(null); }

    return fetch(URL_BASE + "/storage/v1/object/" + BUCKET + "/" + objPath, {
      method: "POST",
      headers: {
        apikey: ANON,
        Authorization: "Bearer " + ANON,
        "Content-Type": blob.type || "image/jpeg",
        "x-upsert": "true",
        "cache-control": "3600"
      },
      body: blob
    }).then(function (r) {
      if (!r.ok) return r.text().then(function (t) { throw new Error("storage " + r.status + " " + String(t).slice(0, 160)); });
      return r.json().catch(function () { return {}; });
    }).then(function () {
      var row = {
        id: rec.id, sheet_id: rec.sheetId || null, sheet_no: rec.sheetNo || null,
        shot_date: rec.date || null, name: rec.name || null, path: rec.path || null,
        w: rec.w || null, h: rec.h || null,
        stamped: !!rec.stamped, rot: rec.rot || 0, zoom: rec.zoom || 1,
        storage_path: objPath, bytes: blob.size
      };
      return req("/rest/v1/" + PHOTO_TABLE + "?on_conflict=id", {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
        body: [row]
      }).then(function () { info.photos++; return objPath; });
    }).catch(function (e) {
      info.lastError = String(e && e.message || e);
      emit("error", { where: "uploadPhoto", message: info.lastError });
      return null;
    });
  }

  function uploadMany(recs) {
    var arr = (recs || []).slice();
    if (!arr.length) return Promise.resolve(0);
    var done = 0;
    // 循序上傳，避免手機記憶體爆掉
    return arr.reduce(function (p, rec) {
      return p.then(function () {
        return uploadPhoto(rec).then(function (r) { if (r) done++; });
      });
    }, Promise.resolve()).then(function () { return done; });
  }

  /* ---------- 照片：拉取清單 ---------- */
  function pullPhotos() {
    return req("/rest/v1/" + PHOTO_TABLE + "?select=*&order=created_at.asc").then(function (rows) {
      var list = rows || [];
      info.photos = list.length;
      emit("photos", { count: list.length });
      return list;
    }).catch(function (e) {
      info.lastError = String(e && e.message || e);
      return [];
    });
  }

  function publicUrl(storagePath) {
    if (!storagePath) return "";
    return URL_BASE + "/storage/v1/object/public/" + BUCKET + "/" + storagePath;
  }

  /* ---------- 刪除 ---------- */
  function deletePhoto(id, storagePath) {
    var jobs = [];
    if (storagePath) {
      jobs.push(fetch(URL_BASE + "/storage/v1/object/" + BUCKET + "/" + storagePath, {
        method: "DELETE",
        headers: { apikey: ANON, Authorization: "Bearer " + ANON }
      }).catch(function () {}));
    }
    jobs.push(req("/rest/v1/" + PHOTO_TABLE + "?id=eq." + encodeURIComponent(id), { method: "DELETE" }).catch(function () {}));
    return Promise.all(jobs);
  }

  /* ---------- 攔截 localStorage.setItem，自動推雲端 ---------- */
  var pushTimer = null;
  function hookStorage() {
    var proto;
    try { proto = window.Storage && window.Storage.prototype; } catch (e) { proto = null; }
    if (!proto || proto.__v2cloudHooked) return;
    proto.__v2cloudHooked = true;
    var orig = proto.setItem;
    proto.setItem = function (k, v) {
      var r = orig.call(this, k, v);
      try {
        if (String(k) === STATE_KEY) {
          touch(STATE_KEY);
          if (pushTimer) clearTimeout(pushTimer);
          pushTimer = setTimeout(function () { pushTimer = null; pushState(); }, 500);
        }
      } catch (e) {}
      return r;
    };
  }

  /* ---------- 初始化 ---------- */
  var started = false;
  function init() {
    if (started) return Promise.resolve(info);
    started = true;
    hookStorage();
    return pullState().then(function () {
      info.ready = true;
      emit("ready", info);
      return info;
    });
  }

  function syncNow() {
    return pullState().then(function () { return pullPhotos(); }).then(function (p) {
      emit("synced", info);
      return { info: info, photos: p };
    });
  }

  function start() {
    init();
    setInterval(function () {
      if (document.hidden) return;
      pullState();
    }, 20000);
    try {
      window.addEventListener("online", function () { pullState(); });
      window.addEventListener("focus", function () { if (!document.hidden) pullState(); });
      document.addEventListener("visibilitychange", function () { if (!document.hidden) pullState(); });
    } catch (e) {}
  }

  window.V2CLOUD = {
    init: init, start: start, syncNow: syncNow,
    pullState: pullState, pushState: pushState,
    pullPhotos: pullPhotos, uploadPhoto: uploadPhoto, uploadMany: uploadMany,
    deletePhoto: deletePhoto, publicUrl: publicUrl,
    info: function () { return info; },
    onChange: function (fn) { if (typeof fn === "function") listeners.push(fn); },
    STATE_KEY: STATE_KEY, BUCKET: BUCKET, URL: URL_BASE
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start);
  } else {
    start();
  }
})();
