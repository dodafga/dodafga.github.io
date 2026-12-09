/* v2/robust7.js — 七項穩健性強化補強層（overlay，不改動壓縮主檔）
 * 1. 切表／切頁籤：關閉候選面板、釋放物件 URL、未同步變更先確認
 * 2. 候選面板關閉時重置候選清單與 busy、丟棄在途請求
 * 3. 時間相機大圖確認：顯示目標路徑（表 / 查驗編號）與壓日期狀態
 */
(function () {
  "use strict";
  var global = window�
