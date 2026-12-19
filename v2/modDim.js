/* v2/modDim.js — 實測尺寸輸入、範本帶入、自動判定、紅綠燈（SPEC-20261218a 規格四-2）
 * 資料：record.dimensions[] = { item, spec, actual, pass, rule }
 * 判定：rule.mode = range | min | max；無 rule 或無法解析 → pass: null（未判定）
 */
(function (global) {
  "use strict";

  var VERSION = "20261218c";

  function db() { try { return global.V2APP && global.V2APP.getDB ? global.V2APP.getDB() : null; } catch (e) { return null; } }
  function curSheet() {
    var d = db();
    if (!d || !d.sheets || !d.sheets.length) return null;
    for (var i = 0; i < d.sheets.length; i++) if (d.sheets[i].id === d.activeId) return d.sheets[i];
    return d.sheets[0];
  }
  function save() { try { localStorage.setItem("v2-sheets-v1", JSON.stringify(db())); } catch (e) {} }
  function toast(m, k) { try { if (global.V2APP && global.V2APP.toast) global.V2APP.toast(m, k); } catch (e) {} }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" }[c];
    });
  }

  /* 取第一個數值（含負號與小數）：EL +2.51m → 2.51 */
  function parseNum(s) {
    var m = /-?\d+(?:\.\d+)?/.exec(String(s == null ? "" : s).replace(/,/g, ""));
    if (!m) return NaN;
    return parseFloat(m[0]);
  }

  function judge(actual, rule) {
    if (!rule || typeof rule !== "object") return null;
    var v = parseNum(actual);
    if (!isFinite(v)) return null;
    var t = Number(rule.target), tol = Number(rule.tol || 0);
    if (!isFinite(t)) return null;
    if (rule.mode === "min") return v >= t;
    if (rule.mode === "max") return v <= t;
    return Math.abs(v - t) <= tol;
  }

  function overallOf(rec) {
    if (global.V2DATA && global.V2DATA.overall) return global.V2DATA.overall(rec);
    return null;
  }

  function templateFor(sh) {
    var cfg = global.V2_TPL_CONFIG || { templates: {} };
    var item = (sh && sh.project && sh.project.item) || "";
    var tpls = cfg.templates || {};
    if (tpls[item]) return tpls[item];
    var keys = Object.keys(tpls);
    for (var i = 0; i < keys.length; i++) if (item && item.indexOf(keys[i]) >= 0) return tpls[keys[i]];
    return null;
  }

  function applyTemplate(sh) {
    if (!sh) return;
    var tpl = templateFor(sh);
    if (!tpl) { toast("此工項尚無範本，請於 tpl-config.js 新增", "bad"); return; }
    var recs = (sh.records || []).filter(function (r) { return r && r.no; });
    if (!recs.length) { toast("尚無查驗編號", "bad"); return; }
    var n = 0;
    recs.forEach(function (r) {
      if (!Array.isArray(r.dimensions)) r.dimensions = [];
      tpl.forEach(function (t) {
        var hit = r.dimensions.filter(function (d) { return d && d.item === t.item; })[0];
        if (hit) { hit.spec = t.spec; hit.rule = t.rule; hit.pass = judge(hit.actual, t.rule); }
        else r.dimensions.push({ item: t.item, spec: t.spec, actual: "", pass: null, rule: t.rule });
      });
      n++;
    });
    save();
    try { if (global.V2APP && global.V2APP.render) global.V2APP.render(); } catch (e) {}
    toast("📥 已套用「" + (sh.project && sh.project.item || "") + "」範本到 " + n + " 個編號");
  }

  /* ============================================================
     P3 實測尺寸區塊
     ============================================================ */
  function renderBlock(sh) {
    var recs = (sh.records || []).filter(function (r) { return r && r.no; });
    var curNo = (global.V2TABS && global.V2TABS.curNo && global.V2TABS.curNo()) || (recs[0] && recs[0].no) || "";
    var rec = recs.filter(function (r) { return String(r.no) === String(curNo); })[0] || recs[0] || null;
    var el = document.getElementById("v2Dim");
    if (!el) {
      el = document.createElement("div");
      el.id = "v2Dim";
      el.className = "subcard v2-block";
      el.setAttribute("data-v2-stage", "t2");
    }
    if (!rec) {
      el.innerHTML = '<div class="subcard-h"><div class="subcard-t">📏 實測尺寸</div></div>' +
        '<div class="tbl-empty boxed">尚無查驗編號。</div>';
      return el;
    }
    if (!Array.isArray(rec.dimensions)) rec.dimensions = [];
    var rows = rec.dimensions.map(function (d, i) {
      var cls = d.pass === true ? "ok" : d.pass === false ? "bad" : "na";
      var txt = d.pass === true ? "合格" : d.pass === false ? "不合格" : "未判定";
      return '<tr>' +
        '<td class="c">' + (i + 1) + '</td>' +
        '<td>' + esc(d.item) + '</td>' +
        '<td class="std-cell">' + esc(d.spec) + '</td>' +
        '<td><input class="cell-input" data-v2dim="actual" data-idx="' + i + '" value="' + esc(d.actual) + '" placeholder="實測值" inputmode="decimal"></td>' +
        '<td class="c"><span class="v2-lamp ' + cls + '">' + txt + '</span></td>' +
        '</tr>';
    }).join("");
    var ov = overallOf(rec);
    el.innerHTML =
      '<div class="subcard-h"><div class="subcard-t">📏 實測尺寸 · ' + esc(rec.no) + '</div>' +
      '<div class="spacer"></div><div class="badge sm">' + rec.dimensions.length + ' 項</div></div>' +
      (rec.dimensions.length
        ? '<div class="tbl-scroll"><table class="tbl"><thead><tr><th class="c" style="width:40px">#</th><th>檢驗項目</th><th style="width:150px">設計標準</th><th style="width:130px">實測值</th><th class="c" style="width:80px">判定</th></tr></thead><tbody>' + rows + '</tbody></table></div>'
        : '<div class="tbl-empty boxed">尚無檢驗項目，請按「套用範本」或於設定新增。</div>') +
      '<div class="v2-acts"><button type="button" class="btn ghost sm" data-v2dim="add">＋ 新增一項</button>' +
      '<button type="button" class="btn ghost sm" data-v2dim="tpl">📥 套用範本</button>' +
      '<div class="spacer"></div><span class="v2-ov">總判定：<b>' + esc(ov || "—") + '</b></span></div>';
    return el;
  }

  function inject() {
    var d = db();
    if (!d || d.page !== "sheet") return;
    var sh = curSheet();
    if (!sh) return;
    var main = document.getElementById("main");
    if (!main) return;
    var card = main.querySelector("section.card");
    if (!card) return;
    var body = card.querySelector(".card-b") || card;
    /* 20261218c：內容未變就不重繪，避免抖動 */
    var curNo0 = (global.V2TABS && global.V2TABS.curNo && global.V2TABS.curNo()) || "";
    var recs0 = (sh.records || []).filter(function (r) { return r && r.no; });
    var rec0 = recs0.filter(function (r) { return String(r.no) === String(curNo0); })[0] || recs0[0] || null;
    var sig = (sh.id || "") + "|" + (rec0 ? rec0.no : "") + "|" +
      (rec0 && rec0.dimensions ? rec0.dimensions.map(function (d) { return (d.item || "") + ":" + (d.actual || "") + ":" + d.pass; }).join(",") : "");
    var oldEl = document.getElementById("v2Dim");
    if (oldEl && oldEl.getAttribute("data-dim-sig") === sig) return;
    var el = renderBlock(sh);
    el.setAttribute("data-dim-sig", sig);
    var p3 = document.getElementById("v2P3");
    if (p3 && p3.parentNode === body) {
      if (el.parentNode !== body) body.insertBefore(el, p3.nextSibling);
    } else if (!el.parentNode) {
      body.appendChild(el);
    }
  }

  document.addEventListener("input", function (ev) {
    var t = ev.target;
    if (!t || !t.getAttribute || t.getAttribute("data-v2dim") !== "actual") return;
    var sh = curSheet();
    if (!sh) return;
    var recs = (sh.records || []).filter(function (r) { return r && r.no; });
    var curNo = (global.V2TABS && global.V2TABS.curNo && global.V2TABS.curNo()) || (recs[0] && recs[0].no) || "";
    var rec = recs.filter(function (r) { return String(r.no) === String(curNo); })[0] || recs[0];
    if (!rec) return;
    var idx = parseInt(t.getAttribute("data-idx"), 10);
    var d = (rec.dimensions || [])[idx];
    if (!d) return;
    d.actual = t.value;
    d.pass = judge(d.actual, d.rule);
    rec.overallResult = overallOf(rec);
    save();
    var tr = t.closest("tr");
    if (tr) {
      var lamp = tr.querySelector(".v2-lamp");
      if (lamp) {
        lamp.className = "v2-lamp " + (d.pass === true ? "ok" : d.pass === false ? "bad" : "na");
        lamp.textContent = d.pass === true ? "合格" : d.pass === false ? "不合格" : "未判定";
      }
    }
    var ovEl = document.querySelector("#v2Dim .v2-ov b");
    if (ovEl) ovEl.textContent = rec.overallResult || "—";
  });

  document.addEventListener("click", function (ev) {
    var el = ev.target && ev.target.closest ? ev.target.closest("[data-v2dim]") : null;
    if (!el) return;
    var act = el.getAttribute("data-v2dim");
    if (act === "actual") return;
    var sh = curSheet();
    if (!sh) return;
    if (act === "tpl") { ev.preventDefault(); applyTemplate(sh); return; }
    if (act === "add") {
      ev.preventDefault();
      var recs = (sh.records || []).filter(function (r) { return r && r.no; });
      var curNo = (global.V2TABS && global.V2TABS.curNo && global.V2TABS.curNo()) || (recs[0] && recs[0].no) || "";
      var rec = recs.filter(function (r) { return String(r.no) === String(curNo); })[0] || recs[0];
      if (!rec) return;
      rec.dimensions = rec.dimensions || [];
      rec.dimensions.push({ item: "自訂項目", spec: "", actual: "", pass: null, rule: null });
      save();
      try { if (global.V2APP && global.V2APP.render) global.V2APP.render(); } catch (e) {}
    }
  });

  var pending = null;
  function schedule() {
    if (pending) return;
    pending = setTimeout(function () { pending = null; try { inject(); } catch (e) {} }, 80);
  }
  function boot() {
    var main = document.getElementById("main");
    if (main && global.MutationObserver) new MutationObserver(schedule).observe(main, { childList: true, subtree: true });
    schedule();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();

  global.V2MODDIM = { version: VERSION, judge: judge, parseNum: parseNum, applyTemplate: applyTemplate, templateFor: templateFor };
})(typeof window !== "undefined" ? window : this);
