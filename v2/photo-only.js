/* 查驗助手 v2 · 相片表專用下載
 *
 * 目的：v2「相片表」頁籤按「下載」時，只產出「相片表」那一份 Excel，
 *       不含查驗單、不含附件。
 *
 * 做法（重點：不重寫原版任何產出邏輯）：
 *   1. 攔截原版 #btnForm 的點擊（capture 階段 stopImmediatePropagation）。
 *   2. 暫時接管 iframe 內的 URL.createObjectURL 與 <a>.click，
 *      讓原版 downloadAll() 照常跑完、照常產生「三合一」blob，
 *      但把 blob 攔下來、不真的下載。
 *   3. 用 JSZip 把 blob 拆開，只留原版 buildPhotoSheet() 產生的
 *      xl/worksheets/sheet3.xml（相片表），重新組一個單一工作表的活頁簿。
 *
 * 因此相片表的 XML 與原版 /make/ 產出的「相片表」分頁完全相同，
 * 只是不再夾帶查驗單與附件。
 */
(function (global) {
  'use strict';

  var NS_R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

  function install(win) {
    if (!win || win.__v2PhotoOnly) return;
    var doc;
    try { doc = win.document; } catch (e) { return; }
    if (!doc) return;
    var btn = doc.getElementById('btnForm');
    if (!btn) return;
    win.__v2PhotoOnly = 1;

    btn.addEventListener('click', function (ev) {
      if (win.__v2poBypass) return;       /* 讓原版自己的 click 通過 */
      ev.preventDefault();
      ev.stopImmediatePropagation();
      run(win, doc, btn);
    }, true);

    /* 按鈕文字改成「只下載相片表」，避免誤導 */
    try { btn.textContent = '⬇ 下載相片表 Excel'; } catch (e) { }
  }

  function run(win, doc, btn) {
    var JSZip = win.JSZip;
    if (!JSZip) { alert('缺少 JSZip，無法產生檔案'); return; }

    var captured = null;
    var origCreate = win.URL.createObjectURL;
    var origClick = win.HTMLAnchorElement.prototype.click;

    win.URL.createObjectURL = function (b) {
      captured = b;
      return origCreate.call(win.URL, b);
    };
    win.HTMLAnchorElement.prototype.click = function () { /* 吞掉，不真的下載 */ };

    var oldTxt = btn.textContent;
    btn.textContent = '產生中…';

    /* 觸發原版 downloadAll()。
       注意：按鈕不可先 disabled，否則 dispatchEvent 不會觸發 click。 */
    win.__v2poBypass = true;
    try {
      btn.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true }));
    } finally {
      win.__v2poBypass = false;
    }
    btn.disabled = true;

    var t0 = Date.now();
    (function wait() {
      if (captured) { finish(); return; }
      if (Date.now() - t0 > 40000) {
        restore();
        btn.disabled = false;
        btn.textContent = oldTxt;
        alert('產生逾時，請重試');
        return;
      }
      setTimeout(wait, 120);
    })();

    function restore() {
      win.URL.createObjectURL = origCreate;
      win.HTMLAnchorElement.prototype.click = origClick;
    }

    function finish() {
      restore();
      btn.disabled = false;
      btn.textContent = oldTxt;

      JSZip.loadAsync(captured)
        .then(function (zip) { return stripToPhotoOnly(zip); })
        .then(function (blob) {
          save(win, blob, 'F-24-相片表.xlsx');
          setTimeout(function () {
            var t = doc.getElementById('toast');
            if (t) {
              t.textContent = '已下載：F-24-相片表.xlsx（僅相片表）';
              t.className = 'toast show';
              clearTimeout(t._tm);
              t._tm = setTimeout(function () { t.className = 'toast'; }, 3000);
            }
          }, 400);
        })
        .catch(function (err) {
          console.error(err);
          alert('產生失敗：' + (err && err.message ? err.message : err));
        });
    }
  }

  /* 把「查驗單＋相片表＋附件」三合一活頁簿，縮成只有「相片表」的活頁簿。
     相片表 XML 原封不動搬過來，因此內容與原版完全一致。 */
  function stripToPhotoOnly(zip) {
    var sheet3 = zip.file('xl/worksheets/sheet3.xml');
    if (!sheet3) return Promise.reject(new Error('找不到相片表工作表'));

    return sheet3.async('string').then(function (xml) {
      zip.file('xl/worksheets/sheet1.xml', xml);
      zip.remove('xl/worksheets/sheet2.xml');
      zip.remove('xl/worksheets/sheet3.xml');

      var r3 = zip.file('xl/worksheets/_rels/sheet3.xml.rels');
      if (!r3) return null;
      return r3.async('string').then(function (rx) {
        zip.file('xl/worksheets/_rels/sheet1.xml.rels', rx);
        zip.remove('xl/worksheets/_rels/sheet3.xml.rels');
      });
    }).then(function () {
      return zip.file('xl/workbook.xml').async('string');
    }).then(function (wb) {
      wb = wb.replace(/<sheets>[\s\S]*?<\/sheets>/,
        '<sheets><sheet xmlns:r="' + NS_R + '" name="相片表" sheetId="1" state="visible" r:id="rId1"/></sheets>');
      wb = wb.replace(/<definedNames>[\s\S]*?<\/definedNames>/, '');
      zip.file('xl/workbook.xml', wb);
      return zip.file('xl/_rels/workbook.xml.rels').async('string');
    }).then(function (rels) {
      rels = rels.replace(/<Relationship[^>]*Id="rId1"[^>]*\/>/,
        '<Relationship Id="rId1" Type="' + NS_R + '/worksheet" Target="worksheets/sheet1.xml"/>');
      rels = rels.replace(/<Relationship[^>]*Id="rId2"[^>]*\/>/,
        '<Relationship Id="rId2" Type="' + NS_R + '/styles" Target="styles.xml"/>');
      rels = rels.replace(/<Relationship[^>]*Id="rId3"[^>]*\/>/,
        '<Relationship Id="rId3" Type="' + NS_R + '/theme" Target="theme/theme1.xml"/>');
      /* 原版三合一活頁簿的 rels 另有 rId4/rId5（重複的 styles/theme）。
         縮成單一工作表後必須移除，否則 Excel 會視為重複關聯而報修復。 */
      rels = rels.replace(/<Relationship[^>]*Id="rId4"[^>]*\/>/g, '')
                 .replace(/<Relationship[^>]*Id="rId5"[^>]*\/>/g, '');
      zip.file('xl/_rels/workbook.xml.rels', rels);
      return zip.file('[Content_Types].xml').async('string');
    }).then(function (ct) {
      ct = ct
        .replace(/<Override PartName="\/xl\/worksheets\/sheet2\.xml"[^>]*\/>/g, '')
        .replace(/<Override PartName="\/xl\/worksheets\/sheet3\.xml"[^>]*\/>/g, '');
      zip.file('[Content_Types].xml', ct);
      return zip.generateAsync({
        type: 'blob',
        mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        compression: 'DEFLATE',
        compressionOptions: { level: 6 }
      });
    });
  }

  function save(win, blob, name) {
    var url = win.URL.createObjectURL(blob);
    var a = win.document.createElement('a');
    a.href = url;
    a.download = name;
    win.document.body.appendChild(a);
    a.click();
    win.document.body.removeChild(a);
    setTimeout(function () { win.URL.revokeObjectURL(url); }, 4000);
  }

  global.V2PhotoOnly = { install: install };
})(window);
