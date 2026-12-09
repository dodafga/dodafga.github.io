/* v2/drivecheck.js — Google Drive 連線自檢面板
 * ------------------------------------------------------------------
 * 在 V2 頁尾提供「🔧 Drive 診斷」按鈕，依序檢查：
 *   1. 模組是否載入
 *   2. 伺服器端憑證是否讀到（Edge Function diag）
 *   3. refresh_token 換 access_token 是否成功（並區分 invalid_client / invalid_grant）
 *   4. access_token 能否呼叫 about.get / files.list
 *   5. 資料夾查詢／建立是否正常
 * 全部結果以中文顯示，失敗時直接指出原因與處理方式。
 * ------------------------------------------------------------------ */
(function (global) {
  "use strict";

  var SUPABASE_URL = "https://ohwrzcrmdmqnxbxjfuus.supabase.co";
  var PUBLISHABLE_KEY = "sb_publishable_QRBZ59wj7F4iTJTCraJzHQ_SvL8AbMv";
  var FN_URL = SUPABASE_URL + "/functions/v1/drive-token";

  function callFn(action, extra) {
    var body = { action: action };
    if (extra) for (var k in extra) if (Object.prototype.hasOwnProperty.call(extra, k)) body[k] = extra[k];
    return fetch(FN_URL, {
      method: "POST",
      headers: {
        apikey: PUBLISHABLE_KEY,
        Authorization: "Bearer " + PUBLISHABLE_KEY,
        "Content-Type": "application/json"
      },
      cache: "no-store",
      body: JSON.stringify(body)
    }).then(function (r) {
      return r.text().then(function (t) {
        var j = null;
        try { j = JSON.parse(t); } catch (e) {}
        return { status: r.status, ok: r.ok, json: j, text: t };
      });
    });
  }

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function row(name, ok, detail) {
    var icon = ok === null ? "•" : (ok ? "✅" : "❌");
    var color = ok === null ? "#6b7a8d" : (ok ? "#1f7a4d" : "#b3261e");
    return '<div class="dc-row"><span class="dc-ic">' + icon + '</span>' +
      '<span class="dc-nm">' + esc(name) + '</span>' +
      '<span class="dc-dt" style="color:' + color + '">' + esc(detail) + '</span></div>';
  }

  function ensureStyle() {
    if (document.getElementById("dc-style")) return;
    var st = document.createElement("style");
    st.id = "dc-style";
    st.textContent =
      ".dc-mask{position:fixed;inset:0;background:rgba(20,26,34,.55);z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px;}" +
      ".dc-box{background:#fff;border-radius:14px;max-width:560px;width:100%;max-height:86vh;overflow:auto;box-shadow:0 18px 50px rgba(0,0,0,.28);}" +
      ".dc-hd{display:flex;align-items:center;gap:8px;padding:14px 16px;border-bottom:1px solid #e6ebf1;position:sticky;top:0;background:#fff;border-radius:14px 14px 0 0;}" +
      ".dc-hd h3{margin:0;font-size:15px;font-weight:800;color:#2b3644;flex:1;}" +
      ".dc-x{border:0;background:#f1f4f8;width:30px;height:30px;border-radius:8px;font-size:16px;cursor:pointer;color:#5a6675;}" +
      ".dc-bd{padding:12px 16px 16px;}" +
      ".dc-row{display:flex;gap:8px;align-items:flex-start;padding:7px 0;border-bottom:1px dashed #eef2f6;font-size:12.5px;line-height:1.55;}" +
      ".dc-row:last-child{border-bottom:0;}" +
      ".dc-ic{flex:0 0 16px;}" +
      ".dc-nm{flex:0 0 132px;font-weight:700;color:#3d4a5c;}" +
      ".dc-dt{flex:1;word-break:break-word;}" +
      ".dc-sum{margin-top:10px;padding:10px 12px;border-radius:9px;font-size:12.5px;line-height:1.65;font-weight:600;}" +
      ".dc-sum.ok{background:#e9f5ee;color:#1f7a4d;border:1px solid #cfe6da;}" +
      ".dc-sum.bad{background:#fdf3f2;color:#b3261e;border:1px solid #f0cfcc;}" +
      ".dc-ft{display:flex;gap:8px;margin-top:12px;flex-wrap:wrap;}" +
      ".dc-btn{font-family:inherit;font-size:12.5px;font-weight:700;padding:9px 14px;border-radius:8px;border:1px solid #d8dee7;background:#fff;color:#3d4a5c;cursor:pointer;}" +
      ".dc-btn.pri{background:#2c5282;border-color:#2c5282;color:#fff;}" +
      ".dc-btn:disabled{opacity:.5;cursor:not-allowed;}" +
      ".dc-note{margin-top:10px;font-size:11.5px;color:#6b7a8d;line-height:1.6;}";
    document.head.appendChild(st);
  }

  function open() {
    ensureStyle();
    var mask = document.createElement("div");
    mask.className = "dc-mask";
    mask.innerHTML =
      '<div class="dc-box" role="dialog" aria-modal="true">' +
        '<div class="dc-hd"><h3>🔧 Google Drive 連線診斷</h3><button class="dc-x" type="button" aria-label="關閉">✕</button></div>' +
        '<div class="dc-bd"><div class="dc-list"></div><div class="dc-sum"></div>' +
          '<div class="dc-ft">' +
            '<button class="dc-btn pri dc-run" type="button">重新檢查</button>' +
            '<button class="dc-btn dc-selftest" type="button">完整自檢（含上傳）</button>' +
            '<button class="dc-btn dc-reauth" type="button">重新授權</button>' +
            '<button class="dc-btn dc-cache" type="button">清除資料夾快取</button>' +
            '<button class="dc-btn dc-clean" type="button">🧹 一鍵清理測試檔</button>' +
          '</div>' +
          '<div class="dc-note">診斷只會讀取憑證長度與格式，不會顯示任何憑證內容。</div>' +
        '</div>' +
      '</div>';
    document.body.appendChild(mask);

    var list = mask.querySelector(".dc-list");
    var sum = mask.querySelector(".dc-sum");
    var runBtn = mask.querySelector(".dc-run");
    var selfBtn = mask.querySelector(".dc-selftest");
    var reBtn = mask.querySelector(".dc-reauth");
    var cacheBtn = mask.querySelector(".dc-cache");
    var cleanBtn = mask.querySelector(".dc-clean");

    function close() { if (mask.parentNode) mask.parentNode.removeChild(mask); }
    cleanBtn.addEventListener("click", function () {
      cleanBtn.disabled = true;
      var old = cleanBtn.textContent;
      cleanBtn.textContent = "清理中…";
      callFn("cleanup").then(function (r) {
        var j = r.json || {};
        cleanBtn.disabled = false;
        cleanBtn.textContent = old;
        if (j.ok) alert("已清除 " + (j.count || 0) + " 個測試項目（_diag_check_ / _selftest_）");
        else alert("清理失敗：" + (j.detail || r.text || "無回應"));
      }).catch(function (e) {
        cleanBtn.disabled = false;
        cleanBtn.textContent = old;
        alert("清理失敗：" + ((e && e.message) || e));
      });
    });
    mask.querySelector(".dc-x").addEventListener("click", close);
    mask.addEventListener("click", function (e) { if (e.target === mask) close(); });

    function render(rows, summary, ok) {
      list.innerHTML = rows.join("");
      sum.className = "dc-sum " + (ok ? "ok" : "bad");
      sum.textContent = summary;
    }

    function run() {
      runBtn.disabled = true;
      list.innerHTML = row("開始檢查", null, "進行中…");
      sum.className = "dc-sum";
      sum.textContent = "";

      var rows = [];
      var allOk = true;

      /* 1. 模組 */
      var hasDrive = !!(global.V2DRIVE && global.V2DRIVE.diagnose);
      var hasTok = !!(global.GDriveToken && global.GDriveToken.getToken);
      rows.push(row("Drive 模組", hasDrive, hasDrive ? "已載入" : "缺少 v2/drive.js"));
      rows.push(row("Token 模組", hasTok, hasTok ? "已載入" : "缺少 assets/gdrive-token.js"));
      if (!hasDrive || !hasTok) {
        allOk = false;
        render(rows, "前端模組未載入完整，請重新整理頁面。", false);
        runBtn.disabled = false;
        return;
      }

      /* 2. 伺服器端環境變數 */
      callFn("diag").then(function (r) {
        var j = r.json || {};
        if (j.ok) {
          var ws = (j.env || []).filter(function (x) { return x.hadWhitespace; });
          rows.push(row("伺服器憑證", true,
            "三個變數皆已讀到" + (ws.length ? "（⚠ 有 " + ws.length + " 個含多餘空白，已自動 trim）" : "，無多餘空白")));
        } else {
          allOk = false;
          var miss = (j.env || []).filter(function (x) { return !x.present || !x.trimmedLen; })
            .map(function (x) { return x.name; }).join("、");
          rows.push(row("伺服器憑證", false, "缺少或為空：" + (miss || "未知")));
        }
        render(rows, "檢查中…", true);

        /* 2b. Token Manager 狀態（快取 / 提前刷新 / 併發鎖） */
        var tm = j.tokenManager || {};
        if (tm.skewSeconds) {
          rows.push(row("Token 快取", true,
            (tm.cachePresent ? "有效，剩 " + tm.cacheExpiresInSec + " 秒" : "目前無快取（下次呼叫會換發）") +
            "；提前 " + tm.skewSeconds + " 秒刷新"));
          rows.push(row("併發鎖", true,
            "已啟用（single-flight）" + (tm.inflight ? "，目前有 1 個刷新進行中" : "") +
            "；累計刷新 " + (tm.refreshCount || 0) + " 次"));
          if (tm.lastError) {
            rows.push(row("上次錯誤", false,
              (tm.lastError.code || "") + "（" + (tm.lastError.hint || "") + "）"));
          }
        }

        /* 3. 換 access token（區分 invalid_client / invalid_grant） */
        return callFn("token");
      }).then(function (r) {
        var j = r.json || {};
        if (j.ok && j.access_token) {
          rows.push(row("refresh_token 換發", true,
            "成功（效期 " + (j.expires_in || 3600) + " 秒）"));
          rows.push(row("Drive 寫入權限", !!j.scopeHasDriveWrite,
            j.scopeHasDriveWrite ? "已具備（" + (j.scope || "") + "）" : "不足：" + (j.scope || "無 scope")));
          if (!j.scopeHasDriveWrite) allOk = false;
        } else {
          allOk = false;
          var code = j.code || "";
          var hint = j.hint || "";
          var label = code === "invalid_client" ? "invalid_client（憑證不符）"
            : code === "invalid_grant" ? "invalid_grant（權杖失效）"
            : (code || "未知錯誤");
          rows.push(row("refresh_token 換發", false, label));
          rows.push(row("錯誤說明", false, j.error || r.text || "無回應"));
          if (hint) rows.push(row("處理建議", false,
            hint === "refresh_token_expired" || hint === "refresh_token_revoked" || hint === "invalid_grant_generic"
              ? "請按下方「重新授權」取得新的 Refresh Token。"
              : hint === "client_secret_mismatch" || hint === "client_id_not_found"
              ? "請到 Google Cloud Console → 憑證，確認 Client ID 與 Secret 屬於同一組。"
              : "請依上方錯誤說明處理。"));
        }
        render(rows, "檢查中…", true);

        /* 4. Drive API 實測 */
        return global.V2DRIVE.diagnose();
      }).then(function (d) {
        (d.steps || []).forEach(function (s) {
          if (s.name === "Drive 模組載入" || s.name === "Token 模組載入") return;
          rows.push(row(s.name, s.ok, s.detail));
          if (!s.ok) allOk = false;
        });
        render(rows, allOk ? "✅ 全部通過：Google Drive 串接正常，可以上傳照片。" : "❌ 有項目失敗，請依上方說明處理。", allOk);
        runBtn.disabled = false;
      }).catch(function (e) {
        allOk = false;
        rows.push(row("診斷過程", false, (e && e.message) || String(e)));
        render(rows, "❌ 診斷中斷，請確認網路連線後重試。", false);
        runBtn.disabled = false;
      });
    }

    runBtn.addEventListener("click", run);

    /* 完整自檢：伺服器端一次跑完 換發 → about.get → files.list → 建資料夾 → 上傳 → 清理 */
    selfBtn.addEventListener("click", function () {
      selfBtn.disabled = true;
      runBtn.disabled = true;
      list.innerHTML = row("完整自檢", null, "進行中…（會實際建立並刪除一個測試資料夾）");
      sum.className = "dc-sum";
      sum.textContent = "";

      callFn("selftest").then(function (r) {
        var j = r.json || {};
        var rows = [];
        (j.steps || []).forEach(function (s) {
          rows.push(row(s.name, s.ok, s.detail));
        });
        if (!j.steps) {
          rows.push(row("完整自檢", false, j.error || r.text || "無回應"));
        }
        render(rows, (j.ok ? "✅ " : "❌ ") + (j.summary || "自檢完成"), !!j.ok);
        selfBtn.disabled = false;
        runBtn.disabled = false;
      }).catch(function (e) {
        render([row("完整自檢", false, (e && e.message) || String(e))],
          "❌ 自檢中斷，請確認網路連線後重試。", false);
        selfBtn.disabled = false;
        runBtn.disabled = false;
      });
    });

    reBtn.addEventListener("click", function () {
      reBtn.disabled = true;
      callFn("authurl", { redirect_uri: location.origin + "/oauth/" }).then(function (r) {
        var j = r.json || {};
        if (j.ok && j.url) {
          window.open(j.url, "_blank", "noopener");
          sum.className = "dc-sum ok";
          sum.textContent = "已開啟 Google 授權頁。完成授權後，請把新的 Refresh Token 更新到 Supabase secrets（GOOGLE_REFRESH_TOKEN），再按「重新檢查」。";
        } else {
          sum.className = "dc-sum bad";
          sum.textContent = "無法產生授權網址：" + (j.error || r.text || "未知錯誤");
        }
        reBtn.disabled = false;
      }).catch(function (e) {
        sum.className = "dc-sum bad";
        sum.textContent = "無法產生授權網址：" + ((e && e.message) || e);
        reBtn.disabled = false;
      });
    });

    cacheBtn.addEventListener("click", function () {
      if (global.V2DRIVE && global.V2DRIVE.clearFolderCache) global.V2DRIVE.clearFolderCache();
      sum.className = "dc-sum ok";
      sum.textContent = "已清除資料夾 ID 快取，下次上傳會重新查詢（不會重複建立資料夾）。";
    });

    run();
  }

  function mount() {
    var btn = document.getElementById("driveCheckBtn");
    if (!btn) return;
    btn.addEventListener("click", open);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount);
  else mount();

  global.V2DRIVECHECK = { open: open };
})(typeof window !== "undefined" ? window : this);
