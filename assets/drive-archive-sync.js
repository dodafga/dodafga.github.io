/* assets/drive-archive-sync.js
 * ------------------------------------------------------------------
 * 需求：歸檔資料直接沿用「第 1 步 今日查驗」設定的日期與樁號，
 *       不再另外設定一次；並把「日期浮水印」「自動轉正」兩個開關
 *       搬進「暫存」卡片，讓「設定歸檔資料」區塊精簡掉。
 *
 * 做法（不改動壓縮過的 drive-v2.js）：
 *   1. 讀 DailyFlow 的 CUR_KEY（inspection-daily-current-v1）取得 date / pile，
 *      寫回 #fDate / #fStation，讓既有上傳邏輯照原樣運作。
 *   2. 監聽 daily-staff-changed / storage，第 1 步一改就同步。
 *   3. 把 #chkWm2 / #chkOrient2 所在的 .rowline 節點「搬」到暫存卡片
 *      （搬節點不搬 HTML，事件監聽器原封不動保留）。
 *   4. 把歸檔卡片裡的日期／樁號輸入、日期篩選、說明文字收起來，
 *      改顯示一行「沿用第 1 步」的摘要。
 * ------------------------------------------------------------------ */
(function (global) {
  "use strict";

  var CUR_KEY = "inspection-daily-current-v1";
  var $ = function (id) { return document.getElementById(id); };

  function readCur() {
    try {
      var raw = localStorage.getItem(CUR_KEY);
      if (!raw) return { date: "", pile: "" };
      var o = JSON.parse(raw);
      return { date: String((o && o.date) || ""), pile: String((o && o.pile) || "") };
    } catch (e) {
      return { date: "", pile: "" };
    }
  }

  function ensureOption(sel, val) {
    if (!val) return false;
    for (var i = 0; i < sel.options.length; i++) {
      if (sel.options[i].value === val) return true;
    }
    var op = document.createElement("option");
    op.value = val;
    op.textContent = val;
    sel.appendChild(op);
    return true;
  }

  function syncFields() {
    var cur = readCur();
    var dEl = $("fDate");
    var sEl = $("fStation");

    if (dEl && cur.date && dEl.value !== cur.date) {
      dEl.value = cur.date;
      try { dEl.dispatchEvent(new Event("change", { bubbles: true })); } catch (e) {}
    }
    if (sEl && cur.pile) {
      ensureOption(sEl, cur.pile);
      if (sEl.value !== cur.pile) {
        sEl.value = cur.pile;
        try { sEl.dispatchEvent(new Event("change", { bubbles: true })); } catch (e) {}
      }
    }
    paintSummary(cur);
  }

  function paintSummary(cur) {
    var box = $("arcSync");
    if (!box) return;
    var d = cur.date ? cur.date.replace(/-/g, "/") : "";
    var p = cur.pile || "";
    if (d && p) {
      box.className = "arcsync ok";
      box.innerHTML = "沿用第 1 步：<b>" + d + "</b>　樁號 <b>" + p + "</b>";
    } else if (d) {
      box.className = "arcsync warn";
      box.innerHTML = "沿用第 1 步：<b>" + d + "</b>　·　尚<b>未選樁號</b>，請回第 1 步選一支";
    } else {
      box.className = "arcsync warn";
      box.innerHTML = "尚未設定日期與樁號，請先回<b>第 1 步</b>設定";
    }
  }

  function injectCss() {
    if ($("arcSyncCss")) return;
    var st = document.createElement("style");
    st.id = "arcSyncCss";
    st.textContent =
      ".arcsync{margin:0 0 10px;padding:9px 12px;border-radius:8px;font-size:13px;line-height:1.6;border:1px solid #dde4ec;background:#f8fafc;color:#3d4a5c}" +
      ".arcsync.ok{border-color:#cfe6da;background:#e9f5ee;color:#1f7a4d}" +
      ".arcsync.warn{border-color:#f0dfb8;background:#fdf6e7;color:#8a5a00}" +
      ".arcsync b{font-weight:700}" +
      ".arc-hidden{display:none!important}" +
      ".wm-moved{margin:0 0 10px;padding:9px 12px;border:1px solid #dde4ec;border-radius:8px;background:#f8fafc}" +
      ".wm-moved .wmh{font-size:12px;font-weight:700;color:#6b7a8d;margin-bottom:6px}";
    document.head.appendChild(st);
  }

  function moveToggles() {
    var wm = $("chkWm2");
    if (!wm) return false;
    var row = wm.closest ? wm.closest(".rowline") : null;
    if (!row) return false;
    if (row.getAttribute("data-moved")) return true;

    // 找暫存卡片：含 #stageCount 的 .card
    var cnt = $("stageCount");
    var stageCard = cnt && cnt.closest ? cnt.closest(".card") : null;
    if (!stageCard) return false;

    var wrap = document.createElement("div");
    wrap.className = "wm-moved";
    var h = document.createElement("div");
    h.className = "wmh";
    h.textContent = "上傳設定（套用到暫存區所有照片）";
    wrap.appendChild(h);
    wrap.appendChild(row); // 搬節點，事件監聽器保留
    row.setAttribute("data-moved", "1");

    var hd = stageCard.querySelector(".cardhd");
    if (hd && hd.nextSibling) stageCard.insertBefore(wrap, hd.nextSibling);
    else stageCard.appendChild(wrap);
    return true;
  }

  function slimArchiveCard() {
    var dEl = $("fDate");
    if (!dEl) return false;
    var card = dEl.closest ? dEl.closest(".card") : null;
    if (!card) return false;
    if (card.getAttribute("data-slimmed")) return true;

    // 1) 日期／樁號輸入的 grid2 收起來
    var grid = dEl.closest(".grid2");
    if (grid) grid.classList.add("arc-hidden");

    // 2) 日期篩選區收起來（日期已固定，篩選無意義）
    var df = card.querySelector(".datefilter");
    if (df) df.classList.add("arc-hidden");

    // 3) 長說明文字收起來
    var sub = card.querySelector(".sub2");
    if (sub) sub.classList.add("arc-hidden");

    // 4) 樁號提示收起來
    var sh = $("stationHint");
    if (sh) sh.classList.add("arc-hidden");

    // 5) 插入「沿用第 1 步」摘要（放在標題下方）
    var box = document.createElement("div");
    box.id = "arcSync";
    box.className = "arcsync";
    var hd0 = card.querySelector(".cardhd");
    if (hd0 && hd0.nextSibling) card.insertBefore(box, hd0.nextSibling);
    else card.insertBefore(box, card.firstChild);

    // 6) 卡片標題改為「歸檔設定（沿用第 1 步）」
    var h2 = card.querySelector(".cardhd h2");
    if (h2) h2.textContent = "歸檔設定（沿用第 1 步）";

    card.setAttribute("data-slimmed", "1");
    return true;
  }

  function boot() {
    injectCss();
    var tries = 0;
    (function attempt() {
      tries++;
      var a = slimArchiveCard();
      var b = moveToggles();
      syncFields();
      if ((!a || !b) && tries < 40) setTimeout(attempt, 150);
    })();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }

  window.addEventListener("daily-staff-changed", function () { setTimeout(syncFields, 0); });
  window.addEventListener("storage", function (e) {
    if (!e || e.key === CUR_KEY) setTimeout(syncFields, 0);
  });
  // 第 1 步按「開始今日查驗」後也可能只改 DOM，定時輕量校正
  setInterval(syncFields, 2000);

  global.DriveArchiveSync = { sync: syncFields, readCur: readCur };
})(typeof window !== "undefined" ? window : this);
