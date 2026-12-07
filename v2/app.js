(function () {
  "use strict";
  var KEY = "v2-sheets-v1";

  /* ---------- 基本工具 ---------- */
  function $(id) { return document.getElementById(id); }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function todayISO() {
    var d = new Date();
    return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2);
  }
  function numOf(s) {
    var n = parseFloat(String(s == null ? "" : s).replace(/[,\s]/g, ""));
    return isFinite(n) ? n : NaN;
  }
  function fmtNum(n) { return isFinite(n) ? String(Math.round(n * 1e3) / 1e3) : "0"; }
  /* 日期 → 民國年格式（例：115年12月1日） */
  function fmtTw(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || "").trim());
    if (!m) return String(iso || "");
    return (+m[1] - 1911) + "年" + (+m[2]) + "月" + (+m[3]) + "日";
  }

  var toastEl = null, toastT = null;
  function toast(msg, kind) {
    if (!toastEl) { toastEl = document.createElement("div"); toastEl.id = "toast"; document.body.appendChild(toastEl); }
    toastEl.textContent = msg;
    toastEl.className = "on" + (kind ? " " + kind : "");
    clearTimeout(toastT);
    toastT = setTimeout(function () { toastEl.className = ""; }, 2600);
  }

  /* ---------- 範本語法 ---------- */
  function parseTmpl(tmpl) {
    var s = String(tmpl == null ? "" : tmpl);
    if (!s) s = "{}";
    var out = [], re = /\{([^{}]*)\}/g, last = 0, i = 0, m;
    while ((m = re.exec(s))) {
      if (m.index > last) out.push({ t: "text", v: s.slice(last, m.index) });
      out.push({ t: "slot", unit: m[1], key: String.fromCharCode(97 + i) });
      i++; last = re.lastIndex;
    }
    if (last < s.length) out.push({ t: "text", v: s.slice(last) });
    return i ? out : [{ t: "text", v: s }];
  }
  function colVals(sh, col) {
    var v = sh.dataVals[col.id];
    if (!v || typeof v !== "object" || Array.isArray(v)) { v = {}; sh.dataVals[col.id] = v; }
    return v;
  }
  function firstSlotNum(sh, col) {
    var v = colVals(sh, col), toks = parseTmpl(col.tmpl);
    for (var i = 0; i < toks.length; i++) if (toks[i].t === "slot") return numOf(v[toks[i].key]);
    return NaN;
  }
  function rowCalc(sh, col) {
    var f = String(col.calc == null ? "" : col.calc).replace(/^\s*=/, "").trim();
    if (!f) return null;
    if (!/^[0-9a-z+\-*/().\s]+$/.test(f)) return { err: "格式不正確" };
    var vals = colVals(sh, col), ok = true;
    var expr = f.replace(/([a-z])(\d*)/g, function (m0, ch, num) {
      if (ch === "r" && num) {
        var c2 = sh.dataCols[parseInt(num, 10) - 1];
        if (!c2) { ok = false; return "0"; }
        var n2 = firstSlotNum(sh, c2);
        return isFinite(n2) ? "(" + n2 + ")" : (ok = false, "0");
      }
      if (num) { ok = false; return "0"; }
      var n = numOf(vals[ch]);
      return isFinite(n) ? "(" + n + ")" : (ok = false, "0");
    });
    if (!ok) return { na: 1 };
    try {
      var r = Function('"use strict";return (' + expr + ")")();
      if (typeof r !== "number" || !isFinite(r)) return { err: "無法計算" };
      return { v: Math.round(r * 1e3) / 1e3 };
    } catch (e) { return { err: "無法計算" }; }
  }
  /* 實際量測值的純文字（給表單用） */
  function actualText(sh, col) {
    var toks = parseTmpl(col.tmpl), vals = colVals(sh, col), s = "";
    toks.forEach(function (k) {
      if (k.t === "text") s += k.v;
      else {
        var v = String(vals[k.key] == null ? "" : vals[k.key]).trim();
        s += (v || "＿＿") + (k.unit || "");
      }
    });
    var r = rowCalc(sh, col);
    if (r) {
      if (r.v !== undefined) s += "＝" + fmtNum(r.v);
      else if (r.na) s += "＝—";
      else if (r.err) s += "＝" + r.err;
    }
    return s;
  }

  /* ---------- 資料 ---------- */
  function blankDB() {
    return {
      v: 5, activeId: null, page: "sheet", sheets: [],
      people: { insp: [], sup: [] }, peopleLocked: true,
      zones: [], zonesLocked: true,
      formSheetId: null, formRecordId: null,
      infoQuery: { mode: "date", kw: "", day: "", show: { rec: true, data: true, mat: true } },
      infoSel: null
    };
  }
  var lockMigrationApplied = false;
  function load() {
    try {
      var raw = localStorage.getItem(KEY);
      if (!raw) return blankDB();
      var d = JSON.parse(raw);
      if (!d || !Array.isArray(d.sheets)) return blankDB();
      if (!d.people || typeof d.people !== "object") d.people = { insp: [], sup: [] };
      if (!Array.isArray(d.people.insp)) d.people.insp = [];
      if (!Array.isArray(d.people.sup)) d.people.sup = [];
      if (typeof d.peopleLocked !== "boolean") d.peopleLocked = true;
      if (!Array.isArray(d.zones)) d.zones = [];
      if (typeof d.zonesLocked !== "boolean") d.zonesLocked = true;
      if (d.page !== "forms" && d.page !== "info" && d.page !== "cam") d.page = "sheet";
      if (!d.infoQuery || typeof d.infoQuery !== "object") d.infoQuery = { mode: "date", kw: "", day: "", show: { rec: true, data: true, mat: true } };
      if (typeof d.infoQuery.day !== "string") d.infoQuery.day = "";
      if (typeof d.infoQuery.kw !== "string") d.infoQuery.kw = "";
      if (!d.infoQuery.show || typeof d.infoQuery.show !== "object") d.infoQuery.show = { rec: true, data: true, mat: true };
      ["rec", "data", "mat"].forEach(function (k) {
        if (typeof d.infoQuery.show[k] !== "boolean") d.infoQuery.show[k] = true;
      });
      d.sheets.forEach(normSheet);
      /* 一次性遷移：舊版預設「未固定」，改版後一律預設鎖定。
         這裡只改記憶體中的資料，實際存檔由呼叫端負責，
         避免在雲端拉取覆蓋後又遺失。 */
      if (d.lockDefaultMigrated !== true) {
        d.sheets.forEach(function (s) { s.locked = true; });
        d.peopleLocked = true;
        d.zonesLocked = true;
        d.lockDefaultMigrated = true;
        lockMigrationApplied = true;
      }
      return d;
    } catch (e) { return blankDB(); }
  }
  function normSheet(s) {
    if (!s.id) s.id = uid();
    if (typeof s.title !== "string") s.title = "未命名查驗紀錄表";
    if (typeof s.locked !== "boolean") s.locked = true;
    if (!Array.isArray(s.dataCols)) s.dataCols = [];
    if (!Array.isArray(s.mats)) s.mats = [];
    if (!Array.isArray(s.photos)) s.photos = [];
    if (!s.dataVals || typeof s.dataVals !== "object") s.dataVals = {};
    if (!s.project || typeof s.project !== "object") s.project = { name: "", item: "", contract: "" };
    if (typeof s.project.name !== "string") s.project.name = "";
    if (typeof s.project.item !== "string") s.project.item = "";
    if (typeof s.project.contract !== "string") s.project.contract = s.project.contract == null ? "" : String(s.project.contract);
    if (!Array.isArray(s.records)) s.records = [];
    s.records.forEach(function (r) {
      if (!r.id) r.id = uid();
      ["date", "insp", "sup", "no"].forEach(function (k) {
        if (typeof r[k] !== "string") r[k] = r[k] == null ? "" : String(r[k]);
      });
    });
    s.dataCols.forEach(function (c) {
      if (!c.id) c.id = uid();
      if (typeof c.std !== "string") c.std = c.std == null ? "" : String(c.std);
      if (typeof c.tmpl !== "string") c.tmpl = "{}";
      if (!String(c.tmpl).length) c.tmpl = "{}";
      if (typeof c.calc !== "string") c.calc = "";
      var v = s.dataVals[c.id];
      if (typeof v === "string") s.dataVals[c.id] = v.trim() ? { a: v } : {};
      else if (!v || typeof v !== "object" || Array.isArray(v)) s.dataVals[c.id] = {};
    });
    s.mats.forEach(function (m) {
      if (!m.id) m.id = uid();
      if (typeof m.name !== "string") m.name = "";
      if (typeof m.unit !== "string") m.unit = "";
      if (typeof m.zone !== "string") m.zone = "";
      if (!Array.isArray(m.entries)) m.entries = [];
      m.entries.forEach(function (e) {
        if (!e || typeof e !== "object") return;
        if (!e.id) e.id = uid();
        if (typeof e.v !== "string") e.v = String(e.v == null ? "" : e.v);
      });
    });
    s.photos.forEach(function (p) {
      if (!p.id) p.id = uid();
      ["place", "item", "date", "note"].forEach(function (k) {
        if (typeof p[k] !== "string") p[k] = p[k] == null ? "" : String(p[k]);
      });
      if (!Array.isArray(p.imgs)) p.imgs = [];
    });
    return s;
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(db)); return true; }
    catch (e) { toast("儲存失敗：瀏覽器空間可能已滿（照片太多？）", "bad"); return false; }
  }
  function matEntries(m) { if (!Array.isArray(m.entries)) m.entries = []; return m.entries; }
  function matTotal(m) {
    return matEntries(m).reduce(function (a, e) { var n = numOf(e.v); return a + (isFinite(n) ? n : 0); }, 0);
  }

  var db = load();
  /* 若剛才套用了鎖定預設遷移，立刻存檔（會觸發雲端推送） */
  if (lockMigrationApplied) { lockMigrationApplied = false; save(); }
  var camLoaded = false;

  function activeSheet() {
    if (!db.sheets.length) return null;
    var s = db.sheets.filter(function (x) { return x.id === db.activeId; })[0];
    if (!s) { s = db.sheets[0]; db.activeId = s.id; }
    return s;
  }
  function sheetById(id) { return db.sheets.filter(function (x) { return x.id === id; })[0] || null; }

  /* ---------- 導覽 ---------- */
  function renderNav() {
    var nav = $("sheetNav"), h = "";
    h += '<a class="navchip page' + (db.page === "sheet" ? " on" : "") + '" href="#" data-act="page" data-page="sheet">📋 查驗紀錄表</a>';
    h += '<a class="navchip page' + (db.page === "forms" ? " on" : "") + '" href="#" data-act="page" data-page="forms">🖨 表單製作</a>';
    h += '<a class="navchip page' + (db.page === "info" ? " on" : "") + '" href="#" data-act="page" data-page="info">🔍 查驗資訊</a>';
    h += '<a class="navchip page cam' + (db.page === "cam" ? " on" : "") + '" href="#" data-act="page" data-page="cam">📷 時間相機</a>';
    h += '<span class="navsep"></span>';
    if (db.page === "sheet") {
      db.sheets.forEach(function (s) {
        var nm = s.project && s.project.item ? s.project.item : (s.title || "未命名");
        h += '<a class="navchip' + (s.id === db.activeId ? " on" : "") + '" href="#" data-act="nav" data-id="' + esc(s.id) + '">' +
          (s.locked ? "🔒 " : "📄 ") + esc(nm) + "</a>";
      });
      h += '<button type="button" class="navchip add" data-act="sheet-new">＋ 新表</button>';
    }
    nav.innerHTML = h;
  }

  function render() {
    renderNav();
    var main = $("main");
    if (db.page === "forms") { main.innerHTML = renderForms(); return; }
    if (db.page === "info") { main.innerHTML = renderInfo(); return; }
    if (db.page === "cam") {
      main.innerHTML = window.CAM ? window.CAM.render() : '<section class="card"><div class="card-b">相機模組載入中…</div></section>';
      if (window.CAM) {
        window.CAM.afterRender();
        /* 從導覽列直接進相機頁時，補載入已歸檔照片（只做一次） */
        if (!camLoaded) {
          camLoaded = true;
          window.CAM.load().then(function () { if (db.page === "cam") render(); });
        }
      }
      return;
    }
    var sh = activeSheet();
    if (!sh) {
      main.innerHTML = '<section class="card empty-card"><div class="empty-ico">📋</div>' +
        "<h2>還沒有查驗紀錄表</h2>" +
        '<p class="muted">每一張查驗紀錄表代表一個工項，各自擁有自己的表頭、查驗資料表與材料管控表。</p>' +
        '<button type="button" class="btn primary" data-act="sheet-new">＋ 建立第一張查驗紀錄表</button></section>';
      return;
    }
    main.innerHTML = renderSheet(sh);
  }

  /* ---------- 紀錄表 ---------- */
  function renderActual(sh, col) {
    var toks = parseTmpl(col.tmpl), vals = colVals(sh, col), h = '<span class="tm-wrap">';
    toks.forEach(function (k) {
      if (k.t === "text") h += '<span class="tm-text">' + esc(k.v) + "</span>";
      else h += '<span class="tm-slot"><input class="cell-input slot-in" data-act="slot" data-id="' + esc(col.id) +
        '" data-slot="' + esc(k.key) + '" value="' + esc(vals[k.key] || "") + '" placeholder="　" inputmode="' +
        (k.unit ? "decimal" : "text") + '">' + (k.unit ? '<span class="tm-unit">' + esc(k.unit) + "</span>" : "") + "</span>";
    });
    var r = rowCalc(sh, col);
    if (r) {
      if (r.v !== undefined) h += '<span class="calc-out" data-calc="' + esc(col.id) + '">＝<b>' + fmtNum(r.v) + "</b></span>";
      else if (r.na) h += '<span class="calc-out na" data-calc="' + esc(col.id) + '">＝<b>—</b></span>';
      else h += '<span class="calc-out bad" data-calc="' + esc(col.id) + '">＝<b>' + esc(r.err) + "</b></span>";
    }
    return h + "</span>";
  }
  function tmplPreview(tmpl) {
    var toks = parseTmpl(tmpl), h = "";
    toks.forEach(function (k) {
      if (k.t === "text") h += esc(k.v);
      else h += '<span class="pv-slot"></span>' + (k.unit ? '<span class="pv-unit">' + esc(k.unit) + "</span>" : "");
    });
    return h;
  }
  function personSelect(act, cur, list, ph, rid) {
    var opts = '<option value="">' + esc(ph) + "</option>", found = false;
    list.forEach(function (n) {
      if (n === cur) found = true;
      opts += '<option value="' + esc(n) + '"' + (n === cur ? " selected" : "") + ">" + esc(n) + "</option>";
    });
    if (cur && !found) opts += '<option value="' + esc(cur) + '" selected>' + esc(cur) + "（不在名單）</option>";
    return '<select class="cell-input sel" data-act="' + act + '" data-id="' + esc(rid || "") + '">' + opts + "</select>";
  }
  function matSumHTML(sh) {
    if (!sh.mats.length) return "";
    var groups = {}, order = [];
    sh.mats.forEach(function (m) {
      var u = (m.unit || "").trim() || "（未填單位）";
      if (!groups[u]) { groups[u] = 0; order.push(u); }
      groups[u] += matTotal(m);
    });
    return "本表材料總合計：" + order.map(function (u) {
      return "<b>" + esc(u) + " " + fmtNum(groups[u]) + "</b>";
    }).join("　·　");
  }

  function renderSheet(sh) {
    var locked = !!sh.locked, h = "";
    h += '<section class="card" id="sheet-' + esc(sh.id) + '">';
    h += '<div class="card-h"><div class="card-h-main">';
    h += '<input class="sheet-title" data-act="sheet-title" value="' + esc(sh.title) + '"' + (locked ? " readonly" : "") +
      ' placeholder="查驗紀錄表名稱（例：預壘樁 PR4）">';
    h += '<div class="hint">' + (locked
      ? "已鎖定：表頭與欄位為固定內容，按「✏️ 編輯」才能修改。"
      : "編輯中：可自由修改表頭、欄位與固定內容，再按一次「✏️ 編輯中」即回復鎖定。") + "</div>";
    h += "</div>";
    h += '<div class="badge">' + sh.dataCols.length + " 項查驗 · " + sh.mats.length + " 張材料表</div>";
    h += "</div>";

    h += '<div class="card-b">';

    /* 時間相機入口（主頁最前面） */
    h += '<div class="cam-entry">';
    h += '<div class="cam-entry-txt"><div class="cam-entry-t">📷 時間相機</div>' +
      '<div class="cam-entry-s">用 App 內建相機全螢幕拍照（4:3 取景、1～5 倍變焦、點按畫面對焦），拍完在左下角點縮圖即可看大圖確認、保留或刪除重拍，確認後在相機內直接歸檔。歸檔到「' + esc(sh.project.item || sh.title || "本紀錄表") + '」資料夾，依日期分類、可壓日期。</div></div>';
    h += '<button type="button" class="btn primary" data-act="goto-cam">📷 開啟時間相機</button>';
    h += '</div>';

    /* 表頭 */
    h += '<div class="subcard"><div class="subcard-h">';
    h += '<div class="subcard-t">表頭</div>';
    h += '<div class="opt-state' + (locked ? " locked" : "") + '">' + (locked ? "🔒 鎖定中" : "✏️ 編輯中") + "</div>";
    h += '<div class="spacer"></div>';
    h += '<button type="button" class="btn ' + (locked ? "primary" : "ghost") + ' sm" data-act="lock">' +
      (locked ? "✏️ 編輯" : "✏️ 編輯中") + "</button>";
    h += "</div>";

    h += '<div class="hdr-layer"><div class="layer-tag">第一層 · 固定<span class="layer-sub">設定一次，固定後不再改</span></div>';
    h += '<div class="proj-row p3">';
    h += '<label class="proj-fld"><span>工程名稱</span><input class="cell-input" data-act="proj-name" value="' +
      esc(sh.project.name) + '"' + (locked ? " readonly" : "") + ' placeholder="例：布袋商港聯外道路新闢工程"></label>';
    h += '<label class="proj-fld"><span>工項</span><input class="cell-input" data-act="proj-item" value="' +
      esc(sh.project.item) + '"' + (locked ? " readonly" : "") + ' placeholder="例：預壘樁"></label>';
    h += '<label class="proj-fld"><span>對應契約</span><input class="cell-input" data-act="proj-contract" value="' +
      esc(sh.project.contract) + '"' + (locked ? " readonly" : "") + ' placeholder="例：壹.二.43"></label>';
    h += "</div></div>";

    h += '<div class="hdr-layer"><div class="layer-tag">第二層 · 逐筆<span class="layer-sub">每筆查驗紀錄各自填</span></div>';
    h += '<div class="tbl-scroll"><table class="tbl rec-tbl"><thead><tr>' +
      '<th class="c" style="width:46px">#</th><th style="width:150px">日期</th><th>查驗人員</th><th>監造人員</th>' +
      '<th style="width:130px">編號</th>' + (locked ? "" : '<th class="c" style="width:56px">操作</th>') + "</tr></thead><tbody>";
    if (!sh.records.length) {
      h += '<tr><td colspan="' + (locked ? 5 : 6) + '" class="tbl-empty">尚無查驗紀錄' +
        (locked ? "" : "，請於下方按「＋ 新增一筆查驗紀錄」") + "。</td></tr>";
    }
    sh.records.forEach(function (r, i) {
      h += "<tr>";
      h += '<td class="c">' + (i + 1) + "</td>";
      h += '<td><input class="cell-input" type="date" data-act="rec-date" data-id="' + esc(r.id) + '" value="' + esc(r.date) + '"></td>';
      h += "<td>" + (db.peopleLocked
        ? personSelect("rec-insp", r.insp, db.people.insp, "— 選擇查驗人員 —", r.id)
        : '<input class="cell-input" data-act="rec-insp" data-id="' + esc(r.id) + '" value="' + esc(r.insp) + '" placeholder="查驗人員">') + "</td>";
      h += "<td>" + (db.peopleLocked
        ? personSelect("rec-sup", r.sup, db.people.sup, "— 選擇監造人員 —", r.id)
        : '<input class="cell-input" data-act="rec-sup" data-id="' + esc(r.id) + '" value="' + esc(r.sup) + '" placeholder="監造人員">') + "</td>";
      h += '<td><input class="cell-input" data-act="rec-no" data-id="' + esc(r.id) + '" value="' + esc(r.no) + '" placeholder="編號"></td>';
      if (!locked) h += '<td class="c"><button type="button" class="xbtn" data-act="rec-del" data-id="' + esc(r.id) + '" title="移除">×</button></td>';
      h += "</tr>";
    });
    h += "</tbody></table></div>";
    if (!locked) h += '<div class="opt-add"><button type="button" class="btn sm" data-act="rec-add">＋ 新增一筆查驗紀錄</button></div>';
    h += "</div>";

    /* 人員名單 */
    h += '<div class="hdr-layer people-layer"><div class="layer-tag">人員名單<span class="layer-sub">' +
      (db.peopleLocked ? "🔒 已鎖定，只能從選單挑" : "✏️ 編輯中，可增減名單") + "</span></div>";
    h += '<div class="people-grid">';
    ["insp", "sup"].forEach(function (kind) {
      var label = kind === "insp" ? "查驗人員" : "監造人員";
      var arr = db.people[kind];
      h += '<div class="people-col"><div class="people-h">' + label + ' <span class="cnt">' + arr.length + "</span></div>";
      h += '<div class="chips">';
      if (!arr.length) h += '<span class="muted-sm">尚無名單</span>';
      arr.forEach(function (n, i) {
        h += '<span class="chip">' + esc(n) + (db.peopleLocked ? "" :
          '<button type="button" class="chip-x" data-act="ppl-del" data-kind="' + kind + '" data-idx="' + i + '">×</button>') + "</span>";
      });
      h += "</div>";
      if (!db.peopleLocked) {
        h += '<div class="opt-add tight"><input type="text" id="ppl' + (kind === "insp" ? "Insp" : "Sup") +
          '" placeholder="輸入' + label + '姓名"><button type="button" class="btn sm" data-act="ppl-add" data-kind="' + kind + '">＋ 加入</button></div>';
      }
      h += "</div>";
    });
    h += "</div>";
    h += '<div class="opt-add"><button type="button" class="btn ' + (db.peopleLocked ? "primary" : "ghost") + ' sm" data-act="ppl-lock">' +
      (db.peopleLocked ? "✏️ 編輯" : "✏️ 編輯中") + "</button></div>";
    h += "</div></div>";

    /* 查驗資料表 */
    h += '<div class="subcard"><div class="subcard-h"><div class="subcard-t">查驗資料表</div><div class="spacer"></div>' +
      '<div class="badge sm">' + sh.dataCols.length + " 項</div></div>";
    if (!locked) {
      h += '<div class="opt-add">';
      h += '<input type="text" id="colStd" placeholder="設計／標準值，例：上D19◎12cm">';
      h += '<input type="text" id="colTmpl" placeholder="實際量測值範本，例：上D19；{cm}／{支}">';
      h += '<input type="text" id="colCalc" placeholder="計算式（選填）例：=r8-r3+0.1" style="max-width:220px">';
      h += '<button type="button" class="btn sm" data-act="col-add">＋ 新增項目</button>';
      h += '<button type="button" class="btn ghost sm" data-act="tmpl-pile">📥 套用預壘樁範本</button>';
      h += "</div>";
      h += '<div class="tmpl-help"><b>範本語法</b>：<code>{cm}</code> 產生一個空格並顯示單位 cm；<code>{}</code> 只產生空格不帶單位；其餘文字照原樣顯示。　例：<code>上D19；{cm}／{支}</code> → 上D19；<u>＿</u>cm／<u>＿</u>支。<br><b>計算式</b>：<code>a</code>～<code>c</code> 代表本列第 1～3 個空格，<code>r8</code> 代表第 8 列第 1 個空格，例：<code>=r8-r3+0.1</code>。</div>';
    }
    h += '<div class="tbl-scroll"><table class="tbl tmpl-tbl"><thead><tr>' +
      '<th class="c" style="width:46px">#</th><th style="width:33%">設計／標準值</th><th>實際量測值</th>' +
      (locked ? "" : '<th class="c" style="width:56px">操作</th>') + "</tr></thead><tbody>";
    if (!sh.dataCols.length) {
      h += '<tr><td colspan="' + (locked ? 3 : 4) + '" class="tbl-empty">尚無查驗項目' +
        (locked ? "" : "，請於上方新增，或按「📥 套用預壘樁範本」") + "。</td></tr>";
    }
    sh.dataCols.forEach(function (c, i) {
      h += "<tr>";
      h += '<td class="c">' + (i + 1) + "</td>";
      if (locked) h += '<td class="std-cell">' + (esc(c.std) || '<span class="muted-sm">—</span>') + "</td>";
      else h += '<td><input class="cell-input w100" data-act="col-std" data-id="' + esc(c.id) + '" value="' + esc(c.std) + '" placeholder="設計／標準值"></td>';
      if (locked) h += '<td class="act-cell">' + renderActual(sh, c) + "</td>";
      else {
        h += '<td class="act-cell"><input class="cell-input w100" data-act="col-tmpl" data-id="' + esc(c.id) + '" value="' +
          esc(c.tmpl) + '" placeholder="例：上D19；{cm}／{支}"><div class="tmpl-prev" data-prev="' + esc(c.id) + '">' +
          tmplPreview(c.tmpl) + '</div><input class="cell-input w100 calc-in" data-act="col-calc" data-id="' + esc(c.id) +
          '" value="' + esc(c.calc) + '" placeholder="計算式（選填）例：=a-b+0.1"></td>';
      }
      if (!locked) h += '<td class="c"><button type="button" class="xbtn" data-act="col-del" data-id="' + esc(c.id) + '" title="移除">×</button></td>';
      h += "</tr>";
    });
    h += "</tbody></table></div></div>";

    /* 材料管控 */
    h += '<div class="subcard"><div class="subcard-h"><div class="subcard-t">材料管控表</div><div class="spacer"></div>' +
      '<div class="badge sm">' + sh.mats.length + " 張</div></div>";
    h += '<div class="zone-bar"><div class="zone-h">料區 <span class="layer-sub">' +
      (db.zonesLocked ? "🔒 已鎖定，只能從選單挑" : "✏️ 編輯中，可增減料區") + "</span></div>";
    h += '<div class="chips">';
    if (!db.zones.length) h += '<span class="muted-sm">尚無料區</span>';
    db.zones.forEach(function (z, i) {
      h += '<span class="chip zone">' + esc(z) + (db.zonesLocked ? "" :
        '<button type="button" class="chip-x" data-act="zone-del" data-idx="' + i + '">×</button>') + "</span>";
    });
    h += "</div>";
    if (!db.zonesLocked) {
      h += '<div class="opt-add tight"><input type="text" id="zoneName" placeholder="輸入料區名稱，例：A 料區">' +
        '<button type="button" class="btn sm" data-act="zone-add">＋ 加入料區</button></div>';
    }
    h += '<div class="opt-add"><button type="button" class="btn ' + (db.zonesLocked ? "primary" : "ghost") + ' sm" data-act="zone-lock">' +
      (db.zonesLocked ? "✏️ 編輯" : "✏️ 編輯中") + "</button></div>";
    h += "</div>";

    if (!locked) {
      h += '<div class="opt-add"><input type="text" id="matName" placeholder="材料名稱，例：水泥">' +
        '<input type="text" id="matUnit" placeholder="單位，例：包" style="max-width:130px">' +
        '<button type="button" class="btn sm" data-act="mat-add">＋ 新增一張材料表</button></div>';
    }
    if (!sh.mats.length) {
      h += '<div class="tbl-empty boxed">尚無材料表' + (locked ? "" : "，請於上方新增（一個材料一張表）") + "。</div>";
    }
    h += '<div class="mat-grid">';
    sh.mats.forEach(function (m, i) {
      var entries = matEntries(m);
      h += '<div class="mat-card" data-mat="' + esc(m.id) + '">';
      h += '<div class="mat-h"><span class="mat-no">' + (i + 1) + "</span>" +
        '<span class="mat-name">' + (esc(m.name) || '<span class="muted-sm">（未命名）</span>') + "</span>" +
        '<span class="mat-unit">' + (esc(m.unit) || "—") + "</span>" +
        (locked ? "" : '<button type="button" class="xbtn" data-act="mat-del" data-id="' + esc(m.id) + '" title="移除這張材料表">×</button>') +
        "</div>";
      h += '<div class="mat-zone"><span class="mat-zone-l">料區</span>';
      if (db.zonesLocked) {
        var zopts = '<option value="">— 選擇料區 —</option>', zfound = false;
        db.zones.forEach(function (z) {
          if (z === m.zone) zfound = true;
          zopts += '<option value="' + esc(z) + '"' + (z === m.zone ? " selected" : "") + ">" + esc(z) + "</option>";
        });
        if (m.zone && !zfound) zopts += '<option value="' + esc(m.zone) + '" selected>' + esc(m.zone) + "（不在名單）</option>";
        h += '<select class="cell-input sel" data-act="mat-zone" data-id="' + esc(m.id) + '">' + zopts + "</select>";
      } else {
        h += '<input class="cell-input" data-act="mat-zone" data-id="' + esc(m.id) + '" value="' + esc(m.zone) + '" placeholder="料區（可留空）">';
      }
      h += "</div>";
      h += '<div class="mat-qty-h">數量</div><div class="qty-cell">';
      if (entries.length) {
        entries.forEach(function (e) {
          h += '<div class="qty-row"><input class="cell-input" data-act="mat-qty" data-id="' + esc(m.id) +
            '" data-eid="' + esc(e.id) + '" value="' + esc(e.v) + '" placeholder="填寫">';
          if (!locked && entries.length > 1) {
            h += '<button type="button" class="qty-del" data-act="mat-qty-del" data-id="' + esc(m.id) +
              '" data-eid="' + esc(e.id) + '" title="移除這筆">×</button>';
          }
          h += "</div>";
        });
      } else {
        h += '<div class="qty-row"><input class="cell-input" data-act="mat-qty" data-id="' + esc(m.id) + '" data-eid="" value="" placeholder="填寫"></div>';
      }
      if (!locked) h += '<button type="button" class="qty-add" data-act="mat-qty-add" data-id="' + esc(m.id) + '">＋ 新增一筆數量</button>';
      h += "</div>";
      h += '<div class="mat-tot"><span>總合計</span><b data-tot="' + esc(m.id) + '">' + fmtNum(matTotal(m)) +
        "</b><i>" + esc(m.unit || "") + "</i></div>";
      h += "</div>";
    });
    h += "</div>";
    h += '<div class="mat-sum" id="matSum">' + matSumHTML(sh) + "</div>";
    h += "</div>";

    h += '<div class="btnrow">';
    h += '<button type="button" class="btn ghost sm" data-act="print">🖨 列印</button>';
    h += '<button type="button" class="btn primary sm" data-act="goto-forms">🖨 用這張表製作表單</button>';
    h += '<div class="spacer"></div>';
    h += '<button type="button" class="btn danger sm" data-act="sheet-del">🗑 刪除這張表</button>';
    h += "</div>";

    h += "</div></section>";
    return h;
  }

  /* ---------- 表單製作 ---------- */
  function formSheet() {
    var s = sheetById(db.formSheetId);
    if (!s) { s = activeSheet(); if (s) db.formSheetId = s.id; }
    return s;
  }
  function formRecord(sh) {
    if (!sh || !sh.records.length) return null;
    var r = sh.records.filter(function (x) { return x.id === db.formRecordId; })[0];
    if (!r) { r = sh.records[0]; db.formRecordId = r.id; }
    return r;
  }

  function renderForms() {
    var h = "";
    if (!db.sheets.length) {
      return '<section class="card empty-card"><div class="empty-ico">🖨</div><h2>還沒有查驗紀錄表</h2>' +
        '<p class="muted">表單製作需要先有查驗紀錄表。請先到「查驗紀錄表」建立一張。</p>' +
        '<button type="button" class="btn primary" data-act="page" data-page="sheet">← 回查驗紀錄表</button></section>';
    }
    var sh = formSheet();
    var rec = formRecord(sh);

    h += '<section class="card"><div class="card-h"><div class="card-h-main">';
    h += '<div class="subcard-t" style="font-size:17px">表單製作</div>';
    h += '<div class="hint">用查驗紀錄表的資料，產出查驗單、查驗單附件與相片表。格式依你提供的範本檔。</div>';
    h += "</div></div><div class=\"card-b\">";

    /* 選擇來源 */
    h += '<div class="subcard"><div class="subcard-h"><div class="subcard-t">① 選擇來源</div></div>';
    h += '<div class="opt-add">';
    h += '<label class="proj-fld" style="max-width:320px"><span>查驗紀錄表</span><select class="cell-input sel" data-act="form-sheet">';
    db.sheets.forEach(function (s) {
      var nm = (s.project && s.project.item ? s.project.item : s.title) || "未命名";
      h += '<option value="' + esc(s.id) + '"' + (s.id === sh.id ? " selected" : "") + ">" + esc(nm) + "</option>";
    });
    h += "</select></label>";
    h += '<label class="proj-fld" style="max-width:320px"><span>查驗紀錄（逐筆）</span><select class="cell-input sel" data-act="form-record">';
    if (!sh.records.length) h += '<option value="">（此表尚無逐筆紀錄）</option>';
    sh.records.forEach(function (r, i) {
      var lab = (r.no || "第" + (i + 1) + "筆") + (r.date ? " · " + r.date : "") + (r.insp ? " · " + r.insp : "");
      h += '<option value="' + esc(r.id) + '"' + (rec && r.id === rec.id ? " selected" : "") + ">" + esc(lab) + "</option>";
    });
    h += "</select></label>";
    h += "</div></div>";

    /* ② 查驗單 */
    h += '<div class="subcard"><div class="subcard-h"><div class="subcard-t">② 查驗單</div><div class="spacer"></div>' +
      '<div class="badge sm">DOCX</div></div>';
    h += '<div class="form-prev">' + previewInspection(sh, rec) + "</div>";
    h += '<div class="opt-add"><button type="button" class="btn primary sm" data-act="dl-insp">⬇ 下載 查驗單 (.docx)</button></div>';
    h += "</div>";

    /* ③ 查驗單附件 */
    h += '<div class="subcard"><div class="subcard-h"><div class="subcard-t">③ 查驗單附件</div><div class="spacer"></div>' +
      '<div class="badge sm">XLSX</div></div>';
    h += '<div class="form-prev">' + previewAttach(sh, rec) + "</div>";
    h += '<div class="opt-add"><button type="button" class="btn primary sm" data-act="dl-attach">⬇ 下載 查驗單附件 (.xlsx)</button></div>';
    h += "</div>";

    /* ④ 相片表 */
    h += '<div class="subcard"><div class="subcard-h"><div class="subcard-t">④ 相片表</div><div class="spacer"></div>' +
      '<div class="badge sm">' + sh.photos.length + " 組 · DOCX</div></div>";
    h += '<div class="opt-add">';
    h += '<input type="text" id="phPlace" placeholder="照片地點，例：東岸洗車台沉沙池底板">';
    h += '<input type="text" id="phItem" placeholder="拍攝項目，例：鋼筋模板及牆身鋼筋查驗">';
    h += '<input type="date" id="phDate" value="' + todayISO() + '" style="max-width:160px">';
    h += '<input type="text" id="phNote" placeholder="說明（選填）" style="max-width:200px">';
    h += '<button type="button" class="btn sm" data-act="ph-add">＋ 新增一組照片</button>';
    h += "</div>";
    if (!sh.photos.length) {
      h += '<div class="tbl-empty boxed">尚無照片組。新增後可上傳照片（每組最多 3 張，對應範本一頁）。</div>';
    }
    h += '<div class="ph-grid">';
    sh.photos.forEach(function (p, i) {
      h += '<div class="ph-card">';
      h += '<div class="ph-h"><span class="mat-no">' + (i + 1) + "</span>" +
        '<span class="mat-name">' + (esc(p.place) || "（未填地點）") + "</span>" +
        '<button type="button" class="xbtn" data-act="ph-del" data-id="' + esc(p.id) + '" title="移除">×</button></div>';
      h += '<div class="ph-fields">';
      h += '<label><span>照片地點</span><input class="cell-input" data-act="ph-place" data-id="' + esc(p.id) + '" value="' + esc(p.place) + '"></label>';
      h += '<label><span>拍攝項目</span><input class="cell-input" data-act="ph-item" data-id="' + esc(p.id) + '" value="' + esc(p.item) + '"></label>';
      h += '<label><span>日期</span><input class="cell-input" type="date" data-act="ph-date" data-id="' + esc(p.id) + '" value="' + esc(p.date) + '"></label>';
      h += '<label><span>說明</span><input class="cell-input" data-act="ph-note" data-id="' + esc(p.id) + '" value="' + esc(p.note) + '"></label>';
      h += "</div>";
      h += '<div class="ph-imgs">';
      p.imgs.forEach(function (im, j) {
        h += '<div class="ph-thumb"><img src="' + im.dataUrl + '" alt=""><button type="button" class="ph-x" data-act="ph-img-del" data-id="' +
          esc(p.id) + '" data-idx="' + j + '">×</button></div>';
      });
      if (p.imgs.length < 3) {
        h += '<label class="ph-add"><input type="file" accept="image/*" multiple data-act="ph-img-add" data-id="' + esc(p.id) + '" hidden>＋ 上傳照片</label>';
      }
      h += "</div></div>";
    });
    h += "</div>";
    h += '<div class="opt-add"><button type="button" class="btn primary sm" data-act="dl-photo">⬇ 下載 相片表 (.docx)</button></div>';
    h += "</div>";

    h += "</div></section>";
    return h;
  }

  /* ---------- 查驗資訊（查詢） ---------- */
  function infoMatches(sh, r) {
    var q = db.infoQuery || {};
    if (q.mode === "no") {
      var kw = String(q.kw || "").trim();
      if (!kw) return true;
      var hay = [r.no, sh.project.item, sh.project.name, sh.project.contract, r.insp, r.sup, sh.title].join(" ");
      return hay.toLowerCase().indexOf(kw.toLowerCase()) >= 0;
    }
    /* 日期模式：單日查詢 */
    var d = String(r.date || "");
    if (!d) return false;
    if (q.day) return d === q.day;
    return true;
  }

  function infoRows() {
    var out = [];
    db.sheets.forEach(function (sh) {
      (sh.records || []).forEach(function (r) {
        if (infoMatches(sh, r)) out.push({ sh: sh, rec: r });
      });
    });
    out.sort(function (a, b) {
      var x = a.rec.date || "", y = b.rec.date || "";
      if (x !== y) return x < y ? 1 : -1;
      return String(a.rec.no || "").localeCompare(String(b.rec.no || ""));
    });
    return out;
  }

  function infoResultsHTML() {
    var rows = infoRows();
    var h = "";
    h += '<div class="subcard"><div class="subcard-h"><div class="subcard-t">查詢結果</div><div class="spacer"></div>' +
      '<div class="badge sm">' + rows.length + ' 筆</div></div>';

    if (!rows.length) {
      h += '<div class="tbl-empty boxed">查無符合條件的查驗紀錄。</div>';
    } else {
      h += '<div class="tbl-scroll"><table class="tbl"><thead><tr>' +
        '<th class="c" style="width:44px">#</th><th style="width:120px">日期</th><th style="width:110px">編號</th>' +
        '<th>工項</th><th style="width:100px">對應契約</th><th style="width:110px">查驗人員</th><th style="width:110px">監造人員</th>' +
        '<th style="width:150px">工程名稱</th></tr></thead><tbody>';
      rows.forEach(function (o, i) {
        h += '<tr data-act="info-open" data-sid="' + esc(o.sh.id) + '" data-rid="' + esc(o.rec.id) + '" style="cursor:pointer">';
        h += '<td class="c">' + (i + 1) + '</td>';
        h += '<td>' + esc(fmtTw(o.rec.date)) + '</td>';
        h += '<td>' + (esc(o.rec.no) || '<span class="muted-sm">—</span>') + '</td>';
        h += '<td>' + (esc(o.sh.project.item) || '<span class="muted-sm">—</span>') + '</td>';
        h += '<td>' + (esc(o.sh.project.contract) || '<span class="muted-sm">—</span>') + '</td>';
        h += '<td>' + (esc(o.rec.insp) || '<span class="muted-sm">—</span>') + '</td>';
        h += '<td>' + (esc(o.rec.sup) || '<span class="muted-sm">—</span>') + '</td>';
        h += '<td>' + (esc(o.sh.project.name) || '<span class="muted-sm">—</span>') + '</td>';
        h += '</tr>';
      });
      h += '</tbody></table></div>';
      h += '<div class="muted-sm" style="margin-top:8px">點一列可展開該筆的完整資訊（查驗資料表、材料表、照片組）。</div>';
    }
    h += '</div>';

    return h;
  }

  function renderInfo() {
    var q = db.infoQuery || (db.infoQuery = { mode: "date", kw: "", day: "", show: { rec: true, data: true, mat: true } });
    if (!q.show) q.show = { rec: true, data: true, mat: true };
    var rows = infoRows();
    var h = "";

    h += '<section class="card"><div class="card-h"><div class="card-h-main">';
    h += '<div class="subcard-t" style="font-size:17px">🔍 查驗資訊</div>';
    h += '<div class="hint">以「日期」或「編號」查詢所有查驗紀錄表的紀錄。查驗紀錄表只用來新增／修改／刪除，查詢請在這裡。</div>';
    h += '</div><div class="badge">' + rows.length + ' 筆</div></div><div class="card-b">';

    /* 查詢條件 */
    h += '<div class="subcard"><div class="subcard-h"><div class="subcard-t">查詢條件</div><div class="spacer"></div>';
    h += '<button type="button" class="btn ghost sm" data-act="info-clear">清除條件</button></div>';
    h += '<div class="opt-add" style="margin-bottom:10px">';
    h += '<button type="button" class="btn ' + (q.mode === "date" ? "primary" : "ghost") + ' sm" data-act="info-mode" data-mode="date">📅 以日期查詢</button>';
    h += '<button type="button" class="btn ' + (q.mode === "no" ? "primary" : "ghost") + ' sm" data-act="info-mode" data-mode="no">🔢 以編號查詢</button>';
    h += '</div>';

    /* 要查哪些內容（勾選） */
    h += '<div class="opt-add" style="margin-bottom:10px;align-items:center">';
    h += '<span class="muted-sm" style="margin-right:4px">查詢內容：</span>';
    h += '<label class="chk"><input type="checkbox" data-act="info-show" data-key="rec"' + (q.show.rec ? " checked" : "") + '> 查驗紀錄</label>';
    h += '<label class="chk"><input type="checkbox" data-act="info-show" data-key="data"' + (q.show.data ? " checked" : "") + '> 資料表</label>';
    h += '<label class="chk"><input type="checkbox" data-act="info-show" data-key="mat"' + (q.show.mat ? " checked" : "") + '> 材料管控</label>';
    h += '</div>';

    if (q.mode === "no") {
      h += '<div class="opt-add"><input type="text" id="infoKw" data-act="info-kw" value="' + esc(q.kw || "") +
        '" placeholder="輸入編號關鍵字（也可查工項、工程名稱、人員）" style="max-width:420px">';
      h += '<button type="button" class="btn sm" data-act="info-run">查詢</button></div>';
    } else {
      h += '<div class="opt-add">';
      h += '<label class="proj-fld" style="max-width:220px"><span>日期（單日）</span><input class="cell-input" type="date" data-act="info-day" value="' + esc(q.day || "") + '"></label>';
      h += '<button type="button" class="btn sm" data-act="info-today">今天</button>';
      h += '</div>';
      h += '<div class="muted-sm" style="margin-top:7px">選一個日期，查詢該日的紀錄；不選則列出全部紀錄。</div>';
    }
    h += '</div>';

    /* 結果 */
    h += '<div id="infoResults">' + infoResultsHTML() + '</div>';

    /* 展開的詳細 */
    var sel = db.infoSel;
    if (sel) {
      var s2 = sheetById(sel.sid);
      var r2 = s2 ? (s2.records || []).filter(function (x) { return x.id === sel.rid; })[0] : null;
      if (s2 && r2) {
        h += '<div class="subcard"><div class="subcard-h"><div class="subcard-t">紀錄明細</div><div class="spacer"></div>' +
          '<button type="button" class="btn ghost sm" data-act="info-close">收起</button></div>';
        h += '<div class="hdr-layer"><div class="layer-tag">表頭</div><div class="proj-row">';
        h += '<div class="proj-fld"><span>工程名稱</span><div class="std-cell">' + (esc(s2.project.name) || '—') + '</div></div>';
        h += '<div class="proj-fld"><span>工項</span><div class="std-cell">' + (esc(s2.project.item) || '—') + '</div></div>';
        h += '<div class="proj-fld"><span>對應契約</span><div class="std-cell">' + (esc(s2.project.contract) || '—') + '</div></div>';
        h += '</div></div>';
        if (q.show.rec) {
        h += '<div class="hdr-layer"><div class="layer-tag">逐筆紀錄</div><div class="proj-row">';
        h += '<div class="proj-fld"><span>日期</span><div class="std-cell">' + (esc(fmtTw(r2.date)) || '—') + '</div></div>';
        h += '<div class="proj-fld"><span>編號</span><div class="std-cell">' + (esc(r2.no) || '—') + '</div></div>';
        h += '<div class="proj-fld"><span>查驗人員</span><div class="std-cell">' + (esc(r2.insp) || '—') + '</div></div>';
        h += '<div class="proj-fld"><span>監造人員</span><div class="std-cell">' + (esc(r2.sup) || '—') + '</div></div>';
        h += '</div></div>';
        }

        if (q.show.data) {
        h += '<div class="hdr-layer"><div class="layer-tag">查驗資料表<span class="layer-sub">' + s2.dataCols.length + ' 項</span></div>';
        if (!s2.dataCols.length) h += '<div class="muted-sm">（尚無查驗項目）</div>';
        else {
          h += '<div class="tbl-scroll"><table class="tbl"><thead><tr><th class="c" style="width:44px">#</th>' +
            '<th style="width:34%">設計／標準值</th><th>實際量測值</th></tr></thead><tbody>';
          s2.dataCols.forEach(function (c, i) {
            h += '<tr><td class="c">' + (i + 1) + '</td><td class="std-cell">' + (esc(c.std) || '—') + '</td>' +
              '<td>' + esc(actualText(s2, c)) + '</td></tr>';
          });
          h += '</tbody></table></div>';
        }
        h += '</div>';
        }

        if (q.show.mat) {
        h += '<div class="hdr-layer"><div class="layer-tag">材料表<span class="layer-sub">' + s2.mats.length + ' 張</span></div>';
        if (!s2.mats.length) h += '<div class="muted-sm">（尚無材料表）</div>';
        else {
          h += '<div class="tbl-scroll"><table class="tbl"><thead><tr><th class="c" style="width:44px">#</th>' +
            '<th>材料名稱</th><th style="width:80px">單位</th><th style="width:120px">料區</th><th style="width:110px">總合計</th></tr></thead><tbody>';
          s2.mats.forEach(function (m, i) {
            h += '<tr><td class="c">' + (i + 1) + '</td><td>' + (esc(m.name) || '—') + '</td><td>' + (esc(m.unit) || '—') +
              '</td><td>' + (esc(m.zone) || '—') + '</td><td class="num">' + fmtNum(matTotal(m)) + '</td></tr>';
          });
          h += '</tbody></table></div>';
        }
        h += '</div>';
        }

        h += '<div class="hdr-layer"><div class="layer-tag">照片組<span class="layer-sub">' + s2.photos.length + ' 組</span></div>';
        if (!s2.photos.length) h += '<div class="muted-sm">（尚無照片組）</div>';
        else {
          h += '<div class="tbl-scroll"><table class="tbl"><thead><tr><th class="c" style="width:44px">#</th>' +
            '<th>照片地點</th><th>拍攝項目</th><th style="width:110px">日期</th><th style="width:70px">張數</th></tr></thead><tbody>';
          s2.photos.forEach(function (p, i) {
            h += '<tr><td class="c">' + (i + 1) + '</td><td>' + (esc(p.place) || '—') + '</td><td>' + (esc(p.item) || '—') +
              '</td><td>' + (esc(fmtTw(p.date)) || '—') + '</td><td class="c">' + (p.imgs || []).length + '</td></tr>';
          });
          h += '</tbody></table></div>';
        }
        h += '</div>';

        h += '<div class="opt-add"><button type="button" class="btn primary sm" data-act="info-toform" data-sid="' + esc(s2.id) +
          '" data-rid="' + esc(r2.id) + '">🖨 用這筆製作表單</button></div>';
        h += '</div>';
      }
    }

    h += '</div></section>';
    return h;
  }

  function previewInspection(sh, rec) {
    if (!rec) return '<div class="muted-sm">此表尚無逐筆查驗紀錄，請先到「查驗紀錄表」新增一筆。</div>';
    var h = '<div class="doc-prev">';
    h += '<div class="dp-title">工程施工中請驗單(編號:         )</div>';
    h += '<div class="dp-line">一、工程名稱：' + esc(sh.project.name || "") + "</div>";
    h += '<div class="dp-line">二、施工項目與單元位置：</div>';
    h += '<div class="dp-line dp-ind">(一) ' + esc(sh.project.item || "") + "</div>";
    h += '<div class="dp-line">三、預定抽 (查)驗日期：' + esc(fmtTw(rec.date)) + "</div>";
    h += '<div class="dp-line">四、請驗項目(應填樁號里程或尺寸長度)：</div>';
    h += '<div class="dp-line dp-ind">(一) 查驗位置: ' + esc(sh.project.contract || "") + '</div>';
    h += '<div class="dp-line dp-ind">(二) 查驗內容:' + esc(sh.project.item || "") + "</div>";
    h += '<div class="dp-line">五、上列項目報請監造單位查驗。</div>';
    h += '<div class="dp-line dp-right">申請日期： ' + esc(fmtTw(rec.date)) + "</div>";
    h += '<div class="dp-line dp-right">承包商：義力營造股份有限公司</div>';
    h += '<div class="dp-line dp-right">工地主任(負責人)：' + esc(rec.insp || "") + "</div>";
    h += '<div class="dp-line dp-right">此致</div>';
    h += '<div class="dp-line dp-right">監造單位：' + esc(rec.sup || "") + "</div>";
    h += "</div>";
    return h;
  }

  function previewAttach(sh, rec) {
    var h = '<div class="doc-prev">';
    h += '<div class="dp-title">' + esc((sh.project.item || "") + "工程-" + (sh.project.name || "")) + "</div>";
    h += '<table class="dp-tbl"><thead><tr><th style="width:70px">契約項次</th><th>項目及說明</th><th style="width:50px">單位</th>' +
      '<th style="width:60px">查驗數量</th><th style="width:60px">監造覆核</th></tr></thead><tbody>';
    h += "<tr><td>" + esc(rec && rec.no ? rec.no : "-") + "</td><td>" + esc(sh.project.item || "") + "</td><td></td><td></td><td></td></tr>";
    sh.dataCols.forEach(function (c) {
      var unit = "";
      parseTmpl(c.tmpl).forEach(function (k) { if (k.t === "slot" && k.unit && !unit) unit = k.unit; });
      h += "<tr><td>-</td><td>" + esc(c.std) + "</td><td>" + esc(unit) + "</td><td></td><td></td></tr>";
    });
    sh.mats.forEach(function (m) {
      h += "<tr><td>-</td><td>" + esc(m.name) + "</td><td>" + esc(m.unit) + "</td><td>" + fmtNum(matTotal(m)) + "</td><td></td></tr>";
    });
    h += "</tbody></table>";
    h += '<div class="dp-line" style="margin-top:10px">施工單位: 　　　　　　　　　　　　　　監造單位:</div>';
    h += "</div>";
    return h;
  }
  /* ---------- 下載 ---------- */
  function download(bytes, filename, mime) {
    var blob = new Blob([bytes], { type: mime });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }
  function safeName(s) { return String(s || "表單").replace(/[\\/:*?"<>|]/g, "_").slice(0, 60); }

  /* ---------- 圖片壓縮 ---------- */
  function compressImage(file, maxDim, quality) {
    return new Promise(function (resolve, reject) {
      var fr = new FileReader();
      fr.onload = function () {
        var img = new Image();
        img.onload = function () {
          var w = img.width, h = img.height;
          var sc = Math.min(1, maxDim / Math.max(w, h));
          var cw = Math.round(w * sc), ch = Math.round(h * sc);
          var cv = document.createElement("canvas");
          cv.width = cw; cv.height = ch;
          var ctx = cv.getContext("2d");
          ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, cw, ch);
          ctx.drawImage(img, 0, 0, cw, ch);
          var dataUrl = cv.toDataURL("image/jpeg", quality);
          resolve({ dataUrl: dataUrl, w: cw, h: ch, ext: "jpeg" });
        };
        img.onerror = function () { reject(new Error("圖片讀取失敗")); };
        img.src = fr.result;
      };
      fr.onerror = function () { reject(new Error("檔案讀取失敗")); };
      fr.readAsDataURL(file);
    });
  }

  /* ---------- 事件：輸入 ---------- */
  function onInput(e) {
    var t = e.target;
    var act = t.getAttribute && t.getAttribute("data-act");
    if (!act) return;

    /* 表單製作頁的欄位 */
    if (act === "form-sheet") {
      db.formSheetId = t.value;
      var s0 = sheetById(t.value);
      db.formRecordId = s0 && s0.records.length ? s0.records[0].id : null;
      save(); render(); return;
    }
    if (act === "form-record") { db.formRecordId = t.value; save(); render(); return; }

    /* 查驗資訊條件 */
    if (act === "info-kw") {
      db.infoQuery.kw = t.value; save();
      var box = $("infoResults");
      if (box) box.innerHTML = infoResultsHTML();
      return;
    }
    if (act === "info-day") { db.infoQuery.day = t.value; db.infoSel = null; save(); render(); return; }
    if (act === "info-show") {
      var sk = t.getAttribute("data-key");
      if (!db.infoQuery.show) db.infoQuery.show = { rec: true, data: true, mat: true };
      db.infoQuery.show[sk] = !!t.checked; save(); render(); return;
    }

    var sh = activeSheet();
    if (!sh) return;
    var id = t.getAttribute("data-id");

    if (act === "sheet-title") { sh.title = t.value; save(); renderNav(); return; }
    if (act === "proj-name") { sh.project.name = t.value; save(); return; }
    if (act === "proj-item") { sh.project.item = t.value; save(); renderNav(); return; }
    if (act === "proj-contract") { sh.project.contract = t.value; save(); return; }

    if (act === "rec-date" || act === "rec-insp" || act === "rec-sup" || act === "rec-no") {
      var r = sh.records.filter(function (x) { return x.id === id; })[0];
      if (!r) return;
      var k = act === "rec-date" ? "date" : act === "rec-insp" ? "insp" : act === "rec-sup" ? "sup" : "no";
      r[k] = t.value; save(); return;
    }
    if (act === "mat-zone") {
      var mz = sh.mats.filter(function (x) { return x.id === id; })[0];
      if (mz) { mz.zone = t.value; save(); }
      return;
    }
    /* 相片表欄位 */
    if (act === "ph-place" || act === "ph-item" || act === "ph-date" || act === "ph-note") {
      var ph = sh.photos.filter(function (x) { return x.id === id; })[0];
      if (!ph) return;
      var pk = act === "ph-place" ? "place" : act === "ph-item" ? "item" : act === "ph-date" ? "date" : "note";
      ph[pk] = t.value; save(); return;
    }

    var col = sh.dataCols.filter(function (x) { return x.id === id; })[0];
    if (!col) return;
    if (act === "col-std") { col.std = t.value; save(); return; }
    if (act === "col-calc") {
      col.calc = t.value; save();
      var outs = document.querySelector('[data-calc="' + id + '"]');
      if (outs) {
        var nr0 = rowCalc(sh, col);
        if (nr0 && nr0.v !== undefined) { outs.className = "calc-out"; outs.innerHTML = "＝<b>" + fmtNum(nr0.v) + "</b>"; }
        else if (nr0 && nr0.na) { outs.className = "calc-out na"; outs.innerHTML = "＝<b>—</b>"; }
        else if (nr0 && nr0.err) { outs.className = "calc-out bad"; outs.innerHTML = "＝<b>" + esc(nr0.err) + "</b>"; }
        else outs.parentNode.removeChild(outs);
      }
      return;
    }
    if (act === "col-tmpl") {
      col.tmpl = t.value; save();
      var pv = document.querySelector('[data-prev="' + id + '"]');
      if (pv) pv.innerHTML = tmplPreview(col.tmpl);
      return;
    }
    if (act === "slot") {
      var key = t.getAttribute("data-slot"), vals = colVals(sh, col);
      vals[key] = t.value; save();
      var out = document.querySelector('[data-calc="' + id + '"]');
      if (out) {
        var nr = rowCalc(sh, col);
        if (nr && nr.v !== undefined) out.innerHTML = "＝<b>" + fmtNum(nr.v) + "</b>";
        else if (nr && nr.na) out.innerHTML = "＝<b>—</b>";
      }
      sh.dataCols.forEach(function (c) {
        if (!c.calc || c.id === id) return;
        var o2 = document.querySelector('[data-calc="' + c.id + '"]');
        if (!o2) return;
        var n2 = rowCalc(sh, c);
        if (n2 && n2.v !== undefined) o2.innerHTML = "＝<b>" + fmtNum(n2.v) + "</b>";
        else if (n2 && n2.na) o2.innerHTML = "＝<b>—</b>";
      });
      return;
    }
  }

  /* 數量輸入（即時更新合計） */
  document.addEventListener("input", function (e) {
    var t = e.target;
    if (!t.getAttribute || t.getAttribute("data-act") !== "mat-qty") return;
    var sh = activeSheet();
    if (!sh) return;
    var mid = t.getAttribute("data-id"), eid = t.getAttribute("data-eid");
    var m = sh.mats.filter(function (x) { return x.id === mid; })[0];
    if (!m) return;
    var arr = matEntries(m);
    if (eid) {
      var e2 = arr.filter(function (x) { return x.id === eid; })[0];
      if (e2) e2.v = t.value;
    } else {
      var ne = { id: uid(), v: t.value };
      arr.push(ne);
      t.setAttribute("data-eid", ne.id);
    }
    save();
    var el = document.querySelector('[data-tot="' + mid + '"]');
    if (el) el.textContent = fmtNum(matTotal(m));
    var sum = document.getElementById("matSum");
    if (sum) sum.innerHTML = matSumHTML(sh);
  });

  /* ---------- 事件：點擊 ---------- */
  var PILE_TPL = [
    ["上D19◎12cm", "上D19；{cm}／{支}", ""],
    ["下D19◎20cm", "下D19；{cm}／{支}", ""],
    ["深度L=21.55m", "深度＝{m}", ""],
    ["主筋搭接Ld=1m", "主筋搭接Ld＝{m}", ""],
    ["銲道≧4.5cm，三處", "銲道＝{cm}，{處}", ""],
    ["箍筋搭接Ld=60cm", "箍筋搭接Ld＝{cm}", ""],
    ["兩處焊道≧10cm", "焊道＝{cm}，{處}", ""],
    ["儀器高：EL", "EL＝{m}", ""],
    ["垂直度≦1/100", "垂直度≦1/100　{}", ""],
    ["鋼筋頂EL1.2", "EL：{m}", "=r8-r3+0.1"],
    ["D≧60cm", "D＝{cm}", ""]
  ];

  function onClick(e) {
    var t = e.target.closest ? e.target.closest("[data-act]") : null;
    if (!t) return;
    var act = t.getAttribute("data-act"), id = t.getAttribute("data-id");
    var sh = activeSheet();

    if (act === "page") {
      e.preventDefault();
      var np = t.getAttribute("data-page") || "sheet";
      if (db.page === "cam" && np !== "cam" && window.CAM) window.CAM.stop();
      db.page = np;
      save(); render(); window.scrollTo({ top: 0, behavior: "smooth" }); return;
    }
    if (act === "goto-cam") {
      if (sh) db.activeId = sh.id;
      db.page = "cam"; save();
      if (window.CAM) {
        window.CAM.enter(sh ? sh.id : null).then(function () { render(); window.scrollTo({ top: 0, behavior: "smooth" }); });
      } else { render(); }
      return;
    }
    if (act === "goto-forms") {
      if (sh) { db.formSheetId = sh.id; db.formRecordId = sh.records.length ? sh.records[0].id : null; }
      db.page = "forms"; save(); render(); window.scrollTo({ top: 0, behavior: "smooth" }); return;
    }
    if (act === "nav") {
      e.preventDefault();
      db.activeId = id; db.page = "sheet"; save(); render();
      window.scrollTo({ top: 0, behavior: "smooth" }); return;
    }
    if (act === "sheet-new") {
      var s = normSheet({ id: uid(), title: "新查驗紀錄表", locked: true, project: { name: "", item: "", contract: "" }, records: [], dataCols: [], mats: [], photos: [], dataVals: {} });
      db.sheets.push(s); db.activeId = s.id; db.page = "sheet"; save(); render();
      toast("已建立新的查驗紀錄表"); return;
    }

    /* 人員名單 */
    if (act === "ppl-add") {
      var kind = t.getAttribute("data-kind");
      var inp = $(kind === "insp" ? "pplInsp" : "pplSup");
      var nm = inp ? String(inp.value || "").trim() : "";
      if (!nm) { toast("請輸入姓名", "bad"); if (inp) inp.focus(); return; }
      var arr = kind === "insp" ? db.people.insp : db.people.sup;
      if (arr.indexOf(nm) >= 0) { toast("名單已有「" + nm + "」", "bad"); return; }
      arr.push(nm); save(); render(); toast("已加入「" + nm + "」"); return;
    }
    if (act === "ppl-del") {
      var k2 = t.getAttribute("data-kind"), ix = parseInt(t.getAttribute("data-idx"), 10);
      var a2 = k2 === "insp" ? db.people.insp : db.people.sup;
      if (ix >= 0 && ix < a2.length) a2.splice(ix, 1);
      save(); render(); return;
    }
    if (act === "ppl-lock") {
      if (!db.peopleLocked) {
        if (!db.people.insp.length && !db.people.sup.length) { toast("請先輸入人員名單", "bad"); return; }
        if (!confirm("鎖定後人員名單不可再增減，查驗紀錄只能從下拉選單挑選。確定鎖定？")) return;
      }
      db.peopleLocked = !db.peopleLocked; save(); render();
      toast(db.peopleLocked ? "🔒 人員名單已鎖定（按「✏️ 編輯」可再修改）" : "✏️ 人員名單編輯中，可增減名單"); return;
    }

    /* 料區 */
    if (act === "zone-add") {
      var zi = $("zoneName"), zn = zi ? String(zi.value || "").trim() : "";
      if (!zn) { toast("請輸入料區名稱", "bad"); if (zi) zi.focus(); return; }
      if (db.zones.indexOf(zn) >= 0) { toast("料區已有「" + zn + "」", "bad"); return; }
      db.zones.push(zn); save(); render(); toast("已加入料區「" + zn + "」"); return;
    }
    if (act === "zone-del") {
      var zx = parseInt(t.getAttribute("data-idx"), 10);
      if (zx >= 0 && zx < db.zones.length) db.zones.splice(zx, 1);
      save(); render(); return;
    }
    if (act === "zone-lock") {
      if (!db.zonesLocked) {
        if (!db.zones.length) { toast("請先設定料區名稱", "bad"); return; }
        if (!confirm("鎖定後料區不可再增減，材料表只能從下拉選單挑選。確定鎖定？")) return;
      }
      db.zonesLocked = !db.zonesLocked; save(); render();
      toast(db.zonesLocked ? "🔒 料區已鎖定（按「✏️ 編輯」可再修改）" : "✏️ 料區編輯中，可增減料區"); return;
    }

    /* 查驗資訊 */
    if (act === "info-mode") {
      db.infoQuery.mode = t.getAttribute("data-mode") || "date";
      db.infoSel = null; save(); render(); return;
    }
    if (act === "info-clear") {
      db.infoQuery = { mode: db.infoQuery.mode || "date", kw: "", day: "", show: (db.infoQuery.show || { rec: true, data: true, mat: true }) };
      db.infoSel = null; save(); render(); return;
    }
    if (act === "info-run") { save(); render(); return; }
    if (act === "info-today") {
      db.infoQuery.day = todayISO(); db.infoSel = null; save(); render(); return;
    }
    if (act === "info-open") {
      db.infoSel = { sid: t.getAttribute("data-sid"), rid: t.getAttribute("data-rid") };
      save(); render(); return;
    }
    if (act === "info-close") { db.infoSel = null; save(); render(); return; }
    if (act === "info-toform") {
      db.formSheetId = t.getAttribute("data-sid");
      db.formRecordId = t.getAttribute("data-rid");
      db.page = "forms"; save(); render(); window.scrollTo({ top: 0, behavior: "smooth" }); return;
    }

    if (!sh) return;

    if (act === "lock") {
      sh.locked = !sh.locked; save(); render();
      toast(sh.locked ? "🔒 已鎖定，固定內容不可修改（按「✏️ 編輯」可再改）" : "✏️ 編輯中，可修改表頭、欄位與固定內容（再按一次回復鎖定）"); return;
    }
    if (act === "rec-add") {
      sh.records.push({ id: uid(), date: todayISO(), insp: "", sup: "", no: "" });
      save(); render(); return;
    }
    if (act === "rec-del") {
      sh.records = sh.records.filter(function (x) { return x.id !== id; });
      save(); render(); return;
    }
    if (act === "col-add") {
      var st = (($("colStd") || {}).value || "").trim();
      var tp = (($("colTmpl") || {}).value || "").trim() || "{}";
      var cl = (($("colCalc") || {}).value || "").trim();
      if (!st && tp === "{}") { toast("請填寫設計／標準值", "bad"); if ($("colStd")) $("colStd").focus(); return; }
      sh.dataCols.push({ id: uid(), std: st, tmpl: tp, calc: cl });
      save(); render(); return;
    }
    if (act === "tmpl-pile") {
      if (sh.dataCols.length && !confirm("會把這 11 項範本加在現有 " + sh.dataCols.length + " 項之後，確定？")) return;
      PILE_TPL.forEach(function (r) { sh.dataCols.push({ id: uid(), std: r[0], tmpl: r[1], calc: r[2] }); });
      save(); render(); toast("已套用預壘樁範本 11 項"); return;
    }
    if (act === "col-del") {
      if (!confirm("確定移除這項查驗項目？已填的實際量測值也會一併刪除。")) return;
      sh.dataCols = sh.dataCols.filter(function (x) { return x.id !== id; });
      delete sh.dataVals[id]; save(); render(); return;
    }
    if (act === "mat-add") {
      var mn = ($("matName") || {}).value || "", mu = ($("matUnit") || {}).value || "";
      if (!mn.trim()) { toast("請填寫材料名稱", "bad"); if ($("matName")) $("matName").focus(); return; }
      sh.mats.push({ id: uid(), name: mn.trim(), unit: mu.trim(), zone: "", entries: [] });
      save(); render(); toast("已新增材料表「" + mn.trim() + "」"); return;
    }
    if (act === "mat-del") {
      if (!confirm("確定移除這張材料表？已填的數量也會一併刪除。")) return;
      sh.mats = sh.mats.filter(function (x) { return x.id !== id; });
      save(); render(); return;
    }
    if (act === "mat-qty-add") {
      var mm = sh.mats.filter(function (x) { return x.id === id; })[0];
      if (!mm) return;
      matEntries(mm).push({ id: uid(), v: "" });
      save(); render();
      var all = document.querySelectorAll('[data-act="mat-qty"][data-id="' + id + '"]');
      if (all.length) all[all.length - 1].focus();
      return;
    }
    if (act === "mat-qty-del") {
      var eid2 = t.getAttribute("data-eid");
      var mm2 = sh.mats.filter(function (x) { return x.id === id; })[0];
      if (!mm2) return;
      mm2.entries = matEntries(mm2).filter(function (x) { return x.id !== eid2; });
      save(); render(); return;
    }
    if (act === "sheet-del") {
      if (!confirm("確定刪除「" + (sh.title || "未命名") + "」這張查驗紀錄表？\n它的查驗資料與材料管控也會一併刪除。")) return;
      db.sheets = db.sheets.filter(function (x) { return x.id !== sh.id; });
      db.activeId = db.sheets.length ? db.sheets[0].id : null;
      if (db.formSheetId === sh.id) { db.formSheetId = db.activeId; db.formRecordId = null; }
      save(); render(); toast("已刪除"); return;
    }
    if (act === "print") { window.print(); return; }

    /* 相片表 */
    if (act === "ph-add") {
      var place = ($("phPlace") || {}).value || "";
      var item = ($("phItem") || {}).value || "";
      var date = ($("phDate") || {}).value || todayISO();
      var note = ($("phNote") || {}).value || "";
      if (!place.trim() && !item.trim()) { toast("請至少填寫照片地點或拍攝項目", "bad"); return; }
      sh.photos.push({ id: uid(), place: place.trim(), item: item.trim(), date: date, note: note.trim(), imgs: [] });
      save(); render(); toast("已新增一組照片"); return;
    }
    if (act === "ph-del") {
      if (!confirm("確定移除這組照片？")) return;
      sh.photos = sh.photos.filter(function (x) { return x.id !== id; });
      save(); render(); return;
    }
    if (act === "ph-img-del") {
      var p0 = sh.photos.filter(function (x) { return x.id === id; })[0];
      if (!p0) return;
      var j = parseInt(t.getAttribute("data-idx"), 10);
      if (j >= 0 && j < p0.imgs.length) p0.imgs.splice(j, 1);
      save(); render(); return;
    }

    /* 下載 */
    if (act === "dl-insp") {
      var rec1 = formRecord(sh);
      if (!rec1) { toast("此表尚無逐筆查驗紀錄", "bad"); return; }
      (async function () {
        try {
          var b1 = await window.TPLGen.insp(sh, rec1);
          download(b1, "查驗單_" + safeName(rec1.no || sh.project.item) + ".docx",
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
          toast("已產生查驗單");
        } catch (err) { toast("產生失敗：" + err.message, "bad"); }
      })();
      return;
    }
    if (act === "dl-attach") {
      var rec2 = formRecord(sh);
      (async function () {
        try {
          var b2 = await window.TPLGen.att(sh, rec2);
          download(b2, "查驗單附件_" + safeName(sh.project.item) + ".xlsx",
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
          toast("已產生查驗單附件");
        } catch (err) { toast("產生失敗：" + err.message, "bad"); }
      })();
      return;
    }
    if (act === "dl-photo") {
      if (!sh.photos.length) { toast("尚無照片組", "bad"); return; }
      (async function () {
        try {
          var b3 = await window.TPLGen.photo(sh);
          download(b3, "查驗相片表_" + safeName(sh.project.item) + ".docx",
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
          toast("已產生相片表");
        } catch (err) { toast("產生失敗：" + err.message, "bad"); }
      })();
      return;
    }
  }

  /* 照片上傳 */
  document.addEventListener("change", function (e) {
    var t = e.target;
    if (!t.getAttribute || t.getAttribute("data-act") !== "ph-img-add") return;
    var sh = activeSheet();
    if (!sh) return;
    var id = t.getAttribute("data-id");
    var p = sh.photos.filter(function (x) { return x.id === id; })[0];
    if (!p) return;
    var files = Array.prototype.slice.call(t.files || []);
    if (!files.length) return;
    var room = 3 - p.imgs.length;
    files = files.slice(0, room);
    Promise.all(files.map(function (f) { return compressImage(f, 1000, 0.72); }))
      .then(function (res) {
        res.forEach(function (r) { if (p.imgs.length < 3) p.imgs.push(r); });
        save(); render();
        toast("已加入 " + res.length + " 張照片");
      })
      .catch(function (err) { toast("照片處理失敗：" + err.message, "bad"); });
    t.value = "";
  });

  /* ---------- 匯出 / 匯入 ---------- */
  function exportJSON() {
    var blob = new Blob([JSON.stringify(db, null, 2)], { type: "application/json" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "查驗助手v2_備份_" + todayISO() + ".json";
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    toast("已匯出備份");
  }
  function importJSON(file) {
    var fr = new FileReader();
    fr.onload = function () {
      try {
        var obj = JSON.parse(fr.result);
        if (!obj || !Array.isArray(obj.sheets)) throw new Error("格式不符");
        if (!confirm("匯入會覆蓋目前所有資料（共 " + db.sheets.length + " 張表），確定？")) return;
        if (!obj.people || typeof obj.people !== "object") obj.people = { insp: [], sup: [] };
        if (!Array.isArray(obj.people.insp)) obj.people.insp = [];
        if (!Array.isArray(obj.people.sup)) obj.people.sup = [];
        if (typeof obj.peopleLocked !== "boolean") obj.peopleLocked = true;
        if (!Array.isArray(obj.zones)) obj.zones = [];
        if (typeof obj.zonesLocked !== "boolean") obj.zonesLocked = true;
        if (obj.page !== "forms") obj.page = "sheet";
        obj.sheets.forEach(normSheet);
        db = obj;
        if (!db.activeId && db.sheets.length) db.activeId = db.sheets[0].id;
        save(); render(); toast("已匯入 " + db.sheets.length + " 張表");
      } catch (err) { toast("匯入失敗：" + err.message, "bad"); }
    };
    fr.readAsText(file);
  }

  /* ---------- 表單產生器（以範本為底） ---------- */
  if (window.TPLGen && window.TPLGen.setCtx) {
    window.TPLGen.setCtx({
      parseTmpl: parseTmpl, numOf: numOf, fmtNum: fmtNum,
      matTotal: matTotal, actualText: actualText
    });
  }

  /* ---------- 對外介面（給 cam.js 用） ---------- */
  window.V2APP = {
    esc: esc, uid: uid, todayISO: todayISO, toast: toast,
    getDB: function () { return db; },
    render: render
  };

  /* ---------- 初始化 ---------- */
  document.addEventListener("input", onInput);
  document.addEventListener("change", onInput);
  document.addEventListener("click", function (e) {
    if (window.CAM) window.CAM.onClick(e);
    onClick(e);
  });
  document.addEventListener("change", function (e) {
    if (window.CAM) window.CAM.onChange(e);
    if (window.CAM && window.CAM.onFileChange) window.CAM.onFileChange(e);
  });
  $("expBtn").addEventListener("click", exportJSON);
  $("impBtn").addEventListener("click", function () { $("impFile").click(); });
  $("impFile").addEventListener("change", function (e) {
    if (e.target.files && e.target.files[0]) importJSON(e.target.files[0]);
    e.target.value = "";
  });

  render();

  /* ---------- 雲端後端（Supabase） ---------- */
  /* 本機 localStorage 當快取，雲端 v2_state 當正本。
     雲端有較新資料時，重新載入並重繪；本機較新時由 cloud.js 自動推上去。 */
  if (window.V2CLOUD) {
    window.V2CLOUD.onChange(function (evt, d) {
      if (evt === "pull" && d && d.changed) {
        db = load();
        if (lockMigrationApplied) { lockMigrationApplied = false; save(); }
        render();
        toast("已從雲端同步最新資料");
      }
      if (evt === "error" && d && d.where === "pullState") {
        setCloudBadge(false);
      }
      if (evt === "push" || evt === "ready") setCloudBadge(true);
    });
    window.V2CLOUD.init().then(function () {
      setCloudBadge(window.V2CLOUD.info().online);
    });
  }

  function setCloudBadge(ok) {
    var el = $("cloudBadge");
    if (!el) return;
    el.textContent = ok ? "☁ 已連線雲端" : "⚠ 離線（本機暫存）";
    el.className = "cloud-badge " + (ok ? "on" : "off");
  }
})();
