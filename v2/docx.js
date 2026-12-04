/* DOCX 產生器（瀏覽器端，無外部依賴）— 依 F-24-16 請驗單 / 查驗相片表範本 */
(function (root) {
  "use strict";
  var FONT = '<w:rFonts w:ascii="Times New Roman" w:eastAsia="標楷體" w:hAnsi="Times New Roman" w:cs="Times New Roman"/>';
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" }[c];
    });
  }
  function rpr(o) {
    o = o || {};
    return "<w:rPr>" + FONT + (o.b ? "<w:b/>" : "") +
      '<w:color w:val="000000"/>' +
      (o.sz ? '<w:sz w:val="' + o.sz + '"/><w:szCs w:val="' + o.sz + '"/>' : "") +
      "</w:rPr>";
  }
  function run(text, o) {
    o = o || {};
    var t = String(text == null ? "" : text);
    var parts = t.split("\n").map(function (seg, i) {
      return (i ? "<w:br/>" : "") + '<w:t xml:space="preserve">' + esc(seg) + "</w:t>";
    }).join("");
    return "<w:r>" + rpr(o) + parts + "</w:r>";
  }
  /* p(text, {sz, b, jc, ind, after, line, before}) */
  function p(text, o) {
    o = o || {};
    var ppr = "<w:pPr>";
    if (o.keepNext) ppr += "<w:keepNext/>";
    ppr += '<w:spacing w:before="' + (o.before == null ? 0 : o.before) + '" w:after="' +
      (o.after == null ? 0 : o.after) + '" w:line="' + (o.line || 276) + '" w:lineRule="auto"/>';
    if (o.ind) ppr += "<w:ind " + o.ind + "/>";
    if (o.jc) ppr += '<w:jc w:val="' + o.jc + '"/>';
    ppr += rpr(o) + "</w:pPr>";
    return "<w:p>" + ppr + (text == null || text === "" ? "" : run(text, o)) + "</w:p>";
  }
  /* praw(rawXml, o) — 段落內容為原始 XML（例如圖片），不做轉義 */
  function praw(rawXml, o) {
    o = o || {};
    var ppr = "<w:pPr>";
    ppr += '<w:spacing w:before="' + (o.before == null ? 0 : o.before) + '" w:after="' +
      (o.after == null ? 0 : o.after) + '" w:line="' + (o.line || 276) + '" w:lineRule="auto"/>';
    if (o.ind) ppr += "<w:ind " + o.ind + "/>";
    if (o.jc) ppr += '<w:jc w:val="' + o.jc + '"/>';
    ppr += rpr(o) + "</w:pPr>";
    return "<w:p>" + ppr + (rawXml || "") + "</w:p>";
  }
  function cell(content, o) {
    o = o || {};
    var w = o.w || 2000;
    var tcpr = '<w:tcPr><w:tcW w:w="' + w + '" w:type="dxa"/>' +
      (o.span ? '<w:gridSpan w:val="' + o.span + '"/>' : "") +
      '<w:vAlign w:val="center"/></w:tcPr>';
    var body = Array.isArray(content) ? content.join("") : (content == null ? p("", o) : p(content, o));
    return "<w:tc>" + tcpr + body + "</w:tc>";
  }
  function row(cells, o) {
    o = o || {};
    return "<w:tr>" + (o.h ? '<w:trPr><w:trHeight w:val="' + o.h + '"/></w:trPr>' : "") + cells.join("") + "</w:tr>";
  }
  function table(grid, rows, o) {
    o = o || {};
    var tblpr = '<w:tblPr><w:tblW w:w="0" w:type="auto"/>' +
      '<w:tblBorders>' +
      ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(function (s) {
        return '<w:' + s + ' w:val="single" w:sz="4" w:space="0" w:color="000000"/>';
      }).join("") +
      "</w:tblBorders>" +
      '<w:tblLayout w:type="fixed"/>' +
      '<w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="80" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tblCellMar>' +
      "</w:tblPr>";
    var g = "<w:tblGrid>" + grid.map(function (w) { return '<w:gridCol w:w="' + w + '"/>'; }).join("") + "</w:tblGrid>";
    return "<w:tbl>" + tblpr + g + rows.join("") + "</w:tbl>";
  }
  /* 圖片：{data:Uint8Array, w:px, h:px, ext:'jpeg'|'png'} */
  function imageRun(img, rid, id, maxW, maxH) {
    var px2emu = 9525;
    var w = img.w * px2emu, h = img.h * px2emu;
    if (w > maxW) { h = h * maxW / w; w = maxW; }
    if (h > maxH) { w = w * maxH / h; h = maxH; }
    w = Math.round(w); h = Math.round(h);
    return '<w:r><w:rPr>' + FONT + "<w:noProof/></w:rPr><w:drawing>" +
      '<wp:inline distT="0" distB="0" distL="0" distR="0">' +
      '<wp:extent cx="' + w + '" cy="' + h + '"/>' +
      '<wp:effectExtent l="0" t="0" r="0" b="0"/>' +
      '<wp:docPr id="' + id + '" name="Picture ' + id + '"/>' +
      '<wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" noChangeAspect="1"/></wp:cNvGraphicFramePr>' +
      '<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">' +
      '<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
      '<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
      '<pic:nvPicPr><pic:cNvPr id="' + id + '" name="img' + id + '"/><pic:cNvPicPr/></pic:nvPicPr>' +
      '<pic:blipFill><a:blip r:embed="' + rid + '"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>' +
      '<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="' + w + '" cy="' + h + '"/></a:xfrm>' +
      '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>' +
      "</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>";
  }

  var NS = 'xmlns:wpc="http://schemas.microsoft.com/office/word/2010/wordprocessingCanvas" ' +
    'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" ' +
    'xmlns:o="urn:schemas-microsoft-com:office:office" ' +
    'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ' +
    'xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math" ' +
    'xmlns:v="urn:schemas-microsoft-com:vml" ' +
    'xmlns:wp14="http://schemas.microsoft.com/office/word/2010/wordprocessingDrawing" ' +
    'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" ' +
    'xmlns:w10="urn:schemas-microsoft-com:office:word" ' +
    'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ' +
    'xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml" ' +
    'xmlns:w15="http://schemas.microsoft.com/office/word/2012/wordml" ' +
    'xmlns:wpg="http://schemas.microsoft.com/office/word/2010/wordprocessingGroup" ' +
    'xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape" ' +
    'mc:Ignorable="w14 w15 wp14"';

  var SECT = '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/>' +
    '<w:pgMar w:top="720" w:right="720" w:bottom="720" w:left="720" w:header="851" w:footer="992" w:gutter="0"/>' +
    '<w:cols w:space="425"/><w:docGrid w:type="lines" w:linePitch="360"/></w:sectPr>';

  var STYLES = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
    "<w:docDefaults><w:rPrDefault><w:rPr>" + FONT +
    '<w:sz w:val="24"/><w:szCs w:val="24"/><w:lang w:val="en-US" w:eastAsia="zh-TW"/></w:rPr></w:rPrDefault>' +
    '<w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>' +
    '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>' +
    "</w:styles>";

  var SETTINGS = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
    '<w:zoom w:percent="100"/><w:defaultTabStop w:val="720"/>' +
    '<w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat>' +
    "</w:settings>";

  function build(opts) {
    var body = opts.body || "";
    var images = opts.images || []; /* [{name, data, ext}] */
    var rels = images.map(function (im, i) {
      return '<Relationship Id="rIdImg' + (i + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/' + im.name + '"/>';
    }).join("");

    var doc = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      "<w:document " + NS + "><w:body>" + body + SECT + "</w:body></w:document>";

    var docRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
      '<Relationship Id="rIdSettings" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/>' +
      rels + "</Relationships>";

    var ct = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Default Extension="jpeg" ContentType="image/jpeg"/>' +
      '<Default Extension="jpg" ContentType="image/jpeg"/>' +
      '<Default Extension="png" ContentType="image/png"/>' +
      '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
      '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
      '<Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>' +
      '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
      '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>' +
      "</Types>";

    var rootRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>' +
      '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>' +
      "</Relationships>";

    var now = new Date().toISOString().replace(/\.\d+Z$/, "Z");
    var core = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" ' +
      'xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" ' +
      'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
      "<dc:title>" + esc(opts.title || "") + "</dc:title><dc:creator>查驗助手 v2</dc:creator>" +
      '<dcterms:created xsi:type="dcterms:W3CDTF">' + now + "</dcterms:created>" +
      '<dcterms:modified xsi:type="dcterms:W3CDTF">' + now + "</dcterms:modified>" +
      "</cp:coreProperties>";

    var app = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" ' +
      'xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">' +
      "<Application>查驗助手 v2</Application></Properties>";

    var files = [
      { name: "[Content_Types].xml", data: ct },
      { name: "_rels/.rels", data: rootRels },
      { name: "word/document.xml", data: doc },
      { name: "word/_rels/document.xml.rels", data: docRels },
      { name: "word/styles.xml", data: STYLES },
      { name: "word/settings.xml", data: SETTINGS },
      { name: "docProps/core.xml", data: core },
      { name: "docProps/app.xml", data: app }
    ];
    images.forEach(function (im) {
      files.push({ name: "word/media/" + im.name, data: im.data });
    });
    return root.MiniZip.zip(files);
  }

  root.DocxKit = {
    esc: esc, p: p, praw: praw, run: run, cell: cell, row: row, table: table,
    imageRun: imageRun, build: build, FONT: FONT
  };
})(window);
