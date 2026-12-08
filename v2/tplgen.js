/* 表單產生器：以範本檔為底，只替換文字，格式完全沿用範本
 * 依賴：window.TPL（範本部件 base64）、window.MiniZip
 * 產出：查驗單 .docx / 查驗單附件 .xlsx / 查驗相片表 .docx
 */
(function (root) {
  "use strict";
  var ctx = null;
  function setCtx(c) { ctx = c; }

  /* 解壓範本資源（gzip+base64 → window.TPL） */
  var tplReady = null;
  function ensureTpl() {
    if (tplReady) return tplReady;
    tplReady = (async function () {
      if (root.TPL) return root.TPL;
      var b64 = root.TPL_GZ;
      if (!b64) throw new Error("範本資源未載入");
      var bin = atob(b64), n = bin.length, u = new Uint8Array(n);
      for (var i = 0; i < n; i++) u[i] = bin.charCodeAt(i);
      var ds = new DecompressionStream("gzip");
      var stream = new Blob([u]).stream().pipeThrough(ds);
      var buf = await new Response(stream).arrayBuffer();
      root.TPL = JSON.parse(new TextDecoder("utf-8").decode(buf));
      return root.TPL;
    })();
    return tplReady;
  }

  var PAGEBREAK = '<w:p><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:r><w:br w:type="page"/></w:r></w:p>';

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" }[c];
    });
  }
  function b64ToU8(b64) {
    var bin = atob(b64), n = bin.length, u = new Uint8Array(n);
    for (var i = 0; i < n; i++) u[i] = bin.charCodeAt(i);
    return u;
  }
  function b64ToText(b64) { return new TextDecoder("utf-8").decode(b64ToU8(b64)); }

  /* ---------- 日期 ---------- */
  function parseDate(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || "").trim());
    if (!m) return null;
    return { y: +m[1], m: +m[2], d: +m[3] };
  }
  function rocY(y) { return y - 1911; }

  /* ---------- 日期（民國）---------- */
  function fmtTwDate(iso) {
    var d = parseDate(iso);
    if (!d) return "";
    return rocY(d.y) + "年" + d.m + "月" + d.d + "日";
  }

  /* 前一日（申請日期 = 查驗日期 - 1） */
  function fmtTwDateMinus1(iso) {
    var d = parseDate(iso);
    if (!d) return "";
    var t = new Date(d.y, d.m - 1, d.d);
    t.setDate(t.getDate() - 1);
    return rocY(t.getFullYear()) + "年" + (t.getMonth() + 1) + "月" + t.getDate() + "日";
  }

  /* ---------- 查驗單（F-24-15 請驗單，條列式） ---------- */
  async function buildInsp(sh, rec) {
    await ensureTpl();
    var parts = root.TPL.insp;
    var doc = b64ToText(parts["word/document.xml"]);

    var proj = (sh.project && sh.project.name) || "";
    var item = (sh.project && sh.project.item) || "";
    var contractNo = (sh.project && sh.project.contractNo) || "";
    var contractText = (sh.project && sh.project.contractText) || "";
    var insp = (rec && rec.insp) || "";
    var sup = (rec && rec.sup) || "";
    var visitDate = (rec && rec.date) || "";
    var dtw = fmtTwDate(visitDate);
    var applyDate = (rec && rec.applyDate) || "";
    var applyTw = applyDate ? fmtTwDate(applyDate) : fmtTwDateMinus1(visitDate);

    /* 該日全部查驗編號（依紀錄順序、去重） */
    var dayNos = [];
    (sh.records || []).forEach(function (r) {
      if (!r || !r.date || r.date !== visitDate) return;
      var no = String(r.no || "").trim();
      if (no && dayNos.indexOf(no) < 0) dayNos.push(no);
    });
    if (!dayNos.length) {
      var cur = String((rec && rec.no) || "").trim();
      if (cur) dayNos.push(cur);
    }
    var locText = dayNos.join("、");

    /* 施工項目及單元位置：（契約項次，內容 {換行} 編號1、編號2…） */
    var head = [];
    if (contractNo) head.push(contractNo);
    if (contractText) head.push(contractText);
    var itemsText = head.join("，");
    if (locText) itemsText = itemsText ? itemsText + "\n" + locText : locText;

    /* 對應表：只換文字，格式（pPr/rPr）一律沿用範本 */
    var map = {
      "@@K:PROJECT@@": proj,        /* 一、工程名稱 */
      "@@K:ITEMS@@": itemsText,     /* 二、施工項目與單元位置（項次，內容 / 編號1、編號2） */
      "@@K:DATEVISIT@@": dtw,       /* 三、預定抽(查)驗日期 ＝ 紀錄日期 */
      "@@K:DATEAPPLY@@": applyTw,   /* 申請日期 ＝ 紀錄日期 - 1 */
      "@@K:NO@@": locText,          /* 查驗位置 ＝ 該日全部查驗編號 */
      "@@K:ITEM@@": contractText,   /* 查驗內容 ＝ 表頭契約內容 */
      "@@K:INSP@@": insp,           /* 工地主任(負責人) */
      "@@K:SUP@@": sup              /* 監造單位 */
    };

    /* 範本兩處 @@K:DATETW@@（查驗日期 / 申請日期）依出現順序拆成兩個鍵 */
    var dseq = 0;
    doc = doc.replace(/<w:t xml:space="preserve">@@K:DATETW@@<\/w:t>/g, function () {
      var key = dseq === 0 ? "@@K:DATEVISIT@@" : "@@K:DATEAPPLY@@";
      dseq++;
      return '<w:t xml:space="preserve">' + key + "</w:t>";
    });

    /* 佔位符所在 run：保留其 rPr，多行時以 <w:br/> 展成多個 run */
    doc = doc.replace(
      /<w:r>((?:<w:rPr>(?:(?!<\/w:rPr>)[\s\S])*?<\/w:rPr>)?)<w:t xml:space="preserve">(@@K:[A-Z]+@@)<\/w:t><\/w:r>/g,
      function (all, rpr, key) {
        if (!(key in map)) return all;
        var s = String(map[key] == null ? "" : map[key]).replace(/\r\n?/g, "\n");
        if (!s) return "";
        var lines = s.split("\n"), out = "";
        for (var i = 0; i < lines.length; i++) {
          if (i) out += "<w:r>" + rpr + "<w:br/></w:r>";
          out += "<w:r>" + rpr + '<w:t xml:space="preserve">' + esc(lines[i]) + "</w:t></w:r>";
        }
        return out;
      }
    );

    /* 保險：殘留的 run 內佔位符（結構不同時）與裸佔位符一律清空 */
    doc = doc.replace(/<w:t xml:space="preserve">@@K:[A-Z]+@@<\/w:t>/g, "");
    doc = doc.replace(/@@K:[A-Z]+@@/g, "");

    var files = [];
    Object.keys(parts).forEach(function (name) {
      if (name === "word/document.xml") files.push({ name: name, data: doc });
      else files.push({ name: name, data: b64ToU8(parts[name]) });
    });
    return root.MiniZip.zip(files);
  }

  /* ---------- 相片表 ---------- */
  async function buildPhoto(sh) {
    await ensureTpl();
    var parts = root.TPL.photo;
    var grp = b64ToText(root.TPL.photoGrp);
    var proj = (sh.project && sh.project.name) || "";
    var photos = sh.photos || [];

    var body = "";
    var rels = [];
    var media = [];
    var ridBase = 200;

    if (!photos.length) {
      /* 沒有任何照片組：仍輸出一頁空白範本 */
      photos = [{ place: "", item: "", date: "", note: "", imgs: [] }];
    }

    photos.forEach(function (p, gi) {
      var g = grp
        .replace(/@@PROJECT@@/g, esc(proj))
        .replace(/@@PLACE@@/g, esc(p.place || ""))
        .replace(/@@PNO@@/g, esc(p.no || ""))
        .replace(/@@PITEM@@/g, esc(p.item || ""))
        .replace(/@@PDATE@@/g, esc(fmtDot(p.date)))
        .replace(/@@PNOTE@@/g, esc(p.note || ""));

      /* 三張圖：rId6/7/8 → 每組各自的新 rId */
      var imgs = (p.imgs || []).slice(0, 3);
      var oldIds = ["rId6", "rId7", "rId8"];
      oldIds.forEach(function (oid, k) {
        var im = imgs[k];
        if (im && im.dataUrl) {
          var rid = "rId" + (ridBase + gi * 3 + k);
          var ext = /^data:image\/png/i.test(im.dataUrl) ? "png" : "jpeg";
          var fname = "image" + (gi * 3 + k + 1) + "." + ext;
          rels.push('<Relationship Id="' + rid + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/' + fname + '"/>');
          media.push({ name: "word/media/" + fname, data: dataUrlToBytes(im.dataUrl) });
          g = g.replace(new RegExp('r:embed="' + oid + '"', "g"), 'r:embed="' + rid + '"');
        } else {
          /* 沒有照片：移除該張圖的 drawing，保留空儲存格 */
          g = removeDrawingFor(g, oid);
        }
      });
      if (gi > 0) body += b64ToText(root.TPL.photoPb);
      if (gi > 0) body += PAGEBREAK;
      body += g;
    });

    /* 組 document.xml：範本骨架含 @@BODY@@ 佔位（head + sectPr 已就位） */
    var docTpl = b64ToText(parts["word/document.xml"]);
    var doc = docTpl.replace("@@BODY@@", body);

    /* rels：範本原有（去掉圖片關係）＋ 新圖片關係 */
    var relsTpl = b64ToText(parts["word/_rels/document.xml.rels"]);
    var kept = relsTpl.replace(/<Relationship Id="rId\d+" Type="[^"]*\/image" Target="media\/[^"]*"\/>/g, "");
    var newRels = kept.replace("</Relationships>", rels.join("") + "</Relationships>");

    var files = [];
    Object.keys(parts).forEach(function (name) {
      if (name === "word/document.xml") files.push({ name: name, data: doc });
      else if (name === "word/_rels/document.xml.rels") files.push({ name: name, data: newRels });
      else files.push({ name: name, data: b64ToU8(parts[name]) });
    });
    media.forEach(function (mm) { files.push(mm); });
    return root.MiniZip.zip(files);
  }

  function removeDrawingFor(xml, rid) {
    /* 找到含該 r:embed 的 <w:drawing>...</w:drawing> 並移除 */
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

  function fmtDot(iso) {
    var d = parseDate(iso);
    if (!d) return iso || "";
    return rocY(d.y) + "." + String(d.m).padStart(2, "0") + "." + String(d.d).padStart(2, "0");
  }

  function dataUrlToBytes(u) {
    var i = u.indexOf(","), b64 = u.slice(i + 1);
    return b64ToU8(b64);
  }

  /* ---------- 查驗單附件（XLSX） ---------- */
  async function buildAtt(sh, rec) {
    await ensureTpl();
    var parts = root.TPL.att;
    var proj = (sh.project && sh.project.name) || "";
    var item = (sh.project && sh.project.item) || "";

    /* 資料列：材料管控表（一材料一張表）→ 項目及說明 / 單位 / 查驗數量 */
    /* 契約項次：取工項開頭的編號（如「壹.二.43」），沒有就整段 */
    var contractNo = (sh.project && sh.project.contract ? String(sh.project.contract).trim() : "") || (function () {
      var m = /^\s*([\u4e00-\u9fff]+(?:\.[\u4e00-\u9fff]+)*\.?\d+(?:\.\d+)*)/.exec(item);
      return m ? m[1] : item;
    })();

    var rows = [];
    (sh.mats || []).forEach(function (m) {
      rows.push({
        no: contractNo,
        desc: m.name || "",
        unit: m.unit || "",
        qty: ctx.fmtNum(ctx.matTotal(m))
      });
    });
    if (!rows.length) {
      (sh.dataCols || []).forEach(function (c) {
        var unit = "";
        ctx.parseTmpl(c.tmpl).forEach(function (k) { if (k.t === "slot" && k.unit && !unit) unit = k.unit; });
        rows.push({ no: contractNo, desc: c.std || "", unit: unit, qty: "" });
      });
    }
    if (!rows.length) rows.push({ no: contractNo, desc: "", unit: "", qty: "" });

    /* sharedStrings：0-4 表頭、5 施工單位、6 監造單位、7 '-'、8 契約項次、9 項目說明、10 標題 */
    var sst = [
      "契約項次", "項目及說明", "單位", "查驗數量", "監造覆核",
      "施工單位: ", "監造單位:", "-", item, "", ""
    ];
    var titleRich = '<si><r><rPr><sz val="16"/><color theme="1"/><rFont val="標楷體"/><family val="4"/><charset val="136"/></rPr><t>' + esc(item) + '</t></r><r><rPr><sz val="16"/><color theme="1"/><rFont val="Times New Roman"/><family val="1"/></rPr><t>-</t></r><r><rPr><sz val="16"/><color theme="1"/><rFont val="標楷體"/><family val="4"/><charset val="136"/></rPr><t>' + esc(proj) + '</t></r><phoneticPr fontId="2" type="noConversion"/></si>';

    function sidx(v) {
      var i = sst.indexOf(v);
      if (i < 0) { sst.push(v); i = sst.length - 1; }
      return i;
    }

    var xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
      'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      '<dimension ref="A1:E' + (rows.length + 3) + '"/>' +
      '<sheetViews><sheetView tabSelected="1" workbookViewId="0"/></sheetViews>' +
      '<sheetFormatPr defaultRowHeight="15.75"/>' +
      '<cols>' +
      '<col min="1" max="1" width="10.5" style="1" customWidth="1"/>' +
      '<col min="2" max="2" width="41.75" style="5" customWidth="1"/>' +
      '<col min="3" max="3" width="9" style="1"/>' +
      '<col min="4" max="4" width="12" style="1" customWidth="1"/>' +
      '<col min="5" max="5" width="13.625" style="1" customWidth="1"/>' +
      '</cols><sheetData>';

    /* 標題列 */
    xml += '<row r="1" spans="1:5" ht="21">' +
      '<c r="A1" s="10" t="s"><v>10</v></c>' +
      '<c r="B1" s="11"/><c r="C1" s="11"/><c r="D1" s="11"/><c r="E1" s="11"/></row>';

    /* 表頭列 */
    xml += '<row r="2" spans="1:5" ht="19.5">' +
      '<c r="A2" s="2" t="s"><v>0</v></c>' +
      '<c r="B2" s="3" t="s"><v>1</v></c>' +
      '<c r="C2" s="2" t="s"><v>2</v></c>' +
      '<c r="D2" s="2" t="s"><v>3</v></c>' +
      '<c r="E2" s="3" t="s"><v>4</v></c></row>';

    /* 資料列 */
    rows.forEach(function (r, i) {
      var rn = i + 3;
      xml += '<row r="' + rn + '" spans="1:5" ht="51.75" customHeight="1">' +
        '<c r="A' + rn + '" s="9" t="s"><v>' + sidx(r.no) + '</v></c>' +
        '<c r="B' + rn + '" s="6" t="s"><v>' + sidx(r.desc) + '</v></c>' +
        '<c r="C' + rn + '" s="7" t="s"><v>' + sidx(r.unit) + '</v></c>' +
        '<c r="D' + rn + '" s="4" t="s"><v>' + sidx(r.qty) + '</v></c>' +
        '<c r="E' + rn + '" s="4"/></row>';
    });

    /* 頁尾列（空一行後） */
    var fr = rows.length + 4;
    xml += '<row r="' + fr + '" spans="1:5" ht="16.5">' +
      '<c r="A' + fr + '" s="1" t="s"><v>5</v></c>' +
      '<c r="C' + fr + '" s="1" t="s"><v>6</v></c></row>';

    xml += '</sheetData><mergeCells count="1"><mergeCell ref="A1:E1"/></mergeCells>' +
      '<pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/>' +
      '<pageSetup paperSize="9" orientation="portrait"/></worksheet>';

    /* sharedStrings.xml */
    var sstXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="' + sst.length + '" uniqueCount="' + sst.length + '">';
    sst.forEach(function (s, i) {
      if (i === 10) { sstXml += titleRich; return; }
      sstXml += '<si><t xml:space="preserve">' + esc(s) + '</t></si>';
    });
    sstXml += '</sst>';

    var files = [];
    Object.keys(parts).forEach(function (name) {
      if (name === "xl/worksheets/sheet1.xml") files.push({ name: name, data: xml });
      else if (name === "xl/sharedStrings.xml") files.push({ name: name, data: sstXml });
      else files.push({ name: name, data: b64ToU8(parts[name]) });
    });
    return root.MiniZip.zip(files);
  }

    root.TPLGen = { setCtx: setCtx, ready: ensureTpl, insp: buildInsp, photo: buildPhoto, att: buildAtt };
})(window);
