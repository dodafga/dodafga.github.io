/* 查驗助手 v2 · 極簡 XLSX 產生器
 * 只做我們需要的事：合併儲存格、框線、字型、對齊、換行、欄寬、列高、列印設定。
 * 版面依 F19-06 範本（請驗單 / 自主檢查表 / 查驗照片）。
 */
(function (global) {
  'use strict';

  var NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  var R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  var XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&apos;')
      .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '');
  }
  function colName(n) { // 1 -> A
    var s = '';
    while (n > 0) { var m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = (n - m - 1) / 26; }
    return s;
  }
  function colNum(a) { var n = 0; for (var i = 0; i < a.length; i++) n = n * 26 + (a.charCodeAt(i) - 64); return n; }
  function parseRef(ref) {
    var m = /^([A-Z]+)(\d+)$/.exec(String(ref));
    return m ? { c: colNum(m[1]), r: parseInt(m[2], 10) } : null;
  }

  /* ---------- 樣式集 ---------- */
  function StyleSet() {
    this.fonts = [{ sz: 12, name: '標楷體' }];
    this.fills = [{}, {}];      // 0 none, 1 gray125 (required)
    this.borders = [{}];        // 0 none
    this.xfs = [{ fontId: 0, fillId: 0, borderId: 0, xfId: 0 }];
    this._map = {};
  }
  StyleSet.prototype.font = function (o) {
    var k = 'f' + JSON.stringify(o);
    if (this._map[k] != null) return this._map[k];
    this.fonts.push(o); return (this._map[k] = this.fonts.length - 1);
  };
  StyleSet.prototype.fill = function (rgb) {
    if (!rgb) return 0;
    var k = 'fl' + rgb;
    if (this._map[k] != null) return this._map[k];
    this.fills.push({ patternType: 'solid', fgColor: rgb });
    return (this._map[k] = this.fills.length - 1);
  };
  StyleSet.prototype.border = function (w) {
    var k = 'b' + (w || 'thin');
    if (this._map[k] != null) return this._map[k];
    var side = { style: w || 'thin', color: 'FF000000' };
    this.borders.push({ left: side, right: side, top: side, bottom: side });
    return (this._map[k] = this.borders.length - 1);
  };
  StyleSet.prototype.xf = function (spec) {
    spec = spec || {};
    var fontId = this.font(spec.font || { sz: 12, name: '標楷體' });
    var fillId = this.fill(spec.fill);
    var borderId = spec.border === false ? 0 : this.border(spec.border);
    var align = spec.align || {};
    var k = 'x' + [fontId, fillId, borderId, JSON.stringify(align)].join('|');
    if (this._map[k] != null) return this._map[k];
    this.xfs.push({ fontId: fontId, fillId: fillId, borderId: borderId, xfId: 0, align: align });
    return (this._map[k] = this.xfs.length - 1);
  };
  StyleSet.prototype.toXml = function () {
    var self = this;
    var fonts = this.fonts.map(function (f) {
      var b = f.bold ? '<b/>' : '';
      var i = f.italic ? '<i/>' : '';
      var sz = '<sz val="' + (f.sz || 12) + '"/>';
      var color = f.color ? '<color rgb="' + f.color + '"/>' : '';
      return '<font>' + b + i + sz + color + '<name val="' + esc(f.name || '標楷體') + '"/><charset val="136"/></font>';
    }).join('');
    var fills = '<fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' +
      this.fills.slice(2).map(function (f) {
        return '<fill><patternFill patternType="solid"><fgColor rgb="' + f.fgColor + '"/><bgColor indexed="64"/></patternFill></fill>';
      }).join('');
    var borders = '<border><left/><right/><top/><bottom/><diagonal/></border>' +
      this.borders.slice(1).map(function (b) {
        var s = function (x) { return '<' + x + ' style="' + b.left.style + '"><color rgb="' + b.left.color + '"/></' + x + '>'; };
        return '<border>' + s('left') + s('right') + s('top') + s('bottom') + '<diagonal/></border>';
      }).join('');
    var xfs = this.xfs.map(function (x) {
      var a = x.align || {};
      var attrs = '';
      if (a.h) attrs += ' horizontal="' + a.h + '"';
      if (a.v) attrs += ' vertical="' + a.v + '"';
      if (a.wrap) attrs += ' wrapText="1"';
      if (a.rot) attrs += ' textRotation="' + a.rot + '"';
      var al = attrs ? '<alignment' + attrs + '/>' : '';
      return '<xf numFmtId="0" fontId="' + x.fontId + '" fillId="' + x.fillId + '" borderId="' + x.borderId +
        '" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">' + al + '</xf>';
    }).join('');
    return XML + '<styleSheet xmlns="' + NS + '">' +
      '<fonts count="' + this.fonts.length + '">' + fonts + '</fonts>' +
      '<fills count="' + (this.fills.length) + '">' + fills + '</fills>' +
      '<borders count="' + this.borders.length + '">' + borders + '</borders>' +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      '<cellXfs count="' + this.xfs.length + '">' + xfs + '</cellXfs>' +
      '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
      '</styleSheet>';
  };

  /* ---------- 工作表 ---------- */
  function Sheet(name) {
    this.name = name;
    this.cells = {};      // "A1" -> {v, s, f}
    this.merges = [];
    this.cols = [];       // {min,max,width}
    this.rows = {};       // r -> height
    this.setup = { paper: 9, orient: 'portrait', scale: 100, fitW: 1, fitH: 1 };
    this.margins = { left: 0.67, right: 0.7, top: 0.53, bottom: 0.75, header: 0.3, footer: 0.3 };
  }
  Sheet.prototype.set = function (ref, value, styleId) {
    this.cells[ref] = { v: value, s: styleId };
    return this;
  };
  Sheet.prototype.formula = function (ref, formula, styleId) {
    this.cells[ref] = { f: formula, s: styleId };
    return this;
  };
  Sheet.prototype.merge = function (ref) { this.merges.push(ref); return this; };
  Sheet.prototype.width = function (min, max, w) { this.cols.push({ min: min, max: max, width: w }); return this; };
  Sheet.prototype.height = function (r, h) { this.rows[r] = h; return this; };
  Sheet.prototype.freeze = function (ref) { this.freezeRef = ref; return this; };

  Sheet.prototype.toXml = function () {
    var self = this;
    var count = Object.keys(this.cells).length;
    var dimRef = 'A1';
    var maxC = 1, maxR = 1;
    Object.keys(this.cells).forEach(function (ref) {
      var p = parseRef(ref); if (!p) return;
      if (p.c > maxC) maxC = p.c;
      if (p.r > maxR) maxR = p.r;
    });
    this.merges.forEach(function (m) {
      m.split(':').forEach(function (x) { var p = parseRef(x); if (p) { if (p.c > maxC) maxC = p.c; if (p.r > maxR) maxR = p.r; } });
    });
    dimRef = 'A1:' + colName(maxC) + maxR;

    var colsXml = '';
    if (this.cols.length) {
      colsXml = '<cols>' + this.cols.map(function (c) {
        return '<col min="' + c.min + '" max="' + c.max + '" width="' + c.width + '" customWidth="1"/>';
      }).join('') + '</cols>';
    }

    var byRow = {};
    Object.keys(this.cells).forEach(function (ref) {
      var p = parseRef(ref); if (!p) return;
      (byRow[p.r] = byRow[p.r] || []).push({ ref: ref, c: p.c, cell: self.cells[ref] });
    });

    var rowsXml = Object.keys(byRow).map(Number).sort(function (a, b) { return a - b; }).map(function (r) {
      var cells = byRow[r].sort(function (a, b) { return a.c - b.c; }).map(function (o) {
        var c = o.cell;
        var sAttr = c.s != null ? ' s="' + c.s + '"' : '';
        if (c.f != null) {
          return '<c r="' + o.ref + '"' + sAttr + '><f>' + esc(c.f) + '</f></c>';
        }
        if (c.v == null || c.v === '') return '<c r="' + o.ref + '"' + sAttr + '/>';
        if (typeof c.v === 'number') return '<c r="' + o.ref + '"' + sAttr + '><v>' + c.v + '</v></c>';
        return '<c r="' + o.ref + '"' + sAttr + ' t="inlineStr"><is><t xml:space="preserve">' + esc(c.v) + '</t></is></c>';
      }).join('');
      var h = self.rows[r] ? ' ht="' + self.rows[r] + '" customHeight="1"' : '';
      return '<row r="' + r + '"' + h + '>' + cells + '</row>';
    }).join('');

    var mergesXml = this.merges.length
      ? '<mergeCells count="' + this.merges.length + '">' + this.merges.map(function (m) { return '<mergeCell ref="' + m + '"/>'; }).join('') + '</mergeCells>'
      : '';

    var freezeXml = this.freezeRef
      ? '<sheetViews><sheetView workbookViewId="0"><pane ySplit="' + (parseRef(this.freezeRef) ? parseRef(this.freezeRef).r - 1 : 0) +
        '" topLeftCell="' + this.freezeRef + '" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>'
      : '<sheetViews><sheetView workbookViewId="0" showGridLines="0"/></sheetViews>';

    var setup = '<pageSetup paperSize="' + this.setup.paper + '" orientation="' + this.setup.orient +
      '" scale="' + this.setup.scale + '" fitToWidth="' + this.setup.fitW + '" fitToHeight="' + this.setup.fitH +
      '" horizontalDpi="0" verticalDpi="0"/>' +
      '<pageMargins left="' + this.margins.left + '" right="' + this.margins.right + '" top="' + this.margins.top +
      '" bottom="' + this.margins.bottom + '" header="' + this.margins.header + '" footer="' + this.margins.footer + '"/>' +
      '<printOptions horizontalCentered="1"/>';

    return XML + '<worksheet xmlns="' + NS + '" xmlns:r="' + R + '">' +
      '<dimension ref="' + dimRef + '"/>' + freezeXml +
      '<sheetFormatPr defaultRowHeight="16"/>' + colsXml + '<sheetData>' + rowsXml + '</sheetData>' +
      mergesXml + setup + '</worksheet>';
  };

  /* ---------- 封裝 ---------- */
  function crc32(buf) {
    var table = crc32.table || (crc32.table = (function () {
      var t = new Array(256);
      for (var n = 0; n < 256; n++) {
        var c = n;
        for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
        t[n] = c >>> 0;
      }
      return t;
    })());
    var crc = 0xFFFFFFFF;
    for (var i = 0; i < buf.length; i++) crc = table[(crc ^ buf[i]) & 0xFF] ^ (crc >>> 8);
    return (crc ^ 0xFFFFFFFF) >>> 0;
  }
  function utf8(s) { return new TextEncoder().encode(s); }

  function zip(files) { // files: [{name, data:Uint8Array}]
    var chunks = [], central = [], offset = 0;
    function u16(n) { return [n & 255, (n >>> 8) & 255]; }
    function u32(n) { return [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255]; }
    files.forEach(function (f) {
      var nameB = utf8(f.name);
      var data = f.data;
      var crc = crc32(data);
      var local = new Uint8Array([0x50, 0x4b, 0x03, 0x04].concat(
        u16(20), u16(0x0800), u16(0), u16(0), u16(0),
        u32(crc), u32(data.length), u32(data.length),
        u16(nameB.length), u16(0)
      ));
      chunks.push(local, nameB, data);
      var cen = new Uint8Array([0x50, 0x4b, 0x01, 0x02].concat(
        u16(20), u16(20), u16(0x0800), u16(0), u16(0), u16(0),
        u32(crc), u32(data.length), u32(data.length),
        u16(nameB.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(offset)
      ));
      central.push(cen, nameB);
      offset += local.length + nameB.length + data.length;
    });
    var cenStart = offset;
    var cenLen = central.reduce(function (a, b) { return a + b.length; }, 0);
    var end = new Uint8Array([0x50, 0x4b, 0x05, 0x06].concat(
      u16(0), u16(0), u16(files.length), u16(files.length),
      u32(cenLen), u32(cenStart), u16(0)
    ));
    var all = chunks.concat(central, [end]);
    var total = all.reduce(function (a, b) { return a + b.length; }, 0);
    var out = new Uint8Array(total), pos = 0;
    all.forEach(function (b) { out.set(b, pos); pos += b.length; });
    return out;
  }

  function build(sheets, opts) {
    opts = opts || {};
    var sheetXml = sheets.map(function (s) { return s.toXml(); });
    var files = [];

    files.push({ name: '[Content_Types].xml', data: utf8(XML + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      sheets.map(function (s, i) {
        return '<Override PartName="/xl/worksheets/sheet' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>';
      }).join('') +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
      '</Types>') });

    files.push({ name: '_rels/.rels', data: utf8(XML + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
      '</Relationships>') });

    files.push({ name: 'xl/workbook.xml', data: utf8(XML + '<workbook xmlns="' + NS + '" xmlns:r="' + R + '">' +
      '<sheets>' + sheets.map(function (s, i) {
        return '<sheet name="' + esc(s.name) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>';
      }).join('') + '</sheets>' +
      '<definedNames><definedName name="_xlnm.Print_Area" localSheetId="0">' + esc((opts.printArea || '')) + '</definedName></definedNames>' +
      '</workbook>') });

    files.push({ name: 'xl/_rels/workbook.xml.rels', data: utf8(XML + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      sheets.map(function (s, i) {
        return '<Relationship Id="rId' + (i + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>';
      }).join('') +
      '<Relationship Id="rId' + (sheets.length + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
      '</Relationships>') });

    sheetXml.forEach(function (x, i) {
      files.push({ name: 'xl/worksheets/sheet' + (i + 1) + '.xml', data: utf8(x) });
    });
    files.push({ name: 'xl/styles.xml', data: utf8(opts.styles.toXml()) });

    return zip(files);
  }

  global.V2Xlsx = { Sheet: Sheet, StyleSet: StyleSet, build: build, colName: colName, esc: esc };
})(window);
