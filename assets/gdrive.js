/* assets/gdrive.js — Google Drive 存取層
 * ------------------------------------------------------------------
 * 修正重點（本次）：
 *   舊版用 Google Identity Services 的「前端 token client」
 *   （initTokenClient + requestAccessToken），在純靜態網站上：
 *     - access token 只有 60 分鐘，且 Google 不發 refresh token 給純前端；
 *     - 非靜默路徑還帶 prompt:"consent"，等於每次都強制跳同意畫面。
 *   結果：使用者每次進來都被要求重新授權。
 *
 *   新版把「取得 access token」交給 window.GDriveToken
 *   （assets/gdrive-token.js，向 Supabase Edge Function 換取），
 *   refresh token 只存在伺服器端，前端完全靜默、永不開彈窗。
 *
 *   對外 API 與舊版完全一致，其他模組不需修改。
 * ------------------------------------------------------------------ */
!function (e) {
  "use strict";

  var t = e.Core || null;
  var n = "inspection-gdrive-clientid";
  var r = "inspection-gdrive-fileid";
  var o = "inspection-gdrive-lastsync";
  var i = "inspection-gdrive-token";
  var c = "inspection-gdrive-signedout";
  var a = "\u71df\u5efa\u67e5\u9a57\u8cc7\u6599";
  var s = "inspection-data.json";
  var d = "https://www.googleapis.com/auth/drive.file";
  var u = "https://accounts.google.com/gsi/client";
  var l = "https://www.googleapis.com/upload/drive/v3/files";
  var f = "401815954786-jn3vqu7riudvpcmvirl17rhsa4tp0mgp.apps.googleusercontent.com";
  var g = (t && t.LIMITS.RETRY_TIMES) || 2;
  var p = (t && t.LIMITS.RETRY_DELAY) || 600;

  var m = { state: "idle", message: "", lastSync: "", email: "" };
  var h = [];
  var v = null;
  var b = "";
  var y = null;
  var E = 0;
  var I = null;

  var T = (t && t.store) ? t.store : {
    get: function (k, dflt) { try { var z = localStorage.getItem(k); return null == z ? (dflt || "") : z; } catch (err) { return dflt || ""; } },
    set: function (k, val) { try { return localStorage.setItem(k, val), !0; } catch (err) { return !1; } },
    remove: function (k) { try { return localStorage.removeItem(k), !0; } catch (err) { return !1; } }
  };

  function S() { for (var x = 0; x < h.length; x++) { try { h[x](m); } catch (err) {} } }
  function x(state, msg) {
    if (m.state === state && (void 0 === msg || msg === m.message)) return;
    m.state = state;
    if (void 0 !== msg) m.message = msg;
    S();
  }
  function C(fn) { if ("function" == typeof fn) { if (h.indexOf(fn) < 0) h.push(fn); try { fn(m); } catch (err) {} } }

  function D() { if (T.get(n, "") !== f) T.set(n, f); return f; }
  function N() { return "1" === T.get(c, ""); }
  function _(on) { on ? T.set(c, "1") : T.remove(c); }

  function L() {
    E = 0; y = null; T.remove(i);
    if (e.GDriveToken && e.GDriveToken.disconnect) { try { e.GDriveToken.disconnect(); } catch (err) {} }
  }

  function k() { return !!(e.GDriveToken && e.GDriveToken.hasToken()); }
  function O() { return k(); }
  function A() { return k(); }

  function P(email) {
    m.email = email || "";
    if (m.email) { var raw = T.get(i, ""); if (raw) { try { var j = JSON.parse(raw); j.email = m.email; T.set(i, JSON.stringify(j)); } catch (err) {} } }
  }
  function j() { return T.get(o, ""); }

  function F() {
    return I || (I = new Promise(function (res, rej) {
      if (e.google && e.google.accounts && e.google.accounts.oauth2) return res();
      var ex = document.querySelector('script[src="' + u + '"]');
      if (ex) return ex.addEventListener("load", function () { e.google && e.google.accounts && e.google.accounts.oauth2 ? res() : (I = null, rej(new Error("Google \u767b\u5165\u670d\u52d9\u8f09\u5165\u4e0d\u5b8c\u6574"))); }), void ex.addEventListener("error", function () { I = null; rej(new Error("\u7121\u6cd5\u8f09\u5165 Google \u767b\u5165\u670d\u52d9")); });
      var sc = document.createElement("script");
      sc.src = u; sc.async = !0; sc.defer = !0;
      sc.onload = function () { e.google && e.google.accounts && e.google.accounts.oauth2 ? res() : (I = null, rej(new Error("Google \u767b\u5165\u670d\u52d9\u8f09\u5165\u4e0d\u5b8c\u6574"))); };
      sc.onerror = function () { I = null; rej(new Error("\u7121\u6cd5\u8f09\u5165 Google \u767b\u5165\u670d\u52d9")); };
      document.head.appendChild(sc);
    }));
  }

  /* 動態載入 gdrive-token.js（若頁面未預先掛載）。
     路徑由本檔自己的 script src 推導，任何子目錄頁面都適用。 */
  var TOK_LOADING = null;
  function loadTokenModule() {
    if (e.GDriveToken && e.GDriveToken.getToken) return Promise.resolve(e.GDriveToken);
    if (TOK_LOADING) return TOK_LOADING;
    TOK_LOADING = new Promise(function (res, rej) {
      var src = "";
      try {
        var me = document.currentScript;
        if (!me) {
          var all = document.getElementsByTagName("script");
          for (var i = all.length - 1; i >= 0; i--) {
            if (/gdrive\.js/.test(all[i].src || "")) { me = all[i]; break; }
          }
        }
        if (me && me.src) src = me.src.replace(/gdrive\.js(\?.*)?$/, "gdrive-token.js");
      } catch (err) {}
      if (!src) {
        try { src = new URL("assets/gdrive-token.js", location.href).href; } catch (err) { src = "../assets/gdrive-token.js"; }
      }
      var sc = document.createElement("script");
      sc.src = src; sc.async = !0;
      sc.onload = function () {
        if (e.GDriveToken && e.GDriveToken.getToken) { res(e.GDriveToken); return; }
        TOK_LOADING = null;   /* 不快取失敗，允許重試 */
        rej(new Error("TOKEN_MODULE_EMPTY"));
      };
      sc.onerror = function () { TOK_LOADING = null; rej(new Error("TOKEN_MODULE_LOAD_FAILED")); };
      (document.head || document.documentElement).appendChild(sc);
    });
    return TOK_LOADING;
  }

  function G() {
    return loadTokenModule().then(function (mod) {
      return mod.getToken().then(function (tok) {
        y = tok; E = mod.tokenExpiresAt ? mod.tokenExpiresAt() : 0;
        return tok;
      });
    }).catch(function (err) {
      x("unauthorized", "\u5c1a\u672a\u5b8c\u6210 Google Drive \u8a2d\u5b9a");
      throw err;
    });
  }

  function R() {
    return A() ? B().then(function (usr) { if (usr && usr.emailAddress) { P(usr.emailAddress); S(); } return m.email || ""; }).catch(function () { return m.email || ""; }) : Promise.resolve("");
  }

  function U() {
    x("connecting", "\u6b63\u5728\u9023\u7dda Google\u2026");
    return G().then(function (tok) { x("connected", "\u5df2\u9023\u7dda Google Drive"); R(); return tok; })
      .catch(function (err) { x("error", err && err.message ? err.message : "\u9023\u7dda\u5931\u6557"); throw err; });
  }

  function q() {
    if (k()) return G();
    if (N()) { var err = new Error("\u5df2\u767b\u51fa\uff0c\u8acb\u6309\u300c\u9023\u7dda Google Drive\u300d\u91cd\u65b0\u6388\u6b0a"); err.code = "SIGNED_OUT"; return Promise.reject(err); }
    x("silent", "\u6b63\u5728\u81ea\u52d5\u9023\u7dda\u2026");
    return G().then(function (tok) { x("connected", "\u5df2\u81ea\u52d5\u9023\u7dda Google Drive"); R(); return tok; })
      .catch(function (err) { if (!err.code) err.code = "SILENT_FAILED"; x("SIGNED_OUT" === err.code ? "idle" : "expired", err.message); throw err; });
  }

  function J() { return k() ? G() : q(); }

  function M(ms) { return new Promise(function (res) { setTimeout(res, ms); }); }

  function z(url, opt) {
    var n = 0;
    var r = !1 === (opt = opt || {}).retry ? 0 : g;
    var refreshed = false;   /* 401 後只強制刷新一次，避免無限迴圈 */
    return J().then(function o(tok) {
      n++;
      var hdrs = {}, key;
      for (key in opt.headers || {}) if (Object.prototype.hasOwnProperty.call(opt.headers, key)) hdrs[key] = opt.headers[key];
      if (tok) hdrs.Authorization = "Bearer " + tok;
      return fetch(url, { method: opt.method || "GET", headers: hdrs, body: opt.body }).then(function (res) {
        if (401 === res.status) {
          /* 401 補救：清快取 → 強制刷新一次 → 重試該次呼叫（最多 1 次） */
          if (!refreshed && e.GDriveToken && e.GDriveToken.refresh) {
            refreshed = true;
            return e.GDriveToken.refresh().then(function (nt) { return o(nt); }).catch(function (re) {
              if (re && re.fatal) throw re;   /* 致命錯誤（invalid_grant / invalid_client）不重試 */
              var e401r = new Error("NEED_INTERACTIVE"); e401r.code = "NEED_INTERACTIVE"; e401r.status = 401; throw e401r;
            });
          }
          if (!opt.silent) { L(); x("expired", "\u6388\u6b0a\u5df2\u904e\u671f\uff0c\u8acb\u91cd\u65b0\u9023\u7dda"); }
          var e401 = new Error("\u6388\u6b0a\u5df2\u904e\u671f\uff0c\u8acb\u91cd\u65b0\u9023\u7dda");
          e401.code = "NEED_INTERACTIVE"; e401.status = 401; throw e401;
        }
        if (res.ok) {
          if (opt.raw) return res;
          if (204 === res.status) return null;
          return (res.headers.get("content-type") || "").indexOf("application/json") < 0
            ? res.text().then(function (txt) { try { return JSON.parse(txt); } catch (err) { return txt; } })
            : res.json();
        }
        return res.text().then(function (txt) {
          var msg = "Drive API " + res.status;
          try { var jj = JSON.parse(txt); if (jj && jj.error && jj.error.message) msg += "\uff1a" + jj.error.message; } catch (err) { if (txt) msg += "\uff1a" + String(txt).slice(0, 160); }
          var e2 = new Error(msg); e2.status = res.status; return e2;
        }).then(function (errObj) {
          var st = res.status;
          if ((408 === st || 429 === st || 500 === st || 502 === st || 503 === st || 504 === st) && n <= r) return M(p * n).then(function () { return o(tok); });
          throw errObj;
        });
      }, function (netErr) {
        if (n <= r) return M(p * n).then(function () { return o(tok); });
        var e3 = new Error("\u7db2\u8def\u932f\u8aa4\uff1a" + (netErr && netErr.message || "\u7121\u6cd5\u9023\u7dda")); e3.code = "NETWORK"; throw e3;
      });
    });
  }

  function H(path, opt) { return z("https://www.googleapis.com" + path, opt); }

  function B() { return H("/drive/v3/about?fields=user(displayName,emailAddress,permissionId)", { silent: !0 }).then(function (j) { return j && j.user || null; }).catch(function () { return null; }); }

  function Y(str) { return String(str).replace(/\\/g, "\\\\").replace(/'/g, "\\'"); }

  function V() {
    var q = "name='" + Y(a) + "' and mimeType='application/vnd.google-apps.folder' and trashed=false";
    return H("/drive/v3/files?q=" + encodeURIComponent(q) + "&fields=files(id,name)&spaces=drive").then(function (j) {
      return j && j.files && j.files.length ? j.files[0].id
        : H("/drive/v3/files", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: a, mimeType: "application/vnd.google-apps.folder" }) }).then(function (cr) { return cr.id; });
    });
  }

  function K(folderId) {
    var cached = T.get(r, "");
    if (cached) return Promise.resolve(cached);
    return H("/drive/v3/files?q=" + encodeURIComponent("name='" + s + "' and '" + folderId + "' in parents and trashed=false") + "&fields=files(id,name)").then(function (j) {
      return j && j.files && j.files.length ? (T.set(r, j.files[0].id), j.files[0].id)
        : H("/drive/v3/files", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: s, parents: [folderId], mimeType: "application/json" }) }).then(function (cr) { T.set(r, cr.id); return cr.id; });
    });
  }

  function Q() { m.lastSync = (new Date).toISOString(); T.set(o, m.lastSync); }

  function W(fn) {
    return J().catch(function (err) {
      if (err && ("SIGNED_OUT" === err.code || "NEED_INTERACTIVE" === err.code || "SILENT_FAILED" === err.code || "CONNECT_FAILED" === err.code)) return U();
      throw err;
    }).then(fn);
  }

  var X = {
    idle: { t: "\u672a\u6388\u6b0a", c: "#6b7a8d", bg: "#f2f5f9", bd: "#dde4ec" },
    silent: { t: "\u81ea\u52d5\u9023\u7dda\u2026", c: "#2c5282", bg: "#eef4fb", bd: "#d3e2f2" },
    expired: { t: "\u9700\u91cd\u65b0\u9023\u7dda", c: "#c47f17", bg: "#fdf6e7", bd: "#f0dfb8" },
    unauthorized: { t: "\u672a\u6388\u6b0a", c: "#c47f17", bg: "#fdf6e7", bd: "#f0dfb8" },
    connecting: { t: "\u9023\u7dda\u4e2d\u2026", c: "#2c5282", bg: "#eef4fb", bd: "#d3e2f2" },
    syncing: { t: "\u540c\u6b65\u4e2d\u2026", c: "#2c5282", bg: "#eef4fb", bd: "#d3e2f2" },
    connected: { t: "\u5df2\u9023\u7dda", c: "#1f7a4d", bg: "#e9f5ee", bd: "#cfe6da" },
    error: { t: "\u540c\u6b65\u5931\u6557", c: "#b3261e", bg: "#fdf3f2", bd: "#f0cfcc" }
  };

  function Z(ts) {
    if (!ts) return "\u2014";
    var dt = new Date(ts);
    if (isNaN(dt.getTime())) return "\u2014";
    var pad = (t && t.pad2) ? t.pad2 : function (v) { return v < 10 ? "0" + v : "" + v; };
    return dt.getFullYear() + "/" + pad(dt.getMonth() + 1) + "/" + pad(dt.getDate()) + " " + pad(dt.getHours()) + ":" + pad(dt.getMinutes());
  }

  function $() {
    if (document.getElementById("gd-style")) return;
    var st = document.createElement("style");
    st.id = "gd-style";
    st.textContent = ".gd-bar{display:flex;align-items:center;gap:9px;flex-wrap:wrap;padding:10px 12px;border:1px solid #dde4ec;border-radius:9px;background:#f8fafc;font-size:12.5px;}.gd-dot{width:9px;height:9px;border-radius:50%;background:#6b7a8d;flex:0 0 9px;}.gd-txt{font-weight:700;}.gd-time{color:#6b7a8d;font-size:11.5px;}.gd-sp{margin-left:auto;}.gd-btn{font-family:inherit;font-size:12.5px;font-weight:600;padding:7px 12px;border-radius:7px;border:1px solid #d8dee7;background:#fff;color:#3d4a5c;cursor:pointer;transition:.15s;}.gd-btn:hover:not(:disabled){background:#f0f5fb;border-color:#c3cedb;}.gd-btn:disabled{opacity:.5;cursor:not-allowed;}.gd-link{font-size:12px;color:#2c5282;text-decoration:none;font-weight:600;padding:6px 8px;border-radius:6px;}.gd-link:hover{background:#eef4fb;}.gd-msg{display:none;margin-top:7px;font-size:12px;color:#b3261e;line-height:1.6;background:#fdf3f2;border:1px solid #f0cfcc;border-radius:7px;padding:8px 11px;}";
    document.head.appendChild(st);
  }

  if ("undefined" != typeof document) { "loading" === document.readyState ? document.addEventListener("DOMContentLoaded", $) : $(); }

  e.GDrive = {
    FOLDER_NAME: a,
    FILE_NAME: s,
    SCOPE: d,
    FIXED_CLIENT_ID: f,
    getClientId: D,
    setClientId: function () { T.set(n, f); v = null; b = ""; L(); x("idle", "\u5df2\u8a2d\u5b9a Client ID\uff0c\u5c1a\u672a\u9023\u7dda"); },
    isConfigured: function () { return !0; },
    hasToken: A,
    getStatus: function () { return m; },
    getLastSync: j,
    onStatus: C,
    connect: U,
    silentConnect: q,
    ensureToken: J,
    restoreToken: O,
    isSignedOut: N,
    getEmail: function () { return m.email || (e.GDriveToken && e.GDriveToken.getEmail ? e.GDriveToken.getEmail() : ""); },
    setEmail: P,
    tokenExpiresAt: function () { return e.GDriveToken && e.GDriveToken.tokenExpiresAt ? e.GDriveToken.tokenExpiresAt() : E; },
    clearStoredToken: L,
    disconnect: function () {
      var tok = y;
      L(); v = null; b = ""; _(!0); m.email = "";
      x("idle", "\u5df2\u4e2d\u65b7\u9023\u7dda\uff08\u8cc7\u6599\u4ecd\u5728\u700f\u89bd\u5668\u672c\u6a5f\uff09");
      if (tok && e.google && e.google.accounts && e.google.accounts.oauth2 && e.google.accounts.oauth2.revoke) { try { e.google.accounts.oauth2.revoke(tok, function () {}); } catch (err) {} }
    },
    getUser: B,
    save: function (data) {
      x("syncing", "\u540c\u6b65\u4e2d\u2026");
      return W(function () {
        return V().then(K).then(function (fid) {
          return z(l + "/" + encodeURIComponent(fid) + "?uploadType=media", { method: "PATCH", headers: { "Content-Type": "application/json; charset=UTF-8" }, body: JSON.stringify(data) });
        });
      }).then(function () { Q(); x("connected", "\u5df2\u5b58\u5230 Google Drive"); return !0; })
        .catch(function (err) { x("error", err && err.message ? err.message : "\u540c\u6b65\u5931\u6557"); throw err; });
    },
    load: function () {
      x("syncing", "\u8b80\u53d6\u4e2d\u2026");
      return W(function () {
        return V().then(K).then(function (fid) { return H("/drive/v3/files/" + encodeURIComponent(fid) + "?alt=media"); });
      }).then(function (data) { Q(); x("connected", "\u5df2\u5f9e Google Drive \u8f09\u5165"); return data; })
        .catch(function (err) { x("error", err && err.message ? err.message : "\u8b80\u53d6\u5931\u6557"); throw err; });
    },
    resetFileId: function () { T.remove(r); },
    mountStatus: function (el, opt) {
      if (el && ("string" == typeof el && (el = document.getElementById(el)), el) && "1" !== el.getAttribute("data-gd-mounted")) {
        el.setAttribute("data-gd-mounted", "1");
        opt = opt || {};
        el.innerHTML = '<div class="gd-bar"><span class="gd-dot"></span><span class="gd-txt"></span><span class="gd-time"></span><span class="gd-sp"></span><button type="button" class="gd-btn gd-save">\u2601 \u5b58\u5230 Google Drive</button><button type="button" class="gd-btn gd-load">\u2b07 \u5f9e Google Drive \u8f09\u5165</button><a class="gd-link" href="' + (opt.settingsHref || "../settings/index.html") + '">\u2699 \u8a2d\u5b9a</a></div><div class="gd-msg"></div>';
        var dot = el.querySelector(".gd-dot"), txt = el.querySelector(".gd-txt"), time = el.querySelector(".gd-time"), msg = el.querySelector(".gd-msg"), saveBtn = el.querySelector(".gd-save"), loadBtn = el.querySelector(".gd-load");
        C(function (st) {
          var sty = X[st.state] || X.idle;
          dot.style.background = sty.c; txt.textContent = sty.t; txt.style.color = sty.c;
          time.textContent = "\u6700\u5f8c\u540c\u6b65\uff1a" + Z(st.lastSync || j());
          if ("error" === st.state && st.message) { msg.textContent = "\u26a0 " + st.message; msg.style.display = "block"; } else msg.style.display = "none";
          var busy = "syncing" === st.state || "connecting" === st.state;
          saveBtn.disabled = busy; loadBtn.disabled = busy;
        });
        saveBtn.addEventListener("click", function () { run(function () { opt.onSave && opt.onSave(); }); });
        loadBtn.addEventListener("click", function () { run(function () { opt.onLoad && opt.onLoad(); }); });
      }
      function run(fn) { fn(); }
    },
    fmtTime: Z,
    api: H,
    fetchBlob: function (id) { return id ? H("/drive/v3/files/" + encodeURIComponent(id) + "?alt=media", { raw: !0 }).then(function (res) { return res.blob(); }) : Promise.reject(new Error("\u7f3a\u5c11 Drive \u6a94\u6848 ID")); },
    uploadMultipart: function (body, fields) { return z(l + "?uploadType=multipart" + (fields ? "&fields=" + encodeURIComponent(fields) : ""), { method: "POST", body: body }); },
    updateFileContent: function (id, body, mime) {
      return id ? (body ? z(l + "/" + encodeURIComponent(id) + "?uploadType=media&fields=" + encodeURIComponent("id,name,size,webViewLink"), { method: "PATCH", headers: { "Content-Type": mime || "image/png" }, body: body }) : Promise.reject(new Error("\u6c92\u6709\u53ef\u5beb\u5165\u7684\u6a94\u6848\u5167\u5bb9"))) : Promise.reject(new Error("\u7f3a\u5c11 Drive \u6a94\u6848 ID"));
    },
    deleteFile: function (id, hard) {
      return id ? H("/drive/v3/files/" + encodeURIComponent(id), hard ? { method: "DELETE" } : { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ trashed: !0 }) }) : Promise.reject(new Error("\u7f3a\u5c11 Drive \u6a94\u6848 ID"));
    },
    escQ: Y,
    loadGIS: F
  };
}("undefined" != typeof window ? window : this);
