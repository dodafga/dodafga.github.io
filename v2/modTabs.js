/* v2/modTabs.js — 20261218c 版面引擎（重寫）
 * 設計：不搬動 DOM、不重排節點；只標記 data-v2-stage / data-v2-ord，
 *       由 layout.css 依 body[data-v2-stage] 決定顯示與順序 → 零抖動。
 * 三階段：t1 報驗（前一天）／t2 查驗（當日）／t3 打包（查驗後）
 * 設定：頁首 ⚙ → 底部面板（set），不佔分頁。
 * 必須排在 modA.js / modC.js 之前載入。
 */
(function (global) {
  "use strict";

  var VERSION = "20261218c";
  var STAGES = [
    { id: "t1", no: "STEP 1", label: "報驗", sub: "前一天" },
    { id: "t2", no: "STEP 2", label: "查驗", sub: "當日" },
    { id: "t3", no: "STEP 3", label: "打包", sub: "查驗後" }
  ];
  var RIBBON = {
    t1: { b: "階段 1 · 前一天", t: "勾選隔天要查驗的編號 → 設定預定時間 → 產 PNG 通知監造" },
    t2: { b: "階段 2 · 查驗當日", t: "鎖定編號 → 一鍵打卡 → 填實測尺寸 → 拍照／同步 APP 照片" },
    t3: { b: "階段 3 · 查驗後", t: "匯出前健檢 → 一鍵匯出全套 ZIP → 回填監造編號並鎖定" },
    set: { b: "⚙ 設定", t: "表頭欄位、表識別、檢驗項目範本。改完按「返回工作流程」。" }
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
     階段列（sticky，位於 header 下方）
     ============================================================ */
  function ensureStageBar() {
    var bar = document.getElementById("v2StageBar");
    if (bar) return bar;
    bar = document.createElement("div");
    bar.id = "v2StageBar";
    bar.innerHTML =
      '<div class="v2-seg" role="tablist">' +
      STAGES.map(function (s) {
        return '<button type="button" class="v2-seg-btn" role="tab" data-v2stage="' + s.id + '">' +
          '<span class="s-no">' + s.no + '</span>' +
          '<span class="s-tx">' + s.label + '</span>' +
          '<span class="s-sub">' + s.sub + '</span></button>';
      }).join("") +
      '</div>' +
      '<div class="v2-ribbon" id="v2Ribbon"></div>';
    var top = document.querySelector("header.top");
    if (top && top.parentNode) top.parentNode.insertBefore(bar, top.nextSibling);
    else document.body.insertBefore(bar, document.body.firstChild);
    bar.addEventListener("click", function (ev) {
      var b = ev.target && ev.target.closest ? ev.target.closest("[data-v2stage]") : null;
      if (!b) return;
      ev.preventDefault();
      setMode = false;
      show(b.getAttribute("data-v2stage"));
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
    b.title = "設定";
    b.setAttribute("aria-label", "設定");
    b.textContent = "⚙";
    b.addEventListener("click", function (ev) {
      ev.preventDefault();
      setMode = !setMode;
      apply();
      try { global.scrollTo({ top: 0, behavior: "auto" }); } catch (e) {}
    });
    var spacer = row.querySelector(".top-spacer");
    if (spacer && spacer.nextSibling) row.insertBefore(b, spacer.nextSibling);
    else row.appendChild(b);
  }

  function ensureSetSheet() {
    var el = document.getElementById("v2SetSheet");
    if (el) return el;
    el = document.createElement("div");
    el.id = "v2SetSheet";
    el.innerHTML =
      '<div class="v2-sheet-grip"></div>' +
      '<div class="v2-sheet-row">' +
      '<div><div class="t">⚙ 設定模式</div><div class="s">表頭欄位／表識別／檢驗項目範本</div></div>' +
      '<div class="spacer"></div>' +
      '<button type="button" class="btn primary sm" data-v2act="backflow">← 返回工作流程</button>' +
      '</div>';
    document.body.appendChild(el);
    return el;
  }

  function paintChrome() {
    var bar = ensureStageBar();
    Array.prototype.forEach.call(bar.querySelectorAll("[data-v2stage]"), function (b) {
      var on = !setMode && b.getAttribute("data-v2stage") === cur;
      b.classList.toggle("on", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
    });
    var rb = document.getElementById("v2Ribbon");
    if (rb) {
      var r = RIBBON[setMode ? "set" : cur] || RIBBON.t1;
      rb.innerHTML = '<b>' + r.b + '</b><span>' + r.t + '</span>';
    }
    var g = document.getElementById("v2Gear");
    if (g) g.classList.toggle("on", setMode);
  }

  /* ============================================================
     區塊歸類（只設屬性，不搬 DOM）
     ============================================================ */
  function classify(el) {
    if (!el || el.nodeType !== 1) return null;
    if (el.id === "v2StageHint" || el.id === "v2SetBar") return null;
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

  function ordOf(el, stage) {
    if (stage === "t1") {
      if (el.classList.contains("subcard") && (el.querySelector(".subcard-t") || {}).textContent.indexOf("表頭") >= 0) return 1;
      if (el.classList.contains("subcard") && (el.querySelector(".subcard-t") || {}).textContent.indexOf("查驗記錄表") >= 0) return 2;
      if (el.id === "v2P2") return 3;
      if (el.id === "v2P2Prev") return 4;
    }
    if (stage === "t2") {
      if (el.id === "v2P3") return 1;
      if (el.id === "modaCard") return 2;
      if (el.id === "v2Dim") return 3;
      if (el.classList.contains("subcard") && (el.querySelector(".subcard-t") || {}).textContent.indexOf("第二層") >= 0) return 4;
      if (el.classList.contains("cam-entry")) return 5;
      if (el.classList.contains("cp-toolbar")) return 6;
      if (el.classList.contains("subcard") && (el.querySelector(".subcard-t") || {}).textContent.indexOf("材料管控表") >= 0) return 7;
    }
    if (stage === "t3") {
      if (el.id === "modcBar") return 1;
      if (el.id === "v2P4") return 2;
      if (el.classList.contains("btnrow")) return 3;
    }
    if (stage === "set") {
      if (el.classList.contains("edit-panel")) return 1;
      if (el.id === "cpSheetIdCard") return 2;
      if (el.classList.contains("subcard") && (el.querySelector(".subcard-t") || {}).textContent.indexOf("第一層") >= 0) return 3;
      if (el.id === "v2P5") return 4;
    }
    return 50;
  }

  /* ============================================================
     套用（idempotent：只有變更才寫 DOM）
     ============================================================ */
  function apply() {
    var d = db();
    if (!d) return;
    var main = document.getElementById("main");
    if (!main) return;
    ensureGear();
    ensureSetSheet();
    ensureStageBar();

    var page = d.page || "sheet";
    if (document.body.getAttribute("data-v2-page") !== page) document.body.setAttribute("data-v2-page", page);

    if (page !== "sheet") {
      if (document.body.getAttribute("data-v2-stage") !== "") document.body.setAttribute("data-v2-stage", "");
      return;
    }
    var stage = setMode ? "set" : cur;
    if (document.body.getAttribute("data-v2-stage") !== stage) document.body.setAttribute("data-v2-stage", stage);
    paintChrome();

    var card = main.querySelector("section.card");
    if (!card) return;
    var body = card.querySelector(".card-b") || card;
    var kids = body.children;
    for (var i = 0; i < kids.length; i++) {
      var el = kids[i];
      var st = classify(el);
      if (!st) continue;
      if (el.getAttribute("data-v2-stage") !== st) el.setAttribute("data-v2-stage", st);
      var o = String(ordOf(el, st));
      if (el.getAttribute("data-v2-ord") !== o) el.setAttribute("data-v2-ord", o);
    }
    addRowCamButtons();
    applyLocked(body);
  }

  function applyLocked(body) {
    var sh = curSheet();
    if (!sh) return;
    var locked = (global.V2DATA && global.V2DATA.status(sh)) === "locked";
    var els = body.querySelectorAll("input, select, textarea");
    Array.prototype.forEach.call(els, function (el) {
      if (el.closest("#v2P4")) return;
      if (el.getAttribute("data-v2act") === "unlock") return;
      if (locked) {
        if (!el.disabled) { el.setAttribute("disabled", "disabled"); el.classList.add("v2-ro"); }
      } else if (el.classList.contains("v2-ro")) {
        el.removeAttribute("disabled"); el.classList.remove("v2-ro");
      }
    });
  }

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
     新區塊
     ============================================================ */
  function block(id, stage, html) {
    var el = document.getElementById(id);
    if (!el) {
      el = document.createElement("div");
      el.id = id;
      el.className = "subcard v2-block";
    }
    if (el.getAttribute("data-v2-stage") !== stage) el.setAttribute("data-v2-stage", stage);
    /* 內容未變就不寫 innerHTML → 不觸發 mutation、不抖動 */
    if (el.getAttribute("data-v2-sig") === html) return el;
    el.setAttribute("data-v2-sig", html);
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
    }
    if (el.getAttribute("data-v2-stage") !== "t1") el.setAttribute("data-v2-stage", "t1");
    var inner = (global.V2MODPNG && global.V2MODPNG.buildPreview)
      ? global.V2MODPNG.buildPreview(sh)
      : '<div class="tbl-empty boxed">預覽模組未載入。</div>';
    var html = '<div class="subcard-h"><div class="subcard-t">📄 F-24-19 請驗單預覽</div>' +
      '<div class="spacer"></div><div class="badge sm">A4 直式</div></div>' +
      '<div class="v2-prev-wrap">' + inner + '</div>';
    if (el.getAttribute("data-v2-sig") === html) return el;
    el.setAttribute("data-v2-sig", html);
    el.innerHTML = html;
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
    if (!p2.parentNode) body.appendChild(p2);
    if (!p2p.parentNode) body.appendChild(p2p);
    if (!p3.parentNode) body.appendChild(p3);
    if (!p4.parentNode) body.appendChild(p4);
    if (!p5.parentNode) body.appendChild(p5);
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
    if (!STAGES.some(function (t) { return t.id === id; })) return;
    cur = id;
    setMode = false;
    apply();
    listeners.forEach(function (cb) { try { cb(id); } catch (e) {} });
    try { global.scrollTo({ top: 0, behavior: "auto" }); } catch (e) {}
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
    }, 60);
  }
  function boot() {
    ensureStageBar();
    ensureGear();
    ensureSetSheet();
    var main = document.getElementById("main");
    if (main && global.MutationObserver) new MutationObserver(schedule).observe(main, { childList: true, subtree: true });
    schedule();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();

  global.V2TABS = {
    version: VERSION, show: show, current: current, onChange: onChange, TABS: STAGES, apply: apply,
    openSettings: openSettings, isSettings: function () { return setMode; },
    curNo: function () { return curNo; }, setCurNo: function (v) { curNo = v || ""; }
  };
})(typeof window !== "undefined" ? window : this);
