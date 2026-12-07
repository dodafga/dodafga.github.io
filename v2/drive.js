/* v2/drive.js — V2 的 Google Drive 存檔層
 * ------------------------------------------------------------------
 * 路徑規則（2026-12-07 起）：
 *   查驗助手 / V2 / <日期 YYYY-MM-DD> / <檔名>.jpg
 *
 * 之前 V2 的照片只存在瀏覽器 IndexedDB + Supabase Storage，
 * 沒有寫進 Google Drive。這一層補上 Drive 寫入，
 * 並刻意與原版（查驗助手 / 原版 / 日期）分開存放。
 *
 * 依賴：assets/gdrive.js、assets/gdrive-token.js、assets/gdrive-photo.js
 * ------------------------------------------------------------------ */
(function (global) {
  "use strict";

  /* 「查驗助手」資料夾 ID —— 由 assets/gdrive-photo.js 的 setParentId 指定父層，
     再以空字串 PHOTO_ROOT 讓日期資料夾直接掛在 V2 底下。 */
  var APP_ROOT_ID = "1Yo206w458erPjzUeerM5HKD0i4LudG3N"; // 查驗助手
  var V2_FOLDER = "V2";
  var PHOTO = null;
  var ready = false;
  var connecting = null;

  function mod() {
    if (PHOTO) return PHOTO;
    PHOTO = global.GDrivePhoto || null;
    return PHOTO;
  }

  function configure() {
    var P = mod();
    if (!P) return false;
    if (P.setParentRoot) P.setParentRoot("查驗助手");
    if (P.setPhotoRoot) P.setPhotoRoot(V2_FOLDER); // 查驗助手 / V2
    if (P.setParentId) P.setParentId(APP_ROOT_ID);
    return true;
  }

  /* 靜默連線：直接向 Supabase Edge Function 換短效 token，不跳授權視窗 */
  function connect() {
    if (connecting) return connecting;
    if (!configure()) return Promise.reject(new Error("Drive 模組未載入"));
    var G = global.GDrive;
    if (!G) return Promise.reject(new Error("Drive 模組未載入"));
    var fn = G.silentConnect || G.connect;
    if (typeof fn !== "function") return Promise.reject(new Error("Drive 模組不支援連線"));
    connecting = fn.call(G)
      .then(function () { ready = true; return true; })
      .catch(function (e) { connecting = null; throw e; });
    return connecting;
  }

  function isReady() { return ready; }

  function dataUrlToBlob(dataUrl) {
    var p = String(dataUrl).split(",");
    var mime = (p[0].match(/:(.*?);/) || [])[1] || "image/jpeg";
    var bin = atob(p[1] || "");
    var u8 = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return new Blob([u8], { type: mime });
  }

  /* 上傳一張；rec = { date, name, dataUrl } */
  function uploadOne(rec) {
    var P = mod();
    if (!P || !rec || !rec.dataUrl) return Promise.resolve(null);
    return connect().then(function () {
      return P.uploadPhoto({
        blob: dataUrlToBlob(rec.dataUrl),
        filename: rec.name || (rec.id + ".jpg"),
        mime: "image/jpeg",
        date: rec.date
      });
    });
  }

  /* 循序上傳，避免手機記憶體爆掉 */
  function uploadMany(recs) {
    var arr = (recs || []).slice();
    if (!arr.length) return Promise.resolve(0);
    var done = 0;
    return arr.reduce(function (p, rec) {
      return p.then(function () {
        return uploadOne(rec).then(function (r) { if (r) done++; }).catch(function () {});
      });
    }, Promise.resolve()).then(function () { return done; });
  }

  global.V2DRIVE = {
    connect: connect,
    isReady: isReady,
    uploadOne: uploadOne,
    uploadMany: uploadMany,
    folder: V2_FOLDER,
    rootId: APP_ROOT_ID,
    pathLabel: "查驗助手 / " + V2_FOLDER
  };
})(typeof window !== "undefined" ? window : this);
