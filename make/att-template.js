/*!
 * att-template.js — 附件「活頁簿」Excel 範本（base64 內嵌）
 *
 * 為什麼內嵌：GitHub 內容 API 對二進位檔需 base64，而本頁的部署流程
 * 只提交文字檔。把範本以 base64 內嵌成 JS，載入後解回 ArrayBuffer，
 * 效果與 fetch('att-template.xlsx') 完全相同，且不依賴額外檔案。
 *
 * 範本內容 = 以 openpyxl 依 sample-with-attachment.docx 附件表樣式產生：
 *   標楷體 16/14/12pt、細框線、欄寬 9/35/8/10/12、列高 20.1/18.7/45.1/51.35、
 *   A1:E1 合併、A4 直式、水平置中、縮放一頁寬。
 *
 * 瀏覽器：window.AttTemplate.buffer() → Promise<ArrayBuffer>
 */
(function (global, factory) {
  if (typeof module === 'object' && typeof module.exports === 'object') {
    module.exports = factory();
  } else {
    global.AttTemplate = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var B64 = [
    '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',
  ].join('');

  var _buf = null;

  function toArrayBuffer(b64) {
    var bin = (typeof atob === 'function')
      ? atob(b64)
      : Buffer.from(b64, 'base64').toString('binary');
    var len = bin.length;
    var bytes = new Uint8Array(len);
    for (var i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);
    return bytes.buffer;
  }

  function buffer() {
    if (_buf) return Promise.resolve(_buf);
    _buf = toArrayBuffer(B64);
    return Promise.resolve(_buf);
  }

  return { buffer: buffer, base64: B64 };
});
