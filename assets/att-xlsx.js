/*!
 * att-xlsx.js — 附件「活頁簿」Excel 產生器
 *
 * 設計原則：不重建格式。直接讀入 att-template.xlsx 範本，
 * 只重寫 xl/worksheets/sheet1.xml，styles.xml / theme / workbook 全部原封不動，
 * 因此字型（標楷體）、字級（16/14/12pt）、框線、欄寬、列高、合併儲存格、
 * 版面設定（A4 直式、水平置中、縮放一頁寬）全部與範本同源。
 *
 * 範本結構（對齊 sample-with-attachment.docx 的附件表）：
 *   列1  標題（A1:E1 合併，16pt 置中，列高 20.1）
 *   列2  表頭 契約項次／項目及說明／單位／查驗數量／監造覆核（14pt 置中，列高 18.7）
 *   列3  第一筆資料（12pt，列高 45.1）
 *   列4+ 資料列（12pt，列高 51.35；契約項次空白時填「-」）
 *   列N  間隔列（無內容，列高 16.5）
 *   列N+1 頁尾 施工單位（靠左）／監造單位（靠右），無框線，列高 16.5
 *
 * 樣式索引（來自 att-template.xlsx 的 cellXfs）：
 *   s=1 標題（16pt 標楷體、框線、置中）
 *   s=2 合併區空白（框線）
 *   s=3 表頭（14pt 標楷體、框線、置中、換行）
 *   s=4 資料置中（12pt 標楷體、框線、置中、換行）
 *   s=5 資料靠左（12pt 標楷體、框線、靠左、換行）
 *   s=6 頁尾靠左（12pt、無框線）
 *   s=7 頁尾靠右（12pt、無框線）
 *
 * 瀏覽器：window.AttXlsx
 * Node  ：require('./att-xlsx.js')
 */
