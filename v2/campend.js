/* campend.js — 已歸檔照片的「上傳狀態」與「重試上傳」補強層
 * 在時間相機的已歸檔清單渲染後，依照片的 pending 狀態補上：
 *   ⏳ 暫存待上傳 / ☁ 已上傳 標籤
 *   ↻ 重試上傳 按鈕（僅 pending 時）
 * 重試按鈕沿用 cam.js 既有的 data-cam="pretry" 事件處理。
 */
(function () {
  "use strict";

  function fix() {
    var main = document.getElementById("main");
    if (!main) return;
    var st = window.CAM && window.CAM.state ? window.CAM.state() : null;
    if (!st || !st.photos) return;

    var byId = {};
    for (var i = 0; i < st.photos.length; i++) byId[st.photos[i].id] = st.photos[i];

    var items = main.querySelectorAll(".cam-item");
    for (var k = 0; k < items.length; k++) {
      var it = items[k];
      if (it.getAttribute("data-pendfix") === "1") continue;

      var openBtn = it.querySelector('[data-cam="open"]');
      var id = openBtn && openBtn.getAttribute("data-id");
      var p = id && byId[id];
      if (!p) continue;

      it.setAttribute("data-pendfix", "1");

      var nameEl = it.querySelector(".cam-name");
      if (nameEl && !it.querySelector(".cam-pend") && !it.querySelector(".cam-done")) {
        var badge = document.createElement("div");
        badge.className = p.pending ? "cam-pend" : "cam-done";
        badge.textContent = p.pending ? "⏳ 暫存待上傳" : "☁ 已上傳";
        if (nameEl.nextSibling) it.insertBefore(badge, nameEl.nextSibling);
        else nameEl.parentNode.appendChild(badge);
      }

      if (p.pending) {
        var ctrl = it.querySelector(".cam-item-ctrl");
        if (ctrl && !ctrl.querySelector('[data-cam="pretry"]')) {
          var rb = document.createElement("button");
          rb.type = "button";
          rb.className = "btn sm primary";
          rb.setAttribute("data-cam", "pretry");
          rb.setAttribute("data-id", p.id);
          rb.textContent = "↻ 重試上傳";
          var xb = ctrl.querySelector(".xbtn");
          if (xb) ctrl.insertBefore(rb, xb);
          else ctrl.appendChild(rb);
        }
      }
    }
  }

  var timer = null;
  function schedule() {
    if (timer) return;
    timer = setTimeout(function () { timer = null; fix(); }, 60);
  }

  function boot() {
    var main = document.getElementById("main");
    if (main && window.MutationObserver) {
      new MutationObserver(schedule).observe(main, { childList: true, subtree: true });
    }
    schedule();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
