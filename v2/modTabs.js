/* v2/modTabs.js — 版面重做：依流程圖三階段分頁（SPEC-20261218b）
 * 3 分頁：① 報驗（前一天）／② 查驗（當日）／③ 打包（查驗後）
 * 設定（表頭欄位、檢驗項目範本、表識別、資料表結構）改由頁首 ⚙ 開啟，不佔分頁。
 * 原則：只改父節點與顯示，不改既有 id/class/CSS 變數；overlay（相機、抓圖）不搬。
 * 必須排在 modA.js / modC.js 之前載入。
 */
(function (global) {
  "use strict";

  var VERSION = "20261218b";
  var TABS = [
    { id: "t1", icon: "📤", label: "報驗", sub: "前一天" },
    { id: "t2", icon: "📷", label: "查驗", sub: "當日" },
    { id: "t3", icon: "📦", label: "打包", sub: "查驗後" }
  ];
  var STAGE = {
    t1: { no: "階段 1", when: "前一天", what: "勾選隔天要查驗的編號 → 設定預定時間 → 產 PNG 通知監造" },
    t2: { no: "階段 2", when: "查驗當日", what: "鎖定編號 → 一鍵打卡 → 填實測尺寸 → 拍照／同步 APP 照片" },
    t3: { no: "階段 3", when: "查驗後", what: "匯出前健檢 → 一鍵匯出全套 ZIP → 回填監造編號並鎖定" }
  };
  var cur = "t1";
  var setMode = false;
  var curNo = "";
  var listeners = [];

  function db() { try { return global.V2APP && global.V2APP.getDB ? global.V2APP.getDB() : null; } catch (e) { return null; } }
  function curSheet() {
    var d = db();
    if (!d || !d.sheets || !d.sheets.length) return null;
    for (var i = 0; i < d.sheets.length; i++) if (d.sheets[i].id === d.activeId) return d.sheets[i];
    return d.sheets[0];
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" }[c];
    });
  }
  function toast(m, k) { try { if (global.V2APP && global.V2APP.toast) global.V2APP.toast(m, k); } catch (e) {} }
  function save() { try { localStorage.setItem("v2-sheets-v1", JSON.stringify(db())); } catch (e) {} }

  /* ============================================================
     分頁列（3 項）＋ 頁首設定齒輪
     ============================================================ */
  function ensureBar() {
    var bar = document.getElementById("tabBar");
    if (bar) return bar;
    bar = document.createElement("nav");
    bar.id = "tabBar";
    bar.className = "v2-tabbar";
    bar.setAttribute("role", "tablist");
    bar.innerHTML = TABS.map(function (t) {
      return '<button type="button" class="v2-tab" role="tab" data-v2tab="' + t.id + '">' +
        '<span class="v2-tab-ico">' + t.icon + '</span>' +
        '<span class="v2-tab-tx">' + t.label + '</span>' +
        '<span class="v2-tab-sub">' + t.sub + '</span></button>';
    }).join("");
    document.body.appendChild(bar);
    bar.addEventListener("click", function (ev) {
      var b = ev.target && ev.target.closest ? ev.target.closest("[data-v2tab]") : null;
      if (!b) return;
      ev.preventDefault();
      setMode = false;
      show(b.getAttribute("data-v2tab"));
    });
    return bar;
  }
  function ensureGear() {
    if (document.getElementById("v2Gear")) return;
    var row = document.querySelector(".top-row");
    if (!row) return;
    var b = document.createElement("button");
    b.type = "button";
    b.id = "v2Gear";
    b.className = "v2-gear";
    b.title = "設定（表頭欄位／檢驗項目範本／表識別）";
    b.setAttribute("aria-label", "設定");
    b.textContent = "⚙";
    b.addEventListener("click", function (ev) {
      ev.preventDefault();
      setMode = !setMode;
      apply();
      try { global.scrollTo({ top: 0, behavior: "smooth" }); } catch (e) {}
    });
    var spacer = row.querySelector(".top-spacer");
    if (spacer && spacer.nextSibling) row.insertBefore(b, spacer.nextSibling);
    else row.appendChild(b);
  }
  function paintBar() {
    var bar = ensureBar();
    Array.prototype.forEach.call(bar.querySelectorAll("[data-v2tab]"), function (b) {
      var on = !setMode && b.getAttribute("data-v2tab") === cur;
      b.classList.toggle("on", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
    });
    var g = document.getElementById("v2Gear");
    if (g) g.classList.toggle("on", setMode);
  }

  /* ============================================================
     區塊分類：依 DOM 特徵把既有區塊歸到 3 分頁或設定
     ============================================================ */
  function classify(el) {
    if (!el || el.nodeType !== 1) return null;
    if (el.id === "v2StageHint") return "hint";
    if (el.id === "v2SetBar") return "setbar";
    if (el.id === "modaCard") return "t2";
    if (el.id === "modcBar") return "t3";
    if (el.id === "cpSheetIdCard") return "set";
    if (el.id === "v2P2" || el.id === "v2P2Prev") return "t1";
    if (el.id === "v2P3" || el.id === "v2Dim") return "t2";
    if (el.id === "v2P4") return "t3";
    if (el.id === "v2P5") return "set";
    if (el.classList.contains("cp-toolbar")) return "t2";
    if (el.classList.contains("edit-panel")) return "set";
    if (el.classList.contains("cam-entry")) return "t2";
    if (el.classList.contains("btnrow")) return "t3";
    if (el.classList.contains("v2-block")) return el.getAttribute("data-v2-block");
    if (el.classList.contains("subcard")) {
      var t = (el.querySelector(".subcard-t") || {}).textContent || "";
      if (t.indexOf("表頭") >= 0) return "t1";
      if (t.indexOf("查驗記錄表") >= 0) return "t1";
      if (t.indexOf("第一層") >= 0) return "set";
      if (t.indexOf("第二層") >= 0) return "t2";
      if (t.indexOf("材料管控表") >= 0) return "t2";
      if (t.indexOf("請驗") >= 0) return "t1";
      if (t.indexOf("現場查驗") >= 0) return "t2";
      if (t.indexOf("打包") >= 0) return "t3";
      if (t.indexOf("常用檢驗") >= 0) return "set";
    }
    return null;
  }

  /* 各分頁內的前後順序（數字小者在上） */
  function ordOf(el, tab) {
    if (el.id === "v2StageHint") return 0;
    if (el.id === "v2SetBar") return 0;
    if (tab === "t1") {
      if (el.classList.contains("subcard") && (el.querySelector(".subcard-t") || {}).textContent.indexOf("表頭") >= 0) return 1;
      if (el.classList.contains("subcard") && (el.querySelector(".subcard-t") || {}).textContent.indexOf("查驗記錄表") >= 0) return 2;
      if (el.id === "v2P2") return 3;
      if (el.id === "v2P2Prev") return 4;
    }
    if (tab === "t2") {
      if (el.id === "v2P3") return 1;
      if (el.id === "modaCard") return 2;
      if (el.id === "v2Dim") return 3;
      if (el.classList.contains("subcard") && (el.querySelector(".subcard-t") || {}).textContent.indexOf("第二層") >= 0) return 4;
      if (el.classList.contains("cam-entry")) return 5;
      if (el.classList.contains("cp-toolbar")) return 6;
      if (el.classList.contains("subcard") && (el.querySelector(".subcard-t") || {}).textContent.indexOf("材料管控表") >= 0) return 7;
    }
    if (tab === "t3") {
      if (el.id === "modcBar") return 1;
      if (el.id === "v2P4") return 2;
      if (el.classList.contains("btnrow")) return 3;
    }
    if (tab === "set") {
      if (el.classList.contains("edit-panel")) return 1;
      if (el.id === "cpSheetIdCard") return 2;
      if (el.classList.contains("subcard") && (el.querySelector(".subcard-t") || {}).textContent.indexOf("第一層") >= 0) return 3;
      if (el.id === "v2P5") return 4;
    }
    return 50;
  }

  function ensureHint(body) {
    var el = document.getElementById("v2StageHint");
    if (!el) {
      el = document.createElement("div");
      el.id = "v2StageHint";
      el.className = "v2-stage-hint";
      body.insertBefore(el, body.firstChild);
    }
    if (setMode) {
      el.innerHTML = '<div class="v2-sh-no">⚙ 設定</div>' +
        '<div class="v2-sh-tx">表頭欄位、檢驗項目範本、表識別與資料表結構。改完按右上角 ⚙ 或下方「返回」回到工作流程。</div>';
    } else {
      var s = STAGE[cur] || STAGE.t1;
      el.innerHTML = '<div class="v2-sh-no">' + s.no + ' · ' + s.when + '</div>' +
        '<div class="v2-sh-tx">' + s.what + '</div>';
    }
    return el;
  }
  function ensureSetBar(body) {
    var el = document.getElementById("v2SetBar");
    if (!el) {
      el = document.createElement("div");
      el.id = "v2SetBar";
      el.className = "v2-setbar";
      el.innerHTML = '<button type="button" class="btn ghost sm" data-v2act="backflow">← 返回工作流程</button>' +
        '<span class="v2-setbar-tx">設定模式（不佔分頁）</span>';
      body.insertBefore(el, body.firstChild);
    }
    return el;
  }

  function apply() {
    var d = db();
    if (!d) return;
    var main = document.getElementById("main");
    if (!main) return;
    ensureGear();
    paintBar();
    /* 非記錄表頁面（forms/info/cam/cloud）不套分頁過濾，分頁列隱藏 */
    if (d.page !== "sheet") {
      var tb = document.getElementById("tabBar");
      if (tb) tb.classList.add("v2-hidden");
      var g0 = document.getElementById("v2Gear");
      if (g0) g0.classList.add("v2-hidden");
      Array.prototype.forEach.call(main.querySelectorAll("[data-v2-block]"), function (el) {
        el.classList.remove("v2-hidden");
      });
      return;
    }
    var tb2 = document.getElementById("tabBar");
    if (tb2) tb2.classList.remove("v2-hidden");
    var g1 = document.getElementById("v2Gear");
    if (g1) g1.classList.remove("v2-hidden");
    var card = main.querySelector("section.card");
    if (!card) return;
    var body = card.querySelector(".card-b") || card;
    ensureHint(body);
    if (setMode) ensureSetBar(body);
    var kids = Array.prototype.slice.call(body.children);
    kids.forEach(function (el) {
      var tab = classify(el);
      if (!tab) return;
      if (tab === "hint") { el.classList.remove("v2-hidden"); return; }
      if (tab === "setbar") { el.classList.toggle("v2-hidden", !setMode); return; }
      el.setAttribute("data-v2-block", tab);
      var show = setMode ? (tab === "set") : (tab === cur);
      el.classList.toggle("v2-hidden", !show);
    });
    var head = card.querySelector(".card-h");
    if (head) head.classList.remove("v2-hidden");
    reorder(body);
    addRowCamButtons();
    applyLocked(body);
  }

  /* 規格 2.3：status=locked → 唯讀（不隱藏區塊，只停用輸入） */
  function applyLocked(body) {
    var sh = curSheet();
    if (!sh) return;
    var locked = (global.V2DATA && global.V2DATA.status(sh)) === "locked";
    var els = body.querySelectorAll("input, select, textarea");
    Array.prototype.forEach.call(els, function (el) {
      if (el.closest("#v2P4")) return;          /* 打包頁仍可重新下載 ZIP */
      if (el.getAttribute("data-v2act") === "unlock") return;
      if (locked) { el.setAttribute("disabled", "disabled"); el.classList.add("v2-ro"); }
      else if (el.classList.contains("v2-ro")) { el.removeAttribute("disabled"); el.classList.remove("v2-ro"); }
    });
  }

  /* 列操作新增「拍這號」（Deep Link），不改既有按鈕 */
  function addRowCamButtons() {
    var rows = document.querySelectorAll("table.rec-tbl tbody tr");
    Array.prototype.forEach.call(rows, function (tr) {
      if (tr.querySelector("[data-v2act='deep']")) return;
      var sel = tr.querySelector("select[data-act='rec-no'], input[data-act='rec-no']");
      var no = sel ? (sel.value || "") : "";
      if (!no) return;
      var cell = tr.querySelector("td.c:last-child") || tr.lastElementChild;
      if (!cell) return;
      var b = document.createElement("button");
      b.type = "button";
      b.className = "xbtn v2-cam-btn";
      b.setAttribute("data-v2act", "deep");
      b.setAttribute("data-no", no);
      b.title = "拍這號";
      b.textContent = "📷";
      cell.insertBefore(b, cell.firstChild);
    });
  }

  /* ============================================================
     新區塊：報驗批次 / 請驗單預覽 / 當前編號 / 打包 / 範本
     ============================================================ */
  function block(id, tab, html) {
    var el = document.getElementById(id);
    if (!el) {
      el = document.createElement("div");
      el.id = id;
      el.className = "subcard v2-block";
      el.setAttribute("data-v2-block", tab);
    }
    el.innerHTML = html;
    return el;
  }

  function renderP2(sh) {
    var h = sh.header || {};
    var recs = (sh.records || []).filter(function (r) { return r && r.no && r.selected !== false; });
    var nos = recs.map(function (r) { return r.no; });
    var short = global.V2MODC && global.V2MODC.shortNos ? global.V2MODC.shortNos(nos) : nos.join("、");
    var st = (global.V2DATA && global.V2DATA.status(sh)) || "draft";
    var stLabel = (global.V2DATA && global.V2DATA.STATUS_LABEL[st]) || st;
    var html =
      '<div class="subcard-h"><div class="subcard-t">📤 請驗批次</div>' +
      '<div class="spacer"></div><div class="badge sm">' + recs.length + ' 個編號</div></div>' +
      '<div class="v2-kv"><span>勾選編號</span><b>' + (esc(short) || "—") + '</b></div>' +
      '<div class="v2-kv"><span>目前狀態</span><b class="v2-st v2-st-' + st + '">' + esc(stLabel) + '</b></div>' +
      '<div class="v2-row"><label class="proj-fld"><span>預定查驗時間</span>' +
      '<input class="cell-input" type="datetime-local" data-v2act="sched" value="' + esc(h.scheduledTime || "") + '"></label>' +
      '<label class="proj-fld"><span>申請日期</span>' +
      '<input class="cell-input" type="date" data-v2act="apply" value="' + esc(h.applyDate || "") + '"></label></div>' +
      '<div class="v2-acts">' +
      '<button type="button" class="btn primary sm" data-v2act="png">🖼 一鍵轉 PNG／分享</button>' +
      '<button type="button" class="btn ghost sm" data-v2act="notified">✓ 標記已報驗</button>' +
      '<button type="button" class="btn ghost sm" data-v2act="draft">↩ 撤回為草稿</button>' +
      '</div>' +
      '<div class="v2-hint">請驗單預覽在下方；PNG 由本機 html2canvas 產生，不依賴 CDN。</div>';
    return block("v2P2", "t1", html);
  }

  function renderP2Prev(sh) {
    var el = document.getElementById("v2P2Prev");
    if (!el) {
      el = document.createElement("div");
      el.id = "v2P2Prev";
      el.className = "subcard v2-block";
      el.setAttribute("data-v2-block", "t1");
    }
    var inner = (global.V2MODPNG && global.V2MODPNG.buildPreview)
      ? global.V2MODPNG.buildPreview(sh)
      : '<div class="tbl-empty boxed">預覽模組未載入。</div>';
    el.innerHTML = '<div class="subcard-h"><div class="subcard-t">📄 F-24-19 請驗單預覽</div>' +
      '<div class="spacer"></div><div class="badge sm">A4 直式</div></div>' +
      '<div class="v2-prev-wrap">' + inner + '</div>';
    return el;
  }

  function renderP3(sh) {
    var recs = (sh.records || []).filter(function (r) { return r && r.no; });
    var selNo = curNo || (recs[0] && recs[0].no) || "";
    var rec = recs.filter(function (r) { return String(r.no) === String(selNo); })[0] || recs[0] || null;
    var opts = recs.map(function (r) {
      return '<option value="' + esc(r.no) + '"' + (rec && r.no === rec.no ? " selected" : "") + '>' + esc(r.no) + '</option>';
    }).join("");
    var html =
      '<div class="subcard-h"><div class="subcard-t">📷 當前查驗編號</div>' +
      '<div class="spacer"></div><div class="badge sm">' + recs.length + ' 個</div></div>' +
      '<div class="v2-row"><label class="proj-fld"><span>鎖定編號</span>' +
      '<select class="cell-input sel" data-v2act="curno">' + (opts || '<option value="">— 尚無編號 —</option>') + '</select></label>' +
      '<label class="proj-fld"><span>區域／方位</span>' +
      '<input class="cell-input" data-v2act="zone" value="' + esc(rec ? rec.zone || "" : "") + '" placeholder="例：A 區"></label></div>' +
      '<div class="v2-acts">' +
      '<button type="button" class="btn primary sm" data-v2act="punch">⏱ 一鍵打卡</button>' +
      '<button type="button" class="btn ghost sm" data-v2act="deep">📱 拍這號</button>' +
      '<button type="button" class="btn ghost sm" data-v2act="sync">☁ 同步 APP 照片</button>' +
      '</div>' +
      '<div class="v2-hint">打卡會寫入 inspectTime、inspectors[] 並把狀態切為「查驗中」。</div>';
    return block("v2P3", "t2", html);
  }

  function renderP4(sh) {
    var h = sh.header || {};
    var st = (global.V2DATA && global.V2DATA.status(sh)) || "draft";
    var html =
      '<div class="subcard-h"><div class="subcard-t">📦 打包歸檔</div>' +
      '<div class="spacer"></div><div class="badge sm">' + esc(st) + '</div></div>' +
      '<div class="v2-row"><label class="proj-fld"><span>監造簽收編號（officialNo）</span>' +
      '<input class="cell-input" data-v2act="official" value="' + esc(h.officialNo || "") + '" placeholder="例：115-12-001"></label></div>' +
      '<div class="v2-acts">' +
      '<button type="button" class="btn primary sm" data-v2act="lock">🔒 回填並鎖定歸檔</button>' +
      '<button type="button" class="btn ghost sm" data-v2act="unlock">🔓 解鎖（需二次確認）</button>' +
      '</div>' +
      '<div class="v2-hint">鎖定後狀態為「已核章歸檔（唯讀）」，僅可重新下載 ZIP。</div>';
    return block("v2P4", "t3", html);
  }

  function renderP5(sh) {
    var cfg = global.V2_TPL_CONFIG || { templates: {} };
    var names = Object.keys(cfg.templates || {});
    var item = (sh.project && sh.project.item) || "";
    var html =
      '<div class="subcard-h"><div class="subcard-t">🧪 常用檢驗項目範本</div>' +
      '<div class="spacer"></div><div class="badge sm">' + names.length + ' 組</div></div>' +
      '<div class="v2-hint">依工項「' + esc(item || "（未填）") + '」帶出空白輸入格；新增工項只需改 tpl-config.js。</div>' +
      '<div class="v2-acts"><button type="button" class="btn sm" data-v2act="applytpl">📥 套用範本到本表</button></div>';
    return block("v2P5", "set", html);
  }

  function injectBlocks() {
    var d = db();
    if (!d || d.page !== "sheet") return;
    var sh = curSheet();
    if (!sh) return;
    var main = document.getElementById("main");
    if (!main) return;
    var card = main.querySelector("section.card");
    if (!card) return;
    var body = card.querySelector(".card-b") || card;

    var p2 = renderP2(sh), p2p = renderP2Prev(sh), p3 = renderP3(sh), p4 = renderP4(sh), p5 = renderP5(sh);
    if (!p2.parentNode) body.insertBefore(p2, body.firstChild);
    if (!p2p.parentNode) body.insertBefore(p2p, p2.nextSibling);
    if (!p3.parentNode) body.insertBefore(p3, p2p.nextSibling);
    if (!p4.parentNode) body.insertBefore(p4, p3.nextSibling);
    if (!p5.parentNode) body.appendChild(p5);
    reorder(body);
  }

  /* 依分頁順序重排 body 子節點（同分頁內依 ordOf） */
  function reorder(body) {
    var order = { hint: 0, setbar: 1, t1: 2, t2: 3, t3: 4, set: 5 };
    var kids = Array.prototype.slice.call(body.children);
    var keyed = kids.map(function (el, i) {
      var t = el.getAttribute("data-v2-block") || "";
      return { el: el, k: order[t] == null ? 9 : order[t], o: ordOf(el, t), i: i };
    });
    keyed.sort(function (a, b) { return a.k - b.k || a.o - b.o || a.i - b.i; });
    var changed = keyed.some(function (x, i) { return x.el !== kids[i]; });
    if (!changed) return;
    keyed.forEach(function (x) { body.appendChild(x.el); });
  }

  /* ============================================================
     事件
     ============================================================ */
  function recOf(sh, no) {
    return (sh.records || []).filter(function (r) { return String(r.no) === String(no); })[0] || null;
  }
  function nowStamp() {
    var d = new Date(), p = function (n) { return ("0" + n).slice(-2); };
    return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) + " " + p(d.getHours()) + ":" + p(d.getMinutes());
  }
  function todayISO() {
    var d = new Date(), p = function (n) { return ("0" + n).slice(-2); };
    return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate());
  }

  document.addEventListener("click", function (ev) {
    var el = ev.target && ev.target.closest ? ev.target.closest("[data-v2act]") : null;
    if (!el) return;
    var act = el.getAttribute("data-v2act");
    if (act === "backflow") { ev.preventDefault(); setMode = false; apply(); return; }
    var sh = curSheet();
    if (!sh) return;
    sh.header = sh.header || {};

    if (act === "notified") { ev.preventDefault(); sh.header.status = "notified"; save(); rerender(); toast("✓ 狀態已切換為「已報驗」"); return; }
    if (act === "draft") { ev.preventDefault(); sh.header.status = "draft"; save(); rerender(); toast("↩ 已撤回為草稿"); return; }
    if (act === "punch") {
      ev.preventDefault();
      var no = curNo || ((sh.records || [])[0] || {}).no;
      var rec = recOf(sh, no);
      if (!rec) { toast("請先選擇編號", "bad"); return; }
      rec.inspectTime = nowStamp();
      if (!rec.date) rec.date = todayISO();
      rec.selected = true;
      var insp = (document.getElementById("modaInsp") || {}).value || "";
      var sup = (document.getElementById("modaSup") || {}).value || "";
      if (insp) rec.insp = insp;
      if (sup) rec.sup = sup;
      rec.inspectors = [rec.insp, rec.sup].filter(Boolean);
      sh.header.status = "inspecting";
      save(); rerender();
      toast("✓ " + rec.no + " 已打卡 " + rec.inspectTime);
      return;
    }
    if (act === "deep") {
      ev.preventDefault();
      var no2 = el.getAttribute("data-no") || curNo || ((sh.records || [])[0] || {}).no || "";
      var url = "timecam://capture?sheet=" + encodeURIComponent(sh.sheetId || "") + "&no=" + encodeURIComponent(no2);
      var t0 = Date.now();
      try { global.location.href = url; } catch (e) {}
      setTimeout(function () {
        if (Date.now() - t0 < 1600) toast("未偵測到時間相機 APP，請改用 APP 內選號", "bad");
      }, 1500);
      return;
    }
    if (act === "sync") {
      ev.preventDefault();
      if (global.V2CLOUDPICK && global.V2CLOUDPICK.grabBatch) global.V2CLOUDPICK.grabBatch(sh);
      else toast("抓圖模組未載入", "bad");
      return;
    }
    if (act === "lock") {
      ev.preventDefault();
      sh.header.status = "locked";
      save(); rerender();
      toast("🔒 已鎖定歸檔");
      return;
    }
    if (act === "unlock") {
      ev.preventDefault();
      if (!global.confirm("解鎖後可再編輯，確定要解鎖嗎？")) return;
      sh.header.status = "inspecting";
      sh.header.unlockedAt = nowStamp();
      save(); rerender();
      toast("🔓 已解鎖");
      return;
    }
    if (act === "applytpl") {
      ev.preventDefault();
      if (global.V2MODDIM && global.V2MODDIM.applyTemplate) global.V2MODDIM.applyTemplate(sh);
      return;
    }
    if (act === "png") {
      ev.preventDefault();
      if (global.V2MODPNG && global.V2MODPNG.exportPng) global.V2MODPNG.exportPng(sh);
      else toast("PNG 模組未載入", "bad");
      return;
    }
  }, true);

  document.addEventListener("change", function (ev) {
    var t = ev.target;
    if (!t || !t.getAttribute) return;
    var act = t.getAttribute("data-v2act");
    if (!act) return;
    var sh = curSheet();
    if (!sh) return;
    sh.header = sh.header || {};
    if (act === "sched") { sh.header.scheduledTime = t.value; save(); }
    else if (act === "apply") { sh.header.applyDate = t.value; save(); }
    else if (act === "official") { sh.header.officialNo = t.value; save(); }
    else if (act === "curno") { curNo = t.value; rerender(); }
    else if (act === "zone") {
      var rec = recOf(sh, curNo || ((sh.records || [])[0] || {}).no);
      if (rec) { rec.zone = t.value; save(); }
    }
  });

  function rerender() {
    try { if (global.V2APP && global.V2APP.render) global.V2APP.render(); } catch (e) {}
    setTimeout(apply, 30);
  }

  /* ============================================================
     對外 API
     ============================================================ */
  function show(id) {
    if (!TABS.some(function (t) { return t.id === id; })) return;
    cur = id;
    setMode = false;
    apply();
    listeners.forEach(function (cb) { try { cb(id); } catch (e) {} });
    try { global.scrollTo({ top: 0, behavior: "smooth" }); } catch (e) {}
  }
  function current() { return cur; }
  function onChange(cb) { if (typeof cb === "function") listeners.push(cb); }
  function openSettings() { setMode = true; apply(); }

  var pending = null;
  function schedule() {
    if (pending) return;
    pending = setTimeout(function () {
      pending = null;
      try { injectBlocks(); } catch (e) {}
      try { apply(); } catch (e) {}
      setTimeout(function () { try { apply(); } catch (e) {} }, 120);
    }, 70);
  }
  function boot() {
    ensureBar();
    ensureGear();
    var main = document.getElementById("main");
    if (main && global.MutationObserver) new MutationObserver(schedule).observe(main, { childList: true, subtree: true });
    schedule();
    /* 其他模組（modA/modC/cloudpick）會在稍後重插區塊，定期補套一次 */
    setInterval(function () { try { apply(); } catch (e) {} }, 600);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();

  global.V2TABS = { version: VERSION, show: show, current: current, onChange: onChange, TABS: TABS, apply: apply,
    openSettings: openSettings, isSettings: function () { return setMode; },
    curNo: function () { return curNo; }, setCurNo: function (v) { curNo = v || ""; } };
})(typeof window !== "undefined" ? window : this);
