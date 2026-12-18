/* v2/modC.js — 模組 C：三合一正式表單自動套版（overlay）
 * 1. 資料模型：表頭共用層（sh.header）+ 單列查驗編號層（sh.records[]）
 * 2. 民國年格式：115年12月4日10時30分 / 115.12.04
 * 3. 同前綴編號簡寫：PLAT-7、9、2、4、6、8
 * 4. 匯出前缺漏健檢：時間、人員、至少 1 張照片
 * 5. 三份文件：F-24-19 請驗單(docx) / 查驗單附件(xlsx) / 照片記錄表(docx，每頁 3 格)
 */
(function (global) {
  "use strict";

  var VERSION = "20261210a";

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
  function pad2(n) { return ("0" + n).slice(-2); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" }[c];
    });
  }

  /* ============================================================
     民國年格式
     ============================================================ */
  function parseISO(s) {
    var m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2}))?/.exec(String(s || "").trim());
    if (!m) return null;
    return { y: +m[1], m: +m[2], d: +m[3], hh: m[4] != null ? +m[4] : null, mm: m[5] != null ? +m[5] : null };
  }
  function rocY(y) { return y - 1911; }

  /* 115年12月4日10時30分 */
  function fmtRocFull(s) {
    var d = parseISO(s);
    if (!d) return String(s || "");
    var out = rocY(d.y) + "\u5e74" + d.m + "\u6708" + d.d + "\u65e5";
    if (d.hh != null) out += d.hh + "\u6642" + pad2(d.mm || 0) + "\u5206";
    return out;
  }
  /* 115.12.04 */
  function fmtRocDot(s) {
    var d = parseISO(s);
    if (!d) return String(s || "");
    return rocY(d.y) + "." + pad2(d.m) + "." + pad2(d.d);
  }
  /* 115年12月4日 */
  function fmtRocDate(s) {
    var d = parseISO(s);
    if (!d) return String(s || "");
    return rocY(d.y) + "\u5e74" + d.m + "\u6708" + d.d + "\u65e5";
  }

  /* 115.12.04 10:30（有時間才接在後面，中間留半形空格） */
  function rocDotTime(s) {
    var d = parseISO(s);
    if (!d) return String(s || "");
    var out = rocY(d.y) + "." + pad2(d.m) + "." + pad2(d.d);
    if (d.hh != null) out += " " + pad2(d.hh) + ":" + pad2(d.mm || 0);
    return out;
  }

  /* ============================================================
     同前綴簡寫
     ============================================================ */
  function shortNos(list) {
    var arr = (list || []).map(function (s) { return String(s || "").trim(); }).filter(Boolean);
    if (!arr.length) return "";
    var groups = [];
    arr.forEach(function (s) {
      var m = /^(.*?)(\d+)$/.exec(s);
      if (!m) { groups.push({ pre: null, raw: s }); return; }
      var pre = m[1], num = m[2], g = null;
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
     資料模型：表頭層 + 單列層
     ============================================================ */
  function headerOf(sh) {
    var h = (sh && sh.header) || {};
    var p = (sh && sh.project) || {};
    /* 主檔實際欄位：project.name / project.item / project.contract
       舊資料另存 contractNo / contractText → 兩組都支援 */
    var item = h.workItemFull || h.workSpecOnly || p.item || p.contractText || "";
    var code = h.workItemCode || p.contract || p.contractNo || "";
    var joined = [code, item].filter(Boolean).join("\uff0c");
    return {
      projectName: h.projectName || p.name || "",
      workItemCodeAndSpec: h.workItemCodeAndSpec || joined || item || "",
      workSpecOnly: item,
      workItemShort: h.workItemShort || p.item || "",
      contractor: h.contractor || "",
      siteManager: h.siteManager || "",
      supervisor: h.supervisorOrg || h.supervisor || "\u76e3\u9020\u55ae\u4f4d",
      formSerialNo: h.officialNo || h.formSerialNo || "",
      formCode: h.formCode || "F-24-19",
      officialNo: h.officialNo || "",
      scheduledCheckTime: h.scheduledTime || h.scheduledCheckTime || "",
      applyDate: h.applyDate || ""
    };
  }
  function selectedRecords(sh) {
    return (sh.records || []).filter(function (r) { return r && r.no && r.selected !== false; });
  }
  function photoCountOf(sh, rec) {
    var n = 0;
    (sh.photos || []).forEach(function (g) {
      if (String(g.place || "") === String(rec.no || "") && String(g.date || "") === String(rec.date || "")) {
        n += (g.imgs || []).length;
      }
    });
    return n;
  }

  /* ============================================================
     缺漏健檢
     ============================================================ */
  function healthCheck(sh) {
    var recs = selectedRecords(sh);
    var issues = [];
    if (!recs.length) issues.push({ level: "fatal", msg: "\u6c92\u6709\u52fe\u9078\u4efb\u4f55\u67e5\u9a57\u7de8\u865f" });
    recs.forEach(function (r) {
      var miss = [];
      if (!r.inspectTime && !r.checkTime && !r.date) miss.push("\u67e5\u9a57\u6642\u9593");
      var insps = (global.V2DATA && global.V2DATA.inspectors) ? global.V2DATA.inspectors(r) : (r.insp ? [r.insp] : []);
      if (!insps.length) miss.push("\u67e5\u9a57\u4eba\u54e1");
      if (photoCountOf(sh, r) < 1) miss.push("\u7167\u7247");
      /* SPEC-20261218a 規格四-3：實測尺寸未填或未判定 */
      var dims = Array.isArray(r.dimensions) ? r.dimensions : [];
      if (dims.length) {
        var unfilled = dims.filter(function (d) { return d && !String(d.actual || "").trim(); }).length;
        var undecided = dims.filter(function (d) { return d && String(d.actual || "").trim() && d.pass === null; }).length;
        if (unfilled) miss.push("\u5be6\u6e2c\u5c3a\u5bf8\u672a\u586b " + unfilled + " \u9805");
        if (undecided) miss.push("\u5c1a\u6709 " + undecided + " \u9805\u672a\u5224\u5b9a");
      }
      if (miss.length) issues.push({ level: "warn", no: r.no, msg: (r.no || "\uff08\u672a\u586b\u7de8\u865f\uff09") + " \u7f3a\uff1a" + miss.join("\u3001") });
    });
    var h = headerOf(sh);
    if (!h.projectName) issues.push({ level: "warn", msg: "\u8868\u982d\u7f3a\u300c\u5de5\u7a0b\u540d\u7a31\u300d" });
    if (!h.workItemCodeAndSpec) issues.push({ level: "warn", msg: "\u8868\u982d\u7f3a\u300c\u65bd\u5de5\u9805\u76ee\u8207\u55ae\u5143\u4f4d\u7f6e\u300d" });
    return { ok: issues.filter(function (i) { return i.level === "fatal"; }).length === 0, issues: issues, count: recs.length };
  }

  /* ============================================================
     範本載入
     ============================================================ */
  var tplReady = null;
  function ensureTpl() {
    if (tplReady) return tplReady;
    tplReady = (function () {
      if (global.TPL) return Promise.resolve(global.TPL);
      if (global.TPLGen && global.TPLGen.ready) return global.TPLGen.ready();
      return Promise.reject(new Error("\u7bc4\u672c\u8cc7\u6e90\u672a\u8f09\u5165"));
    })();
    return tplReady;
  }
  function b64ToU8(b64) {
    var bin = atob(b64), n = bin.length, u = new Uint8Array(n);
    for (var i = 0; i < n; i++) u[i] = bin.charCodeAt(i);
    return u;
  }
  function b64ToText(b64) { return new TextDecoder("utf-8").decode(b64ToU8(b64)); }
  function dataUrlToBytes(u) {
    var i = String(u).indexOf(",");
    return b64ToU8(String(u).slice(i + 1));
  }

  /* ============================================================
     文件一：F-24-19 工程施工中請驗單（docx）
     ============================================================ */
  function buildForm19(sh) {
    return ensureTpl().then(function (TPL) {
      var parts = TPL.insp;
      var doc = b64ToText(parts["word/document.xml"]);
      var h = headerOf(sh);
      var recs = selectedRecords(sh);
      var nos = recs.map(function (r) { return r.no; });
      var locText = shortNos(nos);
      var when = h.scheduledCheckTime || (recs[0] && (recs[0].checkTime || recs[0].date)) || "";

      var itemsText = h.workItemCodeAndSpec;
      if (locText) itemsText = itemsText ? itemsText + "\n" + locText : locText;

      var map = {
        "@@K:PROJECT@@": h.projectName,
        "@@K:ITEMS@@": itemsText,
        "@@K:DATEVISIT@@": fmtRocFull(when),
        "@@K:DATEAPPLY@@": fmtRocDate(h.applyDate || new Date().toISOString().slice(0, 10)),
        "@@K:NO@@": locText,
        "@@K:ITEM@@": h.workSpecOnly,
        "@@K:INSP@@": [h.contractor, h.siteManager].filter(Boolean).join(" / "),
        "@@K:SUP@@": h.supervisor
      };

      // 兩處 @@K:DATETW@@ 依序拆成 查驗日期 / 申請日期
      var dseq = 0;
      doc = doc.replace(/<w:t xml:space="preserve">@@K:DATETW@@<\/w:t>/g, function () {
        var key = dseq === 0 ? "@@K:DATEVISIT@@" : "@@K:DATEAPPLY@@";
        dseq++;
        return '<w:t xml:space="preserve">' + esc(map[key] || "") + "</w:t>";
      });

      Object.keys(map).forEach(function (k) {
        var v = esc(map[k] || "");
        doc = doc.split(k).join(v);
      });

      /* 多行值（如「施工項目」的項次 + 編號清單）→ 在 run 內用 <w:br/> 逐行展開，
         否則兩個字串會黏在同一行（實測會變成「…直徑=60cm PLAT-7、9、2、4」）。 */
      doc = doc.replace(
        /<w:r>((?:<w:rPr>(?:(?!<\/w:rPr>)[\s\S])*?<\/w:rPr>)?)<w:t xml:space="preserve">([^<]*)<\/w:t><\/w:r>/g,
        function (all, rpr, text) {
          if (text.indexOf("\n") < 0) return all;
          var lines = text.split("\n"), out = "";
          for (var i = 0; i < lines.length; i++) {
            if (i) out += "<w:r>" + rpr + "<w:br/></w:r>";
            out += "<w:r>" + rpr + '<w:t xml:space="preserve">' + lines[i] + "</w:t></w:r>";
          }
          return out;
        }
      );

      // 標題編號
      if (h.formSerialNo) {
        doc = doc.replace(/\u5de5\u7a0b\u65bd\u5de5\u4e2d\u8acb\u9a57\u55ae\(\u7de8\u865f:[^)]*\)/g, "\u5de5\u7a0b\u65bd\u5de5\u4e2d\u8acb\u9a57\u55ae(\u7de8\u865f:" + esc(h.formSerialNo) + ")");
      }

      var files = [];
      Object.keys(parts).forEach(function (name) {
        if (name === "word/document.xml") files.push({ name: name, data: doc });
        else files.push({ name: name, data: b64ToU8(parts[name]) });
      });
      return { name: "01_F-24-19_\u5de5\u7a0b\u65bd\u5de5\u4e2d\u8acb\u9a57\u55ae.docx", data: global.MiniZip.zip(files) };
    });
  }

  /* ============================================================
     文件二：查驗單附件（xlsx 明細表）
     欄位：項次｜查驗編號｜區域位置｜檢驗項目與規格｜現場查驗時間｜現場查驗人員｜照片張數｜備註
     ============================================================ */
  function buildAttXlsx(sh) {
    return ensureTpl().then(function (TPL) {
      var parts = TPL.att;
      var h = headerOf(sh);
      var recs = selectedRecords(sh);

      var HEAD = ["\u9805\u6b21", "\u67e5\u9a57\u7de8\u865f", "\u5340\u57df\u4f4d\u7f6e", "\u6aa2\u9a57\u9805\u76ee\u8207\u898f\u683c", "\u73fe\u5834\u67e5\u9a57\u6642\u9593", "\u73fe\u5834\u67e5\u9a57\u4eba\u54e1", "\u7167\u7247\u5f35\u6578", "\u5099\u8a3b"];
      var sst = HEAD.slice();
      function sidx(v) {
        var s = String(v == null ? "" : v);
        var i = sst.indexOf(s);
        if (i < 0) { sst.push(s); i = sst.length - 1; }
        return i;
      }

      var rows = recs.map(function (r, i) {
        /* SPEC-20261218a C3.2：檢驗項目規格由 dimensions[] 串接；查驗人員由 inspectors[] 串接 */
        var dims = Array.isArray(r.dimensions) ? r.dimensions : [];
        var dimText = dims.length
          ? dims.map(function (d) { return (d.item || "") + (d.spec ? "\uff1a" + d.spec : ""); }).join("\uff1b")
          : (h.workSpecOnly || "");
        var insps = (global.V2DATA && global.V2DATA.inspectors) ? global.V2DATA.inspectors(r) : [r.insp, r.sup].filter(Boolean);
        return [
          String(i + 1),
          r.no || "",
          r.zone || r.place || "",
          dimText,
          /* 115.12.04 10:30（點日期 + 時間，中間留空格，避免黏成 115.12.0410:30） */
          rocDotTime(r.inspectTime || r.checkTime || r.date || ""),
          insps.join("\u3001"),
          String(photoCountOf(sh, r)),
          r.note || ""
        ];
      });

      /* 依實際渲染結果校正（字寬以「全形字=2」估算）：
         「預壘樁，280kgf/cm²，直徑=60cm」約 29 欄 → D 欄 32
         「張旭程、EP 陳秉恩」約 17 欄 → F 欄 19
         總寬 108，配合已改寫的列印範圍 $A$1:$H$n 與 fitToWidth=1，8 欄可單頁印出。 */
      var COLS = [4, 12, 10, 32, 16, 19, 6, 9];
      /* 樣式索引安全機制：先讀範本的 styles.xml 有幾個 cellXfs，超過範圍就不套樣式 */
      var nXf = 0;
      try {
        var stXml = b64ToText(parts["xl/styles.xml"]);
        var mx = /<cellXfs count="(\d+)"/.exec(stXml);
        nXf = mx ? parseInt(mx[1], 10) : 0;
      } catch (e) { nXf = 0; }
      function sf(i) { return (nXf > i) ? ' s="' + i + '"' : ""; }

      var xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
        'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
        '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>' +
        '<dimension ref="A1:H' + (rows.length + 2) + '"/>' +
        '<sheetViews><sheetView tabSelected="1" workbookViewId="0">' +
        '<pane ySplit="2" topLeftCell="A3" activePane="bottomLeft" state="frozen"/>' +
        '</sheetView></sheetViews>' +
        '<sheetFormatPr defaultRowHeight="15.75"/><cols>';
      COLS.forEach(function (w, i) {
        xml += '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + w + '" customWidth="1"/>';
      });
      xml += '</cols><sheetData>';

      // 標題列
      xml += '<row r="1" spans="1:8" ht="24"><c r="A1"' + sf(10) + ' t="s"><v>' +
        sidx(h.workItemCodeAndSpec + " \u67e5\u9a57\u55ae\u9644\u4ef6") + '</v></c></row>';
      // 表頭
      xml += '<row r="2" spans="1:8" ht="20">';
      HEAD.forEach(function (t, i) {
        var col = String.fromCharCode(65 + i);
        xml += '<c r="' + col + '2"' + sf(2) + ' t="s"><v>' + sidx(t) + '</v></c>';
      });
      xml += '</row>';
      // 資料
      rows.forEach(function (r, ri) {
        var rn = ri + 3;
        xml += '<row r="' + rn + '" spans="1:8" ht="30" customHeight="1">';
        r.forEach(function (v, ci) {
          var col = String.fromCharCode(65 + ci);
          xml += '<c r="' + col + rn + '"' + sf(6) + ' t="s"><v>' + sidx(v) + '</v></c>';
        });
        xml += '</row>';
      });
      xml += '</sheetData><mergeCells count="1"><mergeCell ref="A1:H1"/></mergeCells>' +
        '<pageMargins left="0.4" right="0.4" top="0.6" bottom="0.6" header="0.3" footer="0.3"/>' +
        '<pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/></worksheet>';

      var sstXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="' + sst.length +
        '" uniqueCount="' + sst.length + '">';
      sst.forEach(function (s) { sstXml += '<si><t xml:space="preserve">' + esc(s) + '</t></si>'; });
      sstXml += '</sst>';

      var files = [];
      Object.keys(parts).forEach(function (name) {
        if (name === "xl/worksheets/sheet1.xml") files.push({ name: name, data: xml });
        else if (name === "xl/sharedStrings.xml") files.push({ name: name, data: sstXml });
        else if (name === "xl/workbook.xml") {
          /* 範本的列印範圍寫死 $A$1:$E$14（5 欄）→ 擴到 8 欄，否則右側 3 欄印不出來 */
          var wb = b64ToText(parts[name]);
          var last = "H" + (rows.length + 2);
          wb = wb.replace(/(<definedName name="_xlnm\.Print_Area"[^>]*>)([^<]*)(<\/definedName>)/g,
            function (m2, a2, body, c2) {
              return a2 + body.replace(/\$[A-Z]+\$\d+:\$[A-Z]+\$\d+$/, "$A$1:$" + last) + c2;
            });
          files.push({ name: name, data: wb });
        }
        else files.push({ name: name, data: b64ToU8(parts[name]) });
      });
      return { name: "02_\u67e5\u9a57\u55ae\u9644\u4ef6_\u660e\u7d30\u8868.xlsx", data: global.MiniZip.zip(files) };
    });
  }

  /* ============================================================
     文件三：施工查驗照片記錄表（docx，每頁固定 3 格、每頁重複表頭）
     ============================================================ */
  function buildPhotoTable(sh, opt) {
    opt = opt || {};
    return ensureTpl().then(function (TPL) {
      var parts = TPL.photo;
      var grp = b64ToText(TPL.photoGrp);
      var h = headerOf(sh);
      var recs = selectedRecords(sh);
      var nos = recs.map(function (r) { return r.no; });
      var locText = shortNos(nos);

      // 攤平所有照片，保留所屬編號/日期/說明
      var flat = [];
      (sh.photos || []).forEach(function (g) {
        var place = String(g.place || "");
        if (nos.length && nos.indexOf(place) < 0) return;
        (g.imgs || []).forEach(function (im) {
          flat.push({
            place: place,
            date: g.date || "",
            note: im.caption || g.note || "\u76e3\u9020\u53ca\u81ea\u4e3b\u67e5\u9a57",
            dataUrl: im.dataUrl || ""
          });
        });
      });

      /* SPEC-20261218a 規格四-4：打包前二次壓縮（長邊 1600px／JPEG 0.8；
         預估 > 50MB 時降到 1200px），避免 .docx 超過 LINE 可傳大小 */
      var estBytes = flat.reduce(function (a, f) { return a + Math.round(String(f.dataUrl || "").length * 0.75); }, 0);
      var maxEdge = estBytes > 50 * 1024 * 1024 ? 1200 : 1600;
      var compress = (global.V2ROBUST && global.V2ROBUST.compressDataUrl)
        ? function (u) { return global.V2ROBUST.compressDataUrl(u, maxEdge, 0.8); }
        : function (u) { return Promise.resolve({ dataUrl: u }); };

      return Promise.all(flat.map(function (f) {
        return compress(f.dataUrl).then(function (r) {
          f.dataUrl = (r && r.dataUrl) || f.dataUrl;
          return f;
        }).catch(function () { return f; });
      })).then(function () {
        return assemblePhotoDoc(parts, grp, h, locText, flat);
      });
    });
  }

  function assemblePhotoDoc(parts, grp, h, locText, flat) {
      // 每頁 3 格
      var pages = [];
      for (var i = 0; i < flat.length; i += 3) pages.push(flat.slice(i, i + 3));
      if (!pages.length) pages.push([]);

      var body = "", rels = [], media = [], ridBase = 200;
      /* 實測真因：範本照片 3605858×2700000 EMU（10.0×7.5cm），
         3 列 + 表頭 = 約 27.5cm，超過 A4 可用高度 27.2cm → 擠出第 2 張空白頁。
         縮到 8.4×6.3cm（維持 4:3），3 列 + 表頭約 24.8cm，安全落在一頁內。 */
      var PW = 3024000, PH = 2268000;
      grp = grp.replace(/(<wp:extent) cx="\d+" cy="\d+"/g, '$1 cx="' + PW + '" cy="' + PH + '"');
      grp = grp.replace(/(<a:ext) cx="\d+" cy="\d+"/g, '$1 cx="' + PW + '" cy="' + PH + '"');

      /* 列高壓到 3700 twips（6.5cm），配合縮圖後的 6.3cm 圖高 */
      grp = grp.replace(/<w:trHeight w:val="\d+"/g, '<w:trHeight w:val="3700"');

      pages.forEach(function (pg, pi) {
        var g = grp
          .replace(/@@PROJECT@@/g, esc(h.projectName))
          .replace(/@@PLACE@@/g, esc(locText))
          .replace(/@@PNO@@/g, "")
          .replace(/@@PITEM@@/g, esc((h.workSpecOnly || "") + "\u67e5\u9a57"))
          .replace(/@@PDATE@@/g, esc(pg[0] ? fmtRocDot(pg[0].date) : ""))
          .replace(/@@PNOTE@@/g, esc(pg[0] ? pg[0].note : ""));

        var oldIds = ["rId6", "rId7", "rId8"];
        oldIds.forEach(function (oid, k) {
          var im = pg[k];
          if (im && im.dataUrl) {
            var rid = "rId" + (ridBase + pi * 3 + k);
            var ext = /^data:image\/png/i.test(im.dataUrl) ? "png" : "jpeg";
            var fname = "image" + (pi * 3 + k + 1) + "." + ext;
            rels.push('<Relationship Id="' + rid + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/' + fname + '"/>');
            media.push({ name: "word/media/" + fname, data: dataUrlToBytes(im.dataUrl) });
            g = g.split('r:embed="' + oid + '"').join('r:embed="' + rid + '"');
          } else {
            g = removeDrawingFor(g, oid);
          }
        });

        if (pi > 0) body += '<w:p><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:r><w:br w:type="page"/></w:r></w:p>';
        body += g;
      });

      var docTpl = b64ToText(parts["word/document.xml"]);
      var doc = docTpl.replace("@@BODY@@", body);

      var relsTpl = b64ToText(parts["word/_rels/document.xml.rels"]);
      var kept = relsTpl.replace(/<Relationship Id="rId\d+" Type="[^"]*\/image" Target="media\/[^"]*"\/>/g, "");
      var newRels = kept.replace("</Relationships>", rels.join("") + "</Relationships>");

      var files = [];
      Object.keys(parts).forEach(function (name) {
        if (name === "word/document.xml") files.push({ name: name, data: doc });
        else if (name === "word/_rels/document.xml.rels") files.push({ name: name, data: newRels });
        else files.push({ name: name, data: b64ToU8(parts[name]) });
      });
      media.forEach(function (m) { files.push(m); });
      return { name: "04_\u65bd\u5de5\u67e5\u9a57\u7167\u7247\u8a18\u9304\u8868.docx", data: global.MiniZip.zip(files) };
  }

  /* ============================================================
     文件三：03 自主檢查表（實測尺寸紀錄）— 依編號逐項展開
     以最小 OOXML 直接組裝，不依賴外部範本檔
     ============================================================ */
  function xesc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" }[c];
    });
  }
  function wRun(text, opt) {
    opt = opt || {};
    var rpr = "";
    if (opt.b) rpr += "<w:b/>";
    if (opt.sz) rpr += '<w:sz w:val="' + opt.sz + '"/><w:szCs w:val="' + opt.sz + '"/>';
    if (opt.font) rpr += '<w:rFonts w:ascii="' + opt.font + '" w:eastAsia="' + opt.font + '" w:hAnsi="' + opt.font + '"/>';
    return "<w:r>" + (rpr ? "<w:rPr>" + rpr + "</w:rPr>" : "") +
      '<w:t xml:space="preserve">' + xesc(text) + "</w:t></w:r>";
  }
  function wPara(text, opt) {
    opt = opt || {};
    var ppr = "";
    if (opt.align) ppr += '<w:jc w:val="' + opt.align + '"/>';
    if (opt.after != null) ppr += '<w:spacing w:after="' + opt.after + '"/>';
    return "<w:p>" + (ppr ? "<w:pPr>" + ppr + "</w:pPr>" : "") + (text === "" ? "" : wRun(text, opt)) + "</w:p>";
  }
  function wCell(text, opt) {
    opt = opt || {};
    var tcpr = '<w:tcPr><w:tcW w:w="' + (opt.w || 2000) + '" w:type="dxa"/>' +
      (opt.span ? '<w:gridSpan w:val="' + opt.span + '"/>' : "") +
      '<w:vAlign w:val="center"/></w:tcPr>';
    var body = String(text == null ? "" : text).split("\n").map(function (line) {
      return wPara(line, { b: opt.b, sz: opt.sz || 21, align: opt.align || "left", after: 0 });
    }).join("");
    return "<w:tc>" + tcpr + body + "</w:tc>";
  }
  function wRow(cells) {
    return "<w:tr>" + cells.join("") + "</w:tr>";
  }
  function wTable(rows, widths) {
    var grid = (widths || []).map(function (w) { return '<w:gridCol w:w="' + w + '"/>'; }).join("");
    var borders = "<w:tblBorders>" +
      ["top", "left", "bottom", "right", "insideH", "insideV"].map(function (s) {
        return "<w:" + s + ' w:val="single" w:sz="6" w:space="0" w:color="000000"/>';
      }).join("") + "</w:tblBorders>";
    return "<w:tbl><w:tblPr><w:tblW w:w=\"0\" w:type=\"auto\"/>" + borders +
      '<w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid>' + grid + "</w:tblGrid>" + rows.join("") + "</w:tbl>";
  }

  function buildSelfCheck(sh) {
    var h = headerOf(sh);
    var recs = selectedRecords(sh);
    var body = "";
    body += wPara("\u81ea\u4e3b\u6aa2\u67e5\u8868\uff08\u5be6\u6e2c\u5c3a\u5bf8\u7d00\u9304\uff09", { b: true, sz: 32, align: "center", after: 120 });
    body += wPara("\u8868\u55ae\u7de8\u865f\uff1a" + (h.formCode || "F-24-19") + (h.officialNo ? "\u3000\u6b63\u5f0f\u7de8\u865f\uff1a" + h.officialNo : ""), { sz: 20, align: "center", after: 160 });

    body += wTable([
      wRow([wCell("\u5de5\u7a0b\u540d\u7a31", { b: true, w: 1800 }), wCell(h.projectName, { w: 5200, span: 3 })]),
      wRow([wCell("\u65bd\u5de5\u9805\u76ee", { b: true, w: 1800 }), wCell(h.workItemCodeAndSpec, { w: 5200, span: 3 })]),
      wRow([wCell("\u67e5\u9a57\u7de8\u865f", { b: true, w: 1800 }), wCell(shortNos(recs.map(function (r) { return r.no; })), { w: 5200, span: 3 })]),
      wRow([
        wCell("\u9810\u5b9a\u67e5\u9a57\u6642\u9593", { b: true, w: 1800 }), wCell(fmtRocFull(h.scheduledCheckTime), { w: 2600 }),
        wCell("\u7533\u8acb\u65e5\u671f", { b: true, w: 1800 }), wCell(fmtRocDate(h.applyDate || new Date().toISOString().slice(0, 10)), { w: 2600 })
      ]),
      wRow([
        wCell("\u5ee0\u5546", { b: true, w: 1800 }), wCell(h.contractor, { w: 2600 }),
        wCell("\u5de5\u5730\u4e3b\u4efb", { b: true, w: 1800 }), wCell(h.siteManager, { w: 2600 })
      ])
    ], [1800, 2600, 1800, 2600]);

    recs.forEach(function (r, ri) {
      var dims = Array.isArray(r.dimensions) ? r.dimensions : [];
      var insps = (global.V2DATA && global.V2DATA.inspectors) ? global.V2DATA.inspectors(r) : [r.insp, r.sup].filter(Boolean);
      body += wPara("", { after: 0 });
      body += wPara("\u3010" + (ri + 1) + "\u3011\u67e5\u9a57\u7de8\u865f\uff1a" + (r.no || "") + "\u3000\u65bd\u5de5\u4f4d\u7f6e\uff1a" + (r.zone || r.place || "\u2014"), { b: true, sz: 22, after: 60 });
      var rows = [wRow([
        wCell("\u9805\u6b21", { b: true, w: 700, align: "center" }),
        wCell("\u6aa2\u9a57\u9805\u76ee", { b: true, w: 2400, align: "center" }),
        wCell("\u8a2d\u8a08\u6a19\u6e96", { b: true, w: 2400, align: "center" }),
        wCell("\u5be6\u6e2c\u5c3a\u5bf8", { b: true, w: 2000, align: "center" }),
        wCell("\u5224\u5b9a", { b: true, w: 1200, align: "center" })
      ])];
      if (!dims.length) {
        rows.push(wRow([wCell("\u2014", { w: 700, align: "center" }), wCell("\uff08\u672c\u7de8\u865f\u5c1a\u7121\u6aa2\u9a57\u9805\u76ee\uff09", { w: 8000, span: 4 })]));
      } else {
        dims.forEach(function (d, i) {
          var verdict = d.pass === true ? "\u5408\u683c" : d.pass === false ? "\u4e0d\u5408\u683c" : "\u672a\u5224\u5b9a";
          rows.push(wRow([
            wCell(String(i + 1), { w: 700, align: "center" }),
            wCell(d.item || "", { w: 2400 }),
            wCell(d.spec || "", { w: 2400 }),
            wCell(d.actual || "", { w: 2000, align: "center" }),
            wCell(verdict, { w: 1200, align: "center" })
          ]));
        });
      }
      body += wTable(rows, [700, 2400, 2400, 2000, 1200]);
      body += wPara("\u6aa2\u67e5\u4eba\u54e1\u7c3d\u540d\uff1a" + (insps.length ? insps.join("\u3000\u3000") : "\uff3f\uff3f\uff3f\uff3f\uff3f\uff3f"), { sz: 21, after: 40 });
      body += wPara("\u6aa2\u67e5\u6642\u9593\uff1a" + (r.inspectTime || r.checkTime || r.date || "\uff3f\uff3f\uff3f\uff3f\uff3f\uff3f"), { sz: 21, after: 40 });
      body += wPara("\u7e3d\u5224\u5b9a\uff1a" + ((global.V2DATA && global.V2DATA.overall(r)) || "\u2014"), { sz: 21, after: 120 });
    });

    var docXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
      "<w:body>" + body +
      '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/>' +
      '<w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="851" w:footer="992" w:gutter="0"/>' +
      "</w:sectPr></w:body></w:document>";

    var ct = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
      '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
      '<Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>' +
      '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
      '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>' +
      "</Types>";
    var rels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>' +
      '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>' +
      "</Relationships>";
    var docRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/>' +
      "</Relationships>";
    /* 最小但完整的 styles.xml：Normal 樣式 + 標楷體東亞字型 */
    var styles = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
      "<w:docDefaults><w:rPrDefault><w:rPr>" +
      '<w:rFonts w:ascii="Times New Roman" w:eastAsia="\u6a19\u6977\u9ad4" w:hAnsi="Times New Roman" w:cs="Times New Roman"/>' +
      '<w:sz w:val="21"/><w:szCs w:val="21"/></w:rPr></w:rPrDefault>' +
      '<w:pPrDefault><w:pPr><w:spacing w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>' +
      '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>' +
      '<w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/>' +
      '<w:tblPr><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="108" w:type="dxa"/>' +
      '<w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>' +
      "</w:styles>";
    var settings = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
      '<w:zoom w:percent="100"/><w:defaultTabStop w:val="720"/>' +
      '<w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat>' +
      "</w:settings>";
    var core = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" ' +
      'xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" ' +
      'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
      "<dc:title>03_\u81ea\u4e3b\u6aa2\u67e5\u8868_\u5be6\u6e2c\u5c3a\u5bf8\u7d00\u9304</dc:title><dc:creator>\u67e5\u9a57\u52a9\u624b V2</dc:creator>" +
      '<cp:lastModifiedBy>\u67e5\u9a57\u52a9\u624b V2</cp:lastModifiedBy>' +
      "</cp:coreProperties>";
    var app = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" ' +
      'xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">' +
      "<Application>\u67e5\u9a57\u52a9\u624b V2</Application></Properties>";

    var files = [
      { name: "[Content_Types].xml", data: ct },
      { name: "_rels/.rels", data: rels },
      { name: "word/document.xml", data: docXml },
      { name: "word/_rels/document.xml.rels", data: docRels },
      { name: "word/styles.xml", data: styles },
      { name: "word/settings.xml", data: settings },
      { name: "docProps/core.xml", data: core },
      { name: "docProps/app.xml", data: app }
    ];
    return Promise.resolve({
      name: "03_\u81ea\u4e3b\u6aa2\u67e5\u8868_\u5be6\u6e2c\u5c3a\u5bf8\u7d00\u9304.docx",
      data: global.MiniZip.zip(files)
    });
  }

  /* ============================================================
     文件 01b：請驗單 PNG（規格三：ZIP 內含 .png）
     ============================================================ */
  function buildPng20(sh) {
    return new Promise(function (resolve) {
      if (!global.html2canvas || !global.V2MODPNG) return resolve(null);
      try {
        var host = document.getElementById("v2PngHost");
        if (!host) {
          host = document.createElement("div");
          host.id = "v2PngHost";
          host.className = "v2-png-host";
          document.body.appendChild(host);
        }
        host.innerHTML = global.V2MODPNG.buildPreview(sh);
        var page = document.getElementById("v2PngPage");
        if (!page) return resolve(null);
        global.html2canvas(page, { scale: 2, backgroundColor: "#ffffff", useCORS: true, width: 794 })
          .then(function (canvas) {
            return new Promise(function (res2) { canvas.toBlob(function (b) { res2(b); }, "image/png"); });
          })
          .then(function (blob) {
            if (!blob) { resolve(null); return; }
            var fr = new FileReader();
            fr.onload = function () { resolve(dataUrlToBytes(fr.result)); };
            fr.onerror = function () { resolve(null); };
            fr.readAsDataURL(blob);
          })
          .catch(function () { resolve(null); })
          .then(function () { host.innerHTML = ""; });
      } catch (e) { resolve(null); }
    });
  }

  function removeDrawingFor(xml, rid) {
    var re = /<w:drawing>[\s\S]*?<\/w:drawing>/g, m, out = "", last = 0;
    while ((m = re.exec(xml))) {
      if (m[0].indexOf('r:embed="' + rid + '"') >= 0) {
        out += xml.slice(last, m.index);
        last = m.index + m[0].length;
      }
    }
    out += xml.slice(last);
    return out;
  }

  /* ============================================================
     三合一匯出（ZIP）
     ============================================================ */
  function exportAll(sh) {
    var hc = healthCheck(sh);
    if (!hc.ok) {
      toast("\u2715 \u7121\u6cd5\u532f\u51fa\uff1a" + hc.issues.filter(function (i) { return i.level === "fatal"; })[0].msg, "bad");
      return Promise.resolve(null);
    }
    var warns = hc.issues.filter(function (i) { return i.level === "warn"; });
    if (warns.length) {
      var msg = "\u532f\u51fa\u524d\u5065\u6aa2\u767c\u73fe " + warns.length + " \u9805\u7f3a\u6f0f\uff1a\n\n" +
        warns.slice(0, 8).map(function (i) { return "\u2022 " + i.msg; }).join("\n") +
        (warns.length > 8 ? "\n\u2026\u53e6\u6709 " + (warns.length - 8) + " \u9805" : "") +
        "\n\n\u4ecd\u8981\u7e7c\u7e8c\u532f\u51fa\u55ce\uff1f";
      if (!global.confirm(msg)) return Promise.resolve(null);
    }
    toast("\ud83d\udce6 \u7522\u751f\u56db\u4efd\u8868\u55ae\u4e2d\u2026");
    return Promise.all([buildForm19(sh), buildAttXlsx(sh), buildSelfCheck(sh), buildPhotoTable(sh), buildPng20(sh)]).then(function (docs) {
      var png = docs.pop();
      var files = docs.map(function (d) { return { name: d.name, data: d.data }; });
      if (png) files.splice(1, 0, { name: "01_F-24-19_\u5de5\u7a0b\u65bd\u5de5\u4e2d\u8acb\u9a57\u55ae.png", data: png });
      var zip = global.MiniZip.zip(files);
      var blob = new Blob([zip], { type: "application/zip" });
      var a = document.createElement("a");
      var objUrl = URL.createObjectURL(blob);
      a.href = objUrl;
      var d0 = new Date();
      /* SPEC-20261218a：{申請日期}_{工項簡稱}_請驗全套.zip */
      var applyD = (sh.header && sh.header.applyDate) || d0.toISOString().slice(0, 10);
      var shortItem = (sh.header && sh.header.workItemShort) || (sh.project && sh.project.item) || "\u5de5\u9805";
      a.download = applyD.replace(/-/g, "") + "_" + shortItem + "_\u8acb\u9a57\u5168\u5957.zip";
      document.body.appendChild(a);
      a.click();
      /* 用完釋放 object URL，避免手機瀏覽器記憶體累積 */
      setTimeout(function () { URL.revokeObjectURL(objUrl); a.remove(); }, 3000);
      toast("\u2713 \u5df2\u532f\u51fa 4 \u4efd\u8868\u55ae\uff08" + hc.count + " \u500b\u7de8\u865f\uff09");
      return { ok: true, count: hc.count, warns: warns.length };
    }).catch(function (e) {
      toast("\u532f\u51fa\u5931\u6557\uff1a" + (e && e.message || e), "bad");
      return null;
    });
  }

  /* ============================================================
     UI：匯出按鈕
     ============================================================ */
  function injectButton() {
    var d = db();
    if (!d || d.page !== "sheet") return;
    var main = document.getElementById("main");
    if (!main) return;
    if (document.getElementById("modcBar")) return;
    var tbl = main.querySelector("table.rec-tbl");
    if (!tbl) return;
    var host = tbl.closest(".subcard") || tbl.parentNode;
    var bar = document.createElement("div");
    bar.id = "modcBar";
    bar.className = "modc-bar";
    bar.innerHTML = '<button type="button" class="btn primary sm" data-modc="export">\ud83d\udce6 \u4e00\u9375\u532f\u51fa\u5168\u5957 ZIP\uff08\u8acb\u9a57\u55ae\uff0b\u9644\u4ef6\uff0b\u81ea\u6aa2\u8868\uff0b\u7167\u7247\u8868\uff09</button>' +
      '<button type="button" class="btn ghost sm" data-modc="check">\ud83d\udd0d \u532f\u51fa\u524d\u5065\u6aa2</button>' +
      '<button type="button" class="btn ghost sm" data-modc="selfchk">\ud83d\udcc4 03 \u81ea\u6aa2\u8868\u6a23\u5f35</button>' +
      '<span class="modc-hint">\u8868\u982d\u5171\u7528\u5c64 + \u55ae\u5217\u7de8\u865f\u5c64\uff1b\u6c11\u570b\u5e74\u81ea\u52d5\u8f49\u63db</span>';
    if (host && host.parentNode) host.parentNode.insertBefore(bar, host);
    else main.appendChild(bar);
  }

  document.addEventListener("click", function (ev) {
    var el = ev.target && ev.target.closest ? ev.target.closest("[data-modc]") : null;
    if (!el) return;
    var act = el.getAttribute("data-modc");
    var sh = curSheet();
    if (!sh) return;
    if (act === "export") { ev.preventDefault(); exportAll(sh); return; }
    if (act === "selfchk") {
      ev.preventDefault();
      toast("\ud83d\udcc4 \u7522\u751f 03 \u81ea\u6aa2\u8868\u6a23\u5f35\u4e2d\u2026");
      buildSelfCheck(sh).then(function (d) {
        var blob = new Blob([d.data], { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
        var url = URL.createObjectURL(blob);
        var a = document.createElement("a");
        a.href = url; a.download = d.name;
        document.body.appendChild(a); a.click();
        setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 3000);
        toast("\u2713 \u5df2\u4e0b\u8f09 03 \u81ea\u6aa2\u8868\u6a23\u5f35");
      }).catch(function (e) { toast("\u7522\u751f\u5931\u6557\uff1a" + (e && e.message || e), "bad"); });
      return;
    }
    if (act === "check") {
      ev.preventDefault();
      var hc = healthCheck(sh);
      if (!hc.issues.length) { toast("\u2713 \u5065\u6aa2\u901a\u904e\uff08" + hc.count + " \u500b\u7de8\u865f\uff09"); return; }
      var lines = hc.issues.map(function (i) { return (i.level === "fatal" ? "\u2715 " : "\u26a0 ") + i.msg; });
      global.alert("\u532f\u51fa\u524d\u5065\u6aa2\n\n" + lines.join("\n"));
      return;
    }
  }, true);

  var pending = null;
  function schedule() {
    if (pending) return;
    pending = setTimeout(function () { pending = null; try { injectButton(); } catch (e) {} }, 90);
  }
  function boot() {
    var main = document.getElementById("main");
    if (main && global.MutationObserver) new MutationObserver(schedule).observe(main, { childList: true, subtree: true });
    schedule();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();

  global.V2MODC = {
    version: VERSION,
    fmtRocFull: fmtRocFull,
    fmtRocDot: fmtRocDot,
    fmtRocDate: fmtRocDate,
    shortNos: shortNos,
    headerOf: headerOf,
    healthCheck: healthCheck,
    exportAll: exportAll,
    buildForm19: buildForm19,
    buildAttXlsx: buildAttXlsx,
    buildSelfCheck: buildSelfCheck,
    buildPhotoTable: buildPhotoTable
  };
})(typeof window !== "undefined" ? window : this);
