/* gdrive-token.js — 靜默存取權杖提供者
 * ------------------------------------------------------------------
 * 目的：讓前端「不用每次重新授權」。
 *
 * 問題根因（修正前）：
 *   assets/gdrive.js 使用 Google Identity Services 的「前端 token client」
 *   （initTokenClient + requestAccessToken）。這種模式在純靜態網站上：
 *     1. access token 只有 60 分鐘效期，且 Google 不發 refresh token 給
 *        純前端（implicit / popup）流程。
 *     2. 因此 token 一過期就只能再開一次彈窗，使用者每次都被問權限。
 *     3. 舊碼在非靜默路徑還帶 prompt:"consent"，等於每次都強制跳同意畫面。
 *
 * 解法：
 *   改由「後端」持有 refresh token（存在 Supabase secrets，永不進前端），
 *   前端只向 Supabase Edge Function 要一個短效 access token。
 *   refresh token 是長效的，所以使用者只需授權「一次」，之後完全靜默。
 *
 * 安全：
 *   - refresh token / client secret 只存在 Supabase secrets，前端檔案零憑證。
 *   - 前端只帶 Supabase publishable key（本來就是公開的）。
 *   - access token 只存在記憶體 + sessionStorage（關閉分頁即清），不落地。
 * ------------------------------------------------------------------ */
(function (global) {
  "use strict";

  var SUPABASE_URL = "https://ohwrzcrmdmqnxbxjfuus.supabase.co";
  var PUBLISHABLE_KEY = "sb_publishable_QRBZ59wj7F4iTJTCraJzHQ_SvL8AbMv";
  var FN_URL = SUPABASE_URL + "/functions/v1/drive-token";

  // access token 快取（記憶體）。提前 5 分鐘視為過期，避免邊界失敗。
  var SKEW_MS = 5 * 60 * 1000;
  var cached = null; // { access_token, expires_at, email, scope }
  var inflight = null; // 進行中的請求，避免同時打多發

  function now() {
    return Date.now();
  }

  function isValid(t) {
    return !!(t && t.access_token && t.expires_at && now() < Number(t.expires_at) - SKEW_MS);
  }

  function readSession() {
    try {
      var raw = sessionStorage.getItem("inspection-gdrive-token-v2");
      if (!raw) return null;
      var t = JSON.parse(raw);
      return isValid(t) ? t : null;
    } catch (e) {
      return null;
    }
  }

  function writeSession(t) {
    try {
      sessionStorage.setItem("inspection-gdrive-token-v2", JSON.stringify(t));
    } catch (e) {
      /* 無痕模式可能失敗，不影響功能 */
    }
  }

  function clearSession() {
    try {
      sessionStorage.removeItem("inspection-gdrive-token-v2");
    } catch (e) {}
  }

  function fetchToken() {
    return fetch(FN_URL, {
      method: "POST",
      headers: {
        apikey: PUBLISHABLE_KEY,
        Authorization: "Bearer " + PUBLISHABLE_KEY,
        "Content-Type": "application/json"
      },
      cache: "no-store",
      body: JSON.stringify({ action: "token" })
    }).then(function (r) {
      return r.text().then(function (txt) {
        var j = null;
        try {
          j = JSON.parse(txt);
        } catch (e) {}
        if (!r.ok || !j || !j.ok || !j.access_token) {
          var msg = (j && (j.error || j.message)) || ("HTTP " + r.status + " " + String(txt || "").slice(0, 200));
          var err = new Error("無法取得 Google 存取權杖：" + msg);
          err.code = (j && j.code) || "TOKEN_FETCH_FAILED";
          err.hint = (j && j.hint) || "";
          err.status = r.status;
          throw err;
        }
        var ttl = Number(j.expires_in || 3600) * 1000;
        var t = {
          access_token: j.access_token,
          expires_at: now() + (isFinite(ttl) && ttl > 0 ? ttl : 3600000),
          email: j.email || "",
          scope: j.scope || ""
        };
        cached = t;
        writeSession(t);
        return t;
      });
    });
  }

  /* 取得有效 access token（必要時自動換新）。永不開彈窗。 */
  function getToken() {
    if (isValid(cached)) return Promise.resolve(cached.access_token);
    var s = readSession();
    if (s) {
      cached = s;
      return Promise.resolve(s.access_token);
    }
    if (inflight) return inflight;
    inflight = fetchToken()
      .then(function (t) {
        inflight = null;
        return t.access_token;
      })
      .catch(function (e) {
        inflight = null;
        throw e;
      });
    return inflight;
  }

  /* 強制換新（例如收到 401 後重試一次） */
  function refresh() {
    cached = null;
    clearSession();
    inflight = null;
    return getToken();
  }

  function hasToken() {
    return isValid(cached) || !!readSession();
  }

  function tokenExpiresAt() {
    var t = isValid(cached) ? cached : readSession();
    return t ? Number(t.expires_at) : 0;
  }

  function getEmail() {
    var t = isValid(cached) ? cached : readSession();
    return (t && t.email) || "";
  }

  function disconnect() {
    cached = null;
    inflight = null;
    clearSession();
  }

  global.GDriveToken = {
    getToken: getToken,
    refresh: refresh,
    hasToken: hasToken,
    tokenExpiresAt: tokenExpiresAt,
    getEmail: getEmail,
    disconnect: disconnect,
    endpoint: FN_URL
  };
})(typeof window !== "undefined" ? window : this);
