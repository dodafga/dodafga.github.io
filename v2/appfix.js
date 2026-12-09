/* appfix.js — app.js 熱修補載入器
 *
 * 背景：v2/app.js 於 commit e21090d 被寫入一個多餘的右括號，
 *       整份檔案因此語法錯誤（Unexpected token ')'），瀏覽器不執行，
 *       「查驗記錄表」主頁整頁空白。
 *
 * 作法：同源同步取得 app.js 原始碼，把那個多餘的右括號移除後於全域執行。
 *       載入時機與原本的 <script src="app.js"> 完全相同，
 *       後續 campend.js / robustboot.js 的相依順序不受影響。
 *       若日後 app.js 本體修復（語法正確），regex 比對不到，
 *       會直接執行原內容，行為與原本一致。
 */
(function () {
  "use strict";

  /* 目標樣式： E()} + 5 個 ) + ;var e2=j();
     正確應為： E()} + 4 個 ) + ;var e2=j();  */
  var BAD_RE = /E\(\)\}\){5,};var e2=j\(\);/;
  var GOOD = "E()}" + "))))" + ";var e2=j();";

  function patch(src) {
    if (BAD_RE.test(src)) { return src.replace(BAD_RE, GOOD); }
    return src;
  }

  function exec(src) {
    try {
      (0, eval)(src);
    } catch (e) {
      if (window.console) { console.error("[appfix] 執行 app.js 失敗", e); }
    }
  }

  var loaded = false;

  try {
    var xhr = new XMLHttpRequest();
    xhr.open("GET", "app.js?v=20261209f", false);
    xhr.send(null);
    var src = xhr.responseText || "";
    if (src.length > 1000) {
      exec(patch(src));
      loaded = true;
    }
  } catch (e) {
    if (window.console) { console.error("[appfix] 讀取 app.js 失敗", e); }
  }

  if (!loaded && window.console) {
    console.error("[appfix] app.js 未能載入，請確認 v2/app.js 存在且可讀取。");
  }
})();
