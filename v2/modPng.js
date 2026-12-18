/* v2/modPng.js — 一鍵轉 PNG／分享（SPEC-20261218a 規格四-1）
 * 請驗單預覽容器（寬 794px）→ html2canvas scale:2 → F-24-19_請驗單.png
 * 分享：navigator.canShare({files}) 為真 → Web Share；否則下載＋提示長按
 */
(function (global) {
  "use strict";

  var VERSION = "20261218a";

  function db() { try { return global.V2APP && global.V2APP.getDB ? global.V2APP.getDB() : null; } catch (e) { return null; } }
  function curSheet() {
    var d = db();
    if (!d || !d.sheets || !d.sheets.length) return null;
    for (var i = 0; i < d.sheets.length; i++) if (d.sheets[i].id === d.activeId) return d.sheets[i];
    return d.sheets[0];
  }
  function toast(m, k) { try { if (global.V2APP && global.V2APP.toast) global.V2APP.toast(m, k); } catch (e) {} }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" }[c];
    });
  }
  function pad2(n) { return ("0" + n).slice(-2); }
  function rocDate(iso) {
    var m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(String(iso || ""));
    if (!m) return "";
    return (+m[1] - 1911) + "年" + (+m[2]) + "月" + (+m[3]) + "日";
  }
  function rocFull(iso) {
    var m = /^(\d{4})-(\d{1,2})-(\d{1,2})[T ](\d{1,2}):(\d{2})/.exec(String(iso || ""));
    if (!m) return rocDate(iso);
    return (+m[1] - 1911) + "年" + (+m[2]) + "月" + (+m[3]) + "日" + (+m[4]) + "時" + m[5] + "分";
  }
  function shortNos(list) {
    if (global.V2MODC && global.V2MODC.shortNos) return global.V2MODC.shortNos(list);
    return (list || []).join("、");
  }

  function buildPreview(sh) {
    var h = sh.header || {};
    var recs = (sh.records || []).filter(function (r) { return r && r.no && r.selected !== false; });
    var nos = recs.map(function (r) { return r.no; });
    var p = sh.project || {};
    var when = h.scheduledTime || (recs[0] && (recs[0].inspectTime || recs[0].date)) || "";
    var apply = h.applyDate || new Date().toISOString().slice(0, 10);
    var html =
      '<div class="v2-png-page">' +
      '<div class="v2-png-h">工程施工中請驗單</div>' +
      '<div class="v2-png-sub">表單編號：' + esc(h.formCode || "F-24-19") + (h.officialNo ? "　正式編號：" + esc(h.officialNo) : "") + '</div>' +
      '<table class="v2-png-tbl">' +
      '<tr><th>工程名稱</th><td colspan="3">' + esc(h.projectName || p.name || "") + '</td></tr>' +
      '<tr><th>施工項目</th><td colspan="3">' + esc(h.workItemFull || p.contractText || p.item || "") + '</td></tr>' +
      '<tr><th>查驗編號</th><td colspan="3">' + esc(shortNos(nos)) + '</td></tr>' +
      '<tr><th>預定查驗時間</th><td>' + esc(rocFull(when)) + '</td><th>申請日期</th><td>' + esc(rocDate(apply)) + '</td></tr>' +
      '<tr><th>廠商</th><td>' + esc(h.contractor || "") + '</td><th>工地主任</th><td>' + esc(h.siteManager || "") + '</td></tr>' +
      '<tr><th>監造單位</th><td colspan="3">' + esc(h.supervisorOrg || "") + '</td></tr>' +
      '</table>' +
      '<div class="v2-png-foot">本單由查驗助手 V2 產生</div>' +
      '</div>';
    return html;
  }

  function ensureHost() {
    var host = document.getElementById("v2PngHost");
    if (!host) {
      host = document.createElement("div");
      host.id = "v2PngHost";
      host.className = "v2-png-host";
      document.body.appendChild(host);
    }
    return host;
  }

  function exportPng(sh) {
    if (!sh) return;
    if (!global.html2canvas) { toast("html2canvas 未載入，請改用列印／截圖", "bad"); return; }
    var host = ensureHost();
    host.innerHTML = buildPreview(sh);
    /* 用 host 內查詢，避免與 P2 預覽的同 id 節點衝突 */
    var page = host.querySelector(".v2-png-page");
    toast("🖼 產生 PNG 中…");
    global.html2canvas(page, { scale: 2, backgroundColor: "#ffffff", useCORS: true, width: 794 })
      .then(function (canvas) {
        return new Promise(function (res) {
          canvas.toBlob(function (blob) { res(blob); }, "image/png");
        });
      })
      .then(function (blob) {
        if (!blob) throw new Error("PNG 產生失敗");
        var file = new File([blob], "F-24-19_請驗單.png", { type: "image/png" });
        var canShare = false;
        try { canShare = !!(navigator.canShare && navigator.canShare({ files: [file] })); } catch (e) { canShare = false; }
        if (canShare && navigator.share) {
          return navigator.share({ files: [file], title: "F-24-19 工程施工中請驗單" }).then(function () {
            markNotified(sh);
            toast("✓ 已開啟分享面板");
          }).catch(function () { download(blob); markNotified(sh); });
        }
        download(blob);
        markNotified(sh);
        toast("✓ 已下載 PNG（手機可長按分享至 LINE）");
      })
      .catch(function (e) {
        toast("截圖失敗：" + (e && e.message || e) + "，請改用列印／截圖", "bad");
      })
      .then(function () {
        host.innerHTML = "";
      });
  }

  /* 產出 PNG 後狀態自動切為「已報驗 notified」（規格一 T-06） */
  function markNotified(sh) {
    try {
      if (!sh) return;
      sh.header = sh.header || {};
      if (sh.header.status === "draft" || !sh.header.status) {
        sh.header.status = "notified";
        try { localStorage.setItem("v2-sheets-v1", JSON.stringify(db())); } catch (e) {}
        if (global.V2TABS && global.V2TABS.apply) setTimeout(global.V2TABS.apply, 50);
      }
    } catch (e) {}
  }

  function download(blob) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = "F-24-19_請驗單.png";
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 3000);
  }

  global.V2MODPNG = { version: VERSION, exportPng: exportPng, buildPreview: buildPreview };
})(typeof window !== "undefined" ? window : this);