(function (global, factory) {
  if (typeof module === 'object' && typeof module.exports === 'object') {
    module.exports = factory();
  } else {
    global.AttXlsx = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var HEADERS = ['契約項次', '項目及說明', '單位', '查驗數量', '監造覆核'];

  /* 欄寬與樣式索引，與 att-template.xlsx 一致 */
  var COLS = [
    { key: 'no',    width: 9,  style: 4 },
    { key: 'desc',  width: 35, style: 5 },
    { key: 'unit',  width: 8,  style: 4 },
    { key: 'qty',   width: 10, style: 4 },
    { key: 'check', width: 12, style: 4 }
  ];

  /* 列高（pt），由範本 twips / 20 換算 */
  var H = { title: 20.1, head: 18.7, first: 45.1, data: 51.35, gap: 16.5, foot: 16.5 };

  /* 範本固定 3 列空白資料列 */
  var MIN_FILL = 3;

  var DEFAULT_TITLE = '預壘樁工程-布袋港';
  var DEFAULT_CONTRACTOR = '義力營造股份有限公司';

  var LETTERS = ['A', 'B', 'C', 'D', 'E'];

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  /** 產生一個 inlineStr 儲存格 */
  function cell(ref, style, text) {
    var t = String(text == null ? '' : text);
    if (!t) {
      return '<c r="' + ref + '" s="' + style + '" t="inlineStr"></c>';
    }
    return '<c r="' + ref + '" s="' + style + '" t="inlineStr">' +
           '<is><t xml:space="preserve">' + esc(t) + '</t></is></c>';
  }

  function rowXml(r, ht, cells) {
    return '<row r="' + r + '" ht="' + ht + '" customHeight="1">' + cells + '</row>';
  }

  /** 正規化資料列 */
  function normBody(data) {
    data = data || {};
    var body = [];

    /* 第一列：契約項次與項目及說明取自查驗單，其餘三欄留空（與範本一致） */
    body.push({
      no: String(data.itemNo == null ? '' : data.itemNo),
      desc: String(data.itemName == null ? '' : data.itemName),
      unit: '',
      qty: '',
      check: ''
    });

    (data.rows || []).forEach(function (r) {
      r = r || {};
      body.push({
        no: String(r.no == null ? '' : r.no),
        desc: String(r.desc == null ? '' : r.desc),
        unit: String(r.unit == null ? '' : r.unit),
        qty: String(r.qty == null ? '' : r.qty),
        check: String(r.check == null ? '' : r.check)
      });
    });

    /* 補足範本的 3 列空白資料列 */
    while (body.length < 1 + MIN_FILL) {
      body.push({ no: '-', desc: '', unit: '', qty: '', check: '' });
    }

    /* 第一列之後，契約項次空白者填「-」（與範本一致） */
    body.forEach(function (r, i) {
      if (i > 0 && !r.no) r.no = '-';
    });

    return body;
  }

  /** 產生 sheet1.xml */
  function buildSheetXml(data) {
    data = data || {};

    var title = String(data.title || DEFAULT_TITLE);
    var contractor = String(data.contractor || DEFAULT_CONTRACTOR);
    var supervisor = String(data.supervisor || '');
    var body = normBody(data);

    var gapRow = 3 + body.length;
    var footRow = gapRow + 1;
    var lastRow = footRow;

    var out = [];
    out.push('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>');
    out.push('<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">');
    out.push('<sheetPr><outlinePr summaryBelow="1" summaryRight="1"/><pageSetUpPr fitToPage="1"/></sheetPr>');
    out.push('<dimension ref="A1:E' + lastRow + '"/>');
    out.push('<sheetViews><sheetView workbookViewId="0">' +
             '<selection activeCell="A1" sqref="A1"/></sheetView></sheetViews>');
    out.push('<sheetFormatPr baseColWidth="8" defaultRowHeight="15"/>');

    out.push('<cols>');
    COLS.forEach(function (c, i) {
      out.push('<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + c.width + '" customWidth="1"/>');
    });
    out.push('</cols>');

    out.push('<sheetData>');

    /* 列1：標題（A1:E1 合併） */
    var r1 = cell('A1', 1, title);
    ['B', 'C', 'D', 'E'].forEach(function (col) { r1 += cell(col + '1', 2, ''); });
    out.push(rowXml(1, H.title, r1));

    /* 列2：表頭 */
    var r2 = '';
    HEADERS.forEach(function (h, i) { r2 += cell(LETTERS[i] + '2', 3, h); });
    out.push(rowXml(2, H.head, r2));

    /* 列3+：資料列 */
    body.forEach(function (r, i) {
      var rn = 3 + i;
      var ht = (i === 0) ? H.first : H.data;
      var cells = '';
      COLS.forEach(function (c, ci) {
        cells += cell(LETTERS[ci] + rn, c.style, r[c.key]);
      });
      out.push(rowXml(rn, ht, cells));
    });

    /* 間隔列（無內容） */
    out.push('<row r="' + gapRow + '" ht="' + H.gap + '" customHeight="1"></row>');

    /* 頁尾：施工單位靠左、監造單位靠右，無框線 */
    var rf = cell('A' + footRow, 6, '施工單位: ' + contractor) +
             cell('E' + footRow, 7, '監造單位:' + supervisor);
    out.push(rowXml(footRow, H.foot, rf));

    out.push('</sheetData>');
    out.push('<mergeCells count="1"><mergeCell ref="A1:E1"/></mergeCells>');
    out.push('<printOptions horizontalCentered="1"/>');
    out.push('<pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.5" footer="0.5"/>');
    out.push('<pageSetup orientation="portrait" paperSize="9" fitToHeight="0" fitToWidth="1"/>');
    out.push('</worksheet>');

    return out.join('');
  }

  /**
   * 產生 .xlsx
   * @param {object} opts { JSZip, templateBuffer, data, outputType }
   *   data = { title, contractor, supervisor, itemNo, itemName, rows:[{no,desc,unit,qty,check}] }
   */
  function build(opts) {
    var JSZip = opts.JSZip;
    if (!JSZip) return Promise.reject(new Error('缺少 JSZip'));

    var data = opts.data || {};

    return JSZip.loadAsync(opts.templateBuffer).then(function (zip) {
      var f = zip.file('xl/worksheets/sheet1.xml');
      if (!f) throw new Error('範本缺少 xl/worksheets/sheet1.xml');

      zip.file('xl/worksheets/sheet1.xml', buildSheetXml(data));

      return zip.generateAsync({
        type: opts.outputType || 'blob',
        mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        compression: 'DEFLATE',
        compressionOptions: { level: 6 }
      });
    });
  }

  return {
    build: build,
    buildSheetXml: buildSheetXml,
    normBody: normBody,
    HEADERS: HEADERS,
    COLS: COLS,
    DEFAULT_TITLE: DEFAULT_TITLE,
    DEFAULT_CONTRACTOR: DEFAULT_CONTRACTOR,
    MIN_FILL: MIN_FILL
  };
});
