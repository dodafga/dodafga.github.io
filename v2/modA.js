/* v2/modA.js — 模組 A：現場記錄與連拍動線優化（overlay）
 * 1. 出發前預排編號清單：一次輸入或區間展開（PLAT-7,9,2,4,6,8 / PLAT-1~8）
 * 2. 大型狀態按鈕：未查驗／已打卡／已完拍，單手點擊零打字
 * 3. 一鍵打卡：帶入預設人員（雙人並列）與時間戳，selected:true
 * 4. 相機確認畫面雙按鈕：「同號再拍一張」(_02/_03)、「完成並切下一號」
 * 5. 快捷照片說明標籤：監造及自主查驗 / 鋼筋籠搭接查驗 / 樁徑及高程檢測
 */
(function (global) {
  "use strict";

  var VERSION = "20261210a";
  var CAPTIONS = ["監造及自主查驗", "鋼筋籠搭接查驗", "樁徑及高程檢測"];
  var DEFAULT_PEOPLE = ["張旭程", "EP 陳秉恩"];

  function toast(m, k) {
    try { if (global.V2APP && global.V2APP.toast) return global.V2APP.toast(m, k); } catch (e) {}
  }
  function db() {
    try { return global.V2APP && global.V2APP.getDB ? global.V2APP.getDB() : null; } catch (e) { return null; }
  }
  function curSheet() {
    var d = db();
    if (!d || !d.sheets || !d.sheets.length) return null;
    for (var i = 0; i < d.sheets.length; i++) if (d.sheets[i].id === d.activeId) return d.sheets[i];
    return d.sheets[0];
  }
  function save() {
    try { localStorage.setItem("v2-sheets-v1", JSON.stringify(db())); } catch (e) {}
  }
  function uid() {
    return global.V2APP && global.V2APP.uid ? global.V2APP.uid()
      : String(Date.now()) + Math.random().toString(36).slice(2, 6);
  }
  function pad2(n) { return ("0" + n).slice(-2); }
  function nowStamp() {
    var d = new Date();
    return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate()) +
      " " + pad2(d.getHours()) + ":" + pad2(d.getMinutes());
  }
  function todayISO() {
    var d = new Date();
    return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
  }

  /* ============================================================
     編號清單解析：支援逗號、空白、頓號、區間 ~ 或 -
     "PLAT-7,9,2,4,6,8"  → PLAT-7 PLAT-9 PLAT-2 ...
     "PLAT-1~4"          → PLAT-1 PLAT-2 PLAT-3 PLAT-4
     "PLAT-1-4"          → 同上（尾端數字區間）
     ============================================================ */
  function parseNoList(input) {
    var raw = String(input == null ? "" : input).trim();
    if (!raw) return [];
    var out = [];
    var tokens = raw.split(/[,\uff0c\u3001;\uff1b\s]+/).filter(Boolean);
    tokens.forEach(function (tk) {
      // 區間：前綴 + 起 ~ 迄
      var m = /^(.*?)(\d+)\s*[~\uff5e\-\u2013]\s*(\d+)$/.exec(tk);
      if (m) {
        var pre = m[1] || "";
        var a = parseInt(m[2], 10), b = parseInt(m[3], 10);
        if (isFinite(a) && isFinite(b)) {
          var step = a <= b ? 1 : -1;
          for (var n = a; step > 0 ? n <= b : n >= b; n += step) {
            var v = pre + n;
            if (out.indexOf(v) < 0) out.push(v);
          }
          return;
        }
      }
      // 純數字：沿用前一個前綴
      if (/^\d+$/.test(tk)) {
        var lastPre = "";
        for (var i = out.length - 1; i >= 0; i--) {
          var mm = /^(.*?)(\d+)$/.exec(out[i]);
          if (mm) { lastPre = mm[1]; break; }
        }
        var v2 = lastPre + tk;
        if (out.indexOf(v2) < 0) out.push(v2);
        return;
      }
      if (out.indexOf(tk) < 0) out.push(tk);
    });
    return out;
  }

  /* 同前綴簡寫：["PLAT-7","PLAT-9","PLAT-2"] → "PLAT-7、9、2" */
  function shortNos(list) {
    var arr = (list || []).map(function (s) { return String(s || "").trim(); }).filter(Boolean);
    if (!arr.length) return "";
    var groups = [];
    arr.forEach(function (s) {
      var m = /^(.*?)(\d+)$/.exec(s);
      if (!m) { groups.push({ pre: null, raw: s }); return; }
      var pre = m[1], num = m[2];
      var g = null;
      for (var i = 0; i < groups.length; i++) if (groups[i].pre === pre) { g = groups[i]; break; }
      if (!g) { g = { pre: pre, nums: [] }; groups.push(g); }
      if (g.nums.indexOf(num) < 0) g.nums.push(num);
    });
    return groups.map(function (g) {
      if (g.pre === null) return g.raw;
      return g.pre + g.nums.join("\u3001");
    }).join("\u3001");
  }

  /* ============================================================
     狀態判定：未查驗 / 已打卡 / 已完拍
     ============================================================ */
  function statusOf(sh, rec) {
    if (!rec) return "none";
    var hasTime = !!(rec.checkTime || rec.date);
    var hasPeople = !!(rec.insp || rec.sup);
    var nPhoto = 0;
    (sh.photos || []).forEach(function (g) {
      if (String(g.place || "") === String(rec.no || "") && String(g.date || "") === String(rec.date || "")) {
        nPhoto += (g.imgs || []).length;
      }
    });
    if (nPhoto > 0) return "done";
    if (hasTime && hasPeople) return "checked";
    return "none";
  }
  var STATUS_LABEL = { none: "\u672a\u67e5\u9a57", checked: "\u5df2\u6253\u5361", done: "\u5df2\u5b8c\u62cd" };

  /* ============================================================
     UI：預排編號面板（插在查驗記錄表上方）
     ============================================================ */
  /* 輸入狀態暫存：每次 render 卡片會整塊重建，若不保留就使使用者打到一半的編號會消失
     （實測：填入 PLAT-7,9,... 後按建立，render 一跑輸入框就變空）。 */
  var uiState = { pre: "", insp: DEFAULT_PEOPLE[0], sup: DEFAULT_PEOPLE[1] };

  function buildPanel(sh) {
    var wrap = document.createElement("div");
    wrap.className = "subcard moda-card";
    wrap.id = "modaCard";

    /* 新表預設會有一列空白列 → 不列成按鈕，避免工地誤點「（未填）」 */
    var recs = (sh.records || []).filter(function (r) { return r && String(r.no || "").trim(); });
    var chips = recs.map(function (r, i) {
      var st = statusOf(sh, r);
      return '<button type="button" class="moda-chip ' + st + '" data-moda="pick" data-rid="' + r.id + '">' +
        '<span class="moda-no">' + esc(r.no || "\uff08\u672a\u586b\uff09") + '</span>' +
        '<span class="moda-st">' + STATUS_LABEL[st] + '</span></button>';
    }).join("");

    wrap.innerHTML =
      '<div class="subcard-h"><div class="subcard-t">\ud83d\udccb \u73fe\u5834\u67e5\u9a57\u52d5\u7dda</div>' +
      '<div class="spacer"></div><div class="badge sm">' + recs.length + ' \u500b\u7de8\u865f</div></div>' +
      '<div class="moda-pre"><label><span>\u9810\u6392\u7de8\u865f\uff08\u53ef\u9017\u865f\u6216\u5340\u9593\uff0c\u5982 PLAT-7,9,2 \u6216 PLAT-1~8\uff09</span>' +
      '<input type="text" id="modaPre" placeholder="PLAT-7,9,2,4,6,8" value="' + esc(uiState.pre) + '"></label>' +
      '<button type="button" class="btn primary sm" data-moda="pre">\u5c55\u958b\u4e26\u5efa\u7acb</button></div>' +
      '<div class="moda-people"><label><span>\u67e5\u9a57\u4eba\u54e1\uff08\u9810\u8a2d\uff09</span>' +
      '<input type="text" id="modaInsp" value="' + esc(uiState.insp) + '"></label>' +
      '<label><span>\u5354\u540c\uff08\u9078\u586b\uff09</span>' +
      '<input type="text" id="modaSup" value="' + esc(uiState.sup) + '"></label></div>' +
      '<div class="moda-grid">' + (chips || '<div class="muted-sm">\u5c1a\u7121\u7de8\u865f\uff0c\u8acb\u5148\u5728\u4e0a\u65b9\u8f38\u5165\u4e26\u6309\u300c\u5c55\u958b\u4e26\u5efa\u7acb\u300d\u3002</div>') + '</div>';
    return wrap;
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" }[c];
    });
  }

  function injectPanel() {
    var d = db();
    if (!d || d.page !== "sheet") {
      var old0 = document.getElementById("modaCard");
      if (old0) old0.remove();
      return;
    }
    var sh = curSheet();
    if (!sh) return;
    var main = document.getElementById("main");
    if (!main) return;
    var old = document.getElementById("modaCard");
    var tbl = main.querySelector("table.rec-tbl");
    if (!tbl) return;
    /* 20261218c：內容未變就不重建，避免每次 mutation 重繪造成畫面抖動 */
    var sig = (sh.id || "") + "|" + (sh.records || []).map(function (r) {
      return (r.id || "") + ":" + (r.no || "") + ":" + statusOf(sh, r);
    }).join(",") + "|" + uiState.pre + "|" + uiState.insp + "|" + uiState.sup;
    if (old && old.getAttribute("data-moda-sig") === sig) return;
    if (old) old.remove();
    var host = tbl.closest(".subcard") || tbl.parentNode;
    var card = buildPanel(sh);
    card.setAttribute("data-moda-sig", sig);
    if (host && host.parentNode) host.parentNode.insertBefore(card, host);
    else main.appendChild(card);
  }

  /* ============================================================
     一鍵打卡
     ============================================================ */
  function punch(sh, rec) {
    if (!rec) return;
    var insp = (document.getElementById("modaInsp") || {}).value || DEFAULT_PEOPLE[0];
    var sup = (document.getElementById("modaSup") || {}).value || "";
    uiState.insp = insp;
    uiState.sup = sup;
    if (!rec.date) rec.date = todayISO();
    rec.insp = insp;
    rec.sup = sup;
    rec.checkTime = nowStamp();
    /* SPEC-20261218a 規格二：同步寫入新欄位（inspectTime / inspectors[]） */
    rec.inspectTime = rec.checkTime;
    rec.inspectors = [insp, sup].filter(Boolean);
    rec.selected = true;
    if (sh && sh.header) sh.header.status = "inspecting";
    save();
    try { if (global.V2APP && global.V2APP.render) global.V2APP.render(); } catch (e) {}
    toast("\u2713 " + (rec.no || "\u672c\u7b46") + " \u5df2\u6253\u5361 " + rec.checkTime + "\uff08" + insp + (sup ? "\u3001" + sup : "") + "\uff09");
  }

  /* ============================================================
     相機確認畫面：雙按鈕 + 快捷 caption
     ============================================================ */
  function camState() {
    try { return global.CAM && global.CAM.state ? global.CAM.state() : null; } catch (e) { return null; }
  }
  function nextRecNo(sh, curNo) {
    var recs = (sh.records || []).filter(function (r) { return r && r.no; });
    if (!recs.length) return "";
    var idx = -1;
    for (var i = 0; i < recs.length; i++) if (String(recs[i].no) === String(curNo)) { idx = i; break; }
    if (idx < 0) return recs[0].no;
    return recs[(idx + 1) % recs.length].no;
  }

  function patchReview() {
    var rv = document.getElementById("camRv");
    if (!rv || rv.getAttribute("data-moda") === "1") return;
    rv.setAttribute("data-moda", "1");

    var acts = rv.querySelector(".camrv-acts");
    if (!acts) return;

    // 快捷 caption 列
    var capBar = document.createElement("div");
    capBar.className = "moda-caps";
    capBar.innerHTML = CAPTIONS.map(function (c, i) {
      return '<button type="button" class="moda-cap' + (i === 0 ? " on" : "") + '" data-moda="cap" data-cap="' + esc(c) + '">' + esc(c) + '</button>';
    }).join("");
    acts.parentNode.insertBefore(capBar, acts);

    // 兩顆大按鈕
    var more = document.createElement("button");
    more.type = "button";
    more.className = "camrv-btn moda-more";
    more.setAttribute("data-moda", "more");
    more.textContent = "\ud83d\udcf7 \u540c\u865f\u518d\u62cd\u4e00\u5f35";

    var next = document.createElement("button");
    next.type = "button";
    next.className = "camrv-btn moda-next";
    next.setAttribute("data-moda", "next");
    next.textContent = "\u27a1 \u5b8c\u6210\u4e26\u5207\u4e0b\u4e00\u865f";

    acts.appendChild(more);
    acts.appendChild(next);
  }

  function applyCaption(cap) {
    var st = camState();
    if (!st || !st.staging || !st.staging.length) return;
    var idx = typeof st.stgIdx === "number" ? st.stgIdx : st.staging.length - 1;
    var it = st.staging[idx];
    if (it) it.caption = cap;
    toast("\u5df2\u6a19\u8a3b\uff1a" + cap);
  }

  function shootAgain() {
    var st = camState();
    if (!st) return;
    // 不歸檔，只收起確認畫面 → 暫存區保留，回到相機繼續拍同一號
    var rv = document.getElementById("camRv");
    if (rv) rv.classList.remove("on");
    try {
      if (global.CAM && global.CAM.openCam) global.CAM.openCam();
    } catch (e) {}
    var n = (st.staging || []).length;
    toast("\u540c\u865f\u518d\u62cd\uff1a\u5df2\u4fdd\u7559 " + n + " \u5f35\uff0c\u4e0b\u4e00\u5f35\u70ba _0" + Math.min(99, n + 1) + ".jpg");
  }

  function finishAndNext() {
    var sh = curSheet();
    var st = camState();
    var curNo = st && st.recNo ? st.recNo : "";
    // 先歸檔目前這批：走主檔既有的「✓ 保留並歸檔」按鈕，確保流程與手動一致
    try {
      var keep = document.getElementById("camRvKeep");
      if (keep) keep.click();
      else if (global.CAM && global.CAM.commit) global.CAM.commit();
    } catch (e) {}
    var nxt = sh ? nextRecNo(sh, curNo) : "";
    if (!nxt) { toast("\u5df2\u7121\u4e0b\u4e00\u500b\u7de8\u865f"); return; }
    // 切到下一號並重開相機
    setTimeout(function () {
      var sh2 = curSheet();
      if (!sh2) return;
      var rec = (sh2.records || []).filter(function (r) { return String(r.no) === String(nxt); })[0];
      if (rec) {
        rec.checkTime = nowStamp();
        rec.selected = true;
        if (!rec.date) rec.date = todayISO();
        save();
      }
      try {
        if (global.CAM && global.CAM.enterRecord) {
          global.CAM.enterRecord(sh2.id, rec ? rec.id : null).then(function () {
            try { if (global.CAM && global.CAM.openCam) global.CAM.openCam(); } catch (e) {}
          });
        }
      } catch (e) {}
      toast("\u27a1 \u5df2\u5207\u5230\u4e0b\u4e00\u865f\uff1a" + nxt);
    }, 600);
  }

  /* ============================================================
     事件
     ============================================================ */
  document.addEventListener("click", function (ev) {
    var el = ev.target && ev.target.closest ? ev.target.closest("[data-moda]") : null;
    if (!el) return;
    var act = el.getAttribute("data-moda");

    if (act === "pre") {
      ev.preventDefault();
      var sh = curSheet();
      if (!sh) return;
      var inp = document.getElementById("modaPre");
      var list = parseNoList(inp ? inp.value : "");
      if (!list.length) { toast("\u8acb\u8f38\u5165\u81f3\u5c11\u4e00\u500b\u7de8\u865f", "bad"); return; }
      var insp = (document.getElementById("modaInsp") || {}).value || DEFAULT_PEOPLE[0];
      var sup = (document.getElementById("modaSup") || {}).value || "";
      uiState.pre = inp ? inp.value : "";
      uiState.insp = insp;
      uiState.sup = sup;
      var made = 0, skip = 0;
      list.forEach(function (no) {
        var dup = (sh.records || []).some(function (r) { return String(r.no) === String(no); });
        if (dup) { skip++; return; }
        sh.records.push({
          id: uid(), date: todayISO(), insp: insp, sup: sup, no: no,
          checkTime: "", selected: false
        });
        made++;
      });
      save();
      try { if (global.V2APP && global.V2APP.render) global.V2APP.render(); } catch (e) {}
      toast("\u5df2\u5efa\u7acb " + made + " \u500b\u7de8\u865f" + (skip ? "\uff08\u7565\u904e " + skip + " \u500b\u91cd\u8907\uff09" : ""));
      return;
    }

    if (act === "pick") {
      ev.preventDefault();
      var sh2 = curSheet();
      if (!sh2) return;
      var rid = el.getAttribute("data-rid");
      var rec = (sh2.records || []).filter(function (r) { return r.id === rid; })[0];
      punch(sh2, rec);
      return;
    }

    if (act === "cap") {
      ev.preventDefault();
      Array.prototype.forEach.call(document.querySelectorAll(".moda-cap"), function (b) { b.classList.remove("on"); });
      el.classList.add("on");
      applyCaption(el.getAttribute("data-cap"));
      return;
    }

    if (act === "more") { ev.preventDefault(); shootAgain(); return; }
    if (act === "next") { ev.preventDefault(); finishAndNext(); return; }
  }, true);

  /* ============================================================
     boot
     ============================================================ */
  var pending = null;
  function schedule() {
    if (pending) return;
    pending = setTimeout(function () {
      pending = null;
      try { injectPanel(); } catch (e) {}
      try { patchReview(); } catch (e) {}
    }, 80);
  }
  function boot() {
    var main = document.getElementById("main");
    if (main && global.MutationObserver) {
      new MutationObserver(schedule).observe(main, { childList: true, subtree: true });
    }
    schedule();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();

  global.V2MODA = {
    version: VERSION,
    parseNoList: parseNoList,
    shortNos: shortNos,
    statusOf: statusOf,
    CAPTIONS: CAPTIONS,
    DEFAULT_PEOPLE: DEFAULT_PEOPLE
  };
})(typeof window !== "undefined" ? window : this);
