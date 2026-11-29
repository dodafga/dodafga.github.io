/* ============================================================
   查驗助手 · 相片歸檔：雙版面控制器
   桌機 >=1024px：所有區塊橫向並排（CSS grid）
   手機 <1024px ：分 4 步，可上一步／下一步
   ============================================================ */
(function (global) {
  "use strict";

  var BREAK = 1024;          // 桌機門檻
  var STEPS = [
    { key: "s1", n: 1, title: "\u8a2d\u5b9a\u67e5\u9a57\u4eba\u54e1\u8207\u65e5\u671f", short: "\u4eba\u54e1\u65e5\u671f", sub: "\u5148\u78ba\u8a8d\u4eca\u5929\u8ab0\u67e5\u9a57\u3001\u8ab0\u76e3\u9020" },
    { key: "s3", n: 2, title: "\u7167\u7247\u4e0a\u50b3", short: "\u7167\u7247\u4e0a\u50b3", sub: "\u62cd\u7167\u6216\u5f9e\u76f8\u7c3f\u9078\uff0c\u78ba\u8a8d\u5f8c\u4e0a\u50b3" },
    { key: "s2", n: 3, title: "\u55ae\u652f\u6a01\u865f\u67e5\u9a57\u7d00\u9304", short: "\u6a01\u865f\u7d00\u9304", sub: "\u4e00\u652f\u4e00\u652f\u505a\uff0c\u6a01\u4f4d\u8cc7\u6599\u5728\u9019\u88e1\u8f38\u5165" },
    { key: "s4", n: 4, title: "\u8f38\u5165\u8cc7\u6599", short: "\u8f38\u5165\u8cc7\u6599", sub: "\u6b78\u6a94\u65e5\u671f\u3001\u6a01\u865f\u3001\u6d6e\u6c34\u5370\u8207\u96f2\u7aef" }
  ];

  var state = { mode: "", step: 0, cards: {}, built: false };

  function $(id) { return document.getElementById(id); }
  function mainEl() { return document.querySelector("main"); }

  /* ---------- 找出各區塊卡片 ---------- */
  function findCards() {
    var main = mainEl();
    if (!main) return null;
    var all = [].slice.call(main.children).filter(function (el) {
      return el.classList && el.classList.contains("card");
    });
    function byId(id) { return $(id); }
    function byTitle(txt) {
      for (var i = 0; i < all.length; i++) {
        var h = all[i].querySelector(".cardhd h2");
        if (h && String(h.textContent || "").indexOf(txt) >= 0) return all[i];
      }
      return null;
    }

    var c = {};
    c.s1 = byId("dailyCard") || byTitle("今日查驗");
    c.s2 = byId("pileCard") || byTitle("樁位資料");
    c.s3 = byTitle("照片上傳");
    c.s3b = byTitle("暫存");
    c.s4 = byTitle("設定歸檔資料");
    c.s4b = byTitle("已上傳");
    c.s4c = byId("cloudCard") || byTitle("雲端存放");

    // 其餘卡片歸到 extra
    var used = {};
    Object.keys(c).forEach(function (k) { if (c[k]) used[c[k]] = 1; });
    c.extra = all.filter(function (el) {
      return !used[el] && el.id !== "legacyUploadCard";
    });
    return c;
  }

  /* ---------- 標記卡片 ---------- */
  function tagCards(cards) {
    var map = [
      ["s1", "1"], ["s3", "2"], ["s3b", "2"], ["s2", "3"],
      ["s4", "4"], ["s4b", "4"], ["s4c", "4"]
    ];
    map.forEach(function (pair) {
      var el = cards[pair[0]];
      if (!el) return;
      el.classList.add("dl-" + pair[0]);
      el.setAttribute("data-dl-step", pair[0]);
      el.setAttribute("data-dl-badge", pair[1]);
    });
    (cards.extra || []).forEach(function (el) {
      el.classList.add("dl-extra");
      el.removeAttribute("data-dl-step");
      el.removeAttribute("data-dl-badge");
    });
  }

  /* ---------- 建立步驟列 ---------- */
  function buildSteps() {
    var main = mainEl();
    if (!main || $("dlSteps")) return;
    var bar = document.createElement("div");
    bar.className = "dl-steps";
    bar.id = "dlSteps";
    bar.setAttribute("role", "tablist");
    bar.setAttribute("aria-label", "歸檔步驟");
    STEPS.forEach(function (s, i) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "dl-st";
      b.setAttribute("role", "tab");
      b.setAttribute("data-dl-go", String(i));
      b.innerHTML = '<span class="n">' + s.n + '</span><span class="t">' + (s.short || s.title) + "</span>";
      b.addEventListener("click", function () { go(i); });
      bar.appendChild(b);
    });
    main.insertBefore(bar, main.firstChild);
  }

  /* ---------- 建立步驟標題 + 底部導覽 ---------- */
  function buildHead() {
    var main = mainEl();
    if (!main || $("dlStepHead")) return;
    var h = document.createElement("div");
    h.className = "dl-stephead";
    h.id = "dlStepHead";
    h.innerHTML = '<span class="sn" id="dlHeadN">1</span>' +
      '<span class="stx"><b id="dlHeadT">設定查驗人員與日期</b>' +
      '<span id="dlHeadS">先確認今天誰查驗、誰監造</span></span>';
    main.insertBefore(h, $("dlSteps").nextSibling);
  }

  function buildNav() {
    var main = mainEl();
    if (!main || $("dlNav")) return;
    var nav = document.createElement("div");
    nav.className = "dl-nav";
    nav.id = "dlNav";
    nav.innerHTML =
      '<button type="button" class="dl-btn" id="dlPrev">‹ 上一步</button>' +
      '<span class="dl-pos" id="dlPos">1 / 4</span>' +
      '<button type="button" class="dl-btn primary" id="dlNext">下一步 ›</button>';
    main.appendChild(nav);
    $("dlPrev").addEventListener("click", function () { go(state.step - 1); });
    $("dlNext").addEventListener("click", function () { go(state.step + 1); });
  }

  /* ---------- 第 3 步的歸檔設定提示 ---------- */
  function buildArchHint() {
    var c3 = state.cards.s3;
    if (!c3 || $("dlArchHint")) return;
    var box = document.createElement("div");
    box.className = "dl-archhint";
    box.id = "dlArchHint";
    box.innerHTML = '<span id="dlArchTxt">—</span>' +
      '<button type="button" class="dl-jump" id="dlArchGo">去設定 ›</button>';
    var hd = c3.querySelector(".cardhd");
    if (hd && hd.nextSibling) c3.insertBefore(box, hd.nextSibling);
    else c3.insertBefore(box, c3.firstChild);
    $("dlArchGo").addEventListener("click", function () { go(3); });
  }

  function paintArchHint() {
    var t = $("dlArchTxt");
    if (!t) return;
    var d = $("fDate") && $("fDate").value || "";
    var s = $("fStation") && $("fStation").value || "";
    var ok = !!(d && s);
    var ds = d ? d.replace(/-/g, "/") : "未設定";
    t.innerHTML = ok
      ? '歸檔到 <b>' + ds + '</b>　·　樁號 <b>' + esc(s) + "</b>"
      : '<span class="bad">尚未設定歸檔日期／樁號</span>　·　' +
        "日期 " + ds + "　·　樁號 " + (s ? esc(s) : "未選");
  }

  function esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  /* ---------- 切換步驟 ---------- */
  function go(i) {
    if (state.mode !== "mobile") return;
    if (i < 0) i = 0;
    if (i > STEPS.length - 1) i = STEPS.length - 1;
    state.step = i;
    paint();
    try {
      var main = mainEl();
      var top = $("dlSteps");
      if (main && top) {
        var y = top.getBoundingClientRect().top + window.pageYOffset - 6;
        window.scrollTo({ top: y, behavior: "smooth" });
      }
    } catch (e) { }
  }

  function paint() {
    var cards = state.cards;
    var i = state.step;

    // 卡片顯示
    var show = {};
    if (i === 0) { show.s1 = 1; }
    else if (i === 1) { show.s3 = 1; show.s3b = 1; }
    else if (i === 2) { show.s2 = 1; }
    else { show.s4 = 1; show.s4b = 1; show.s4c = 1; (cards.extra || []).forEach(function (el) { el.classList.add("dl-on"); }); }

    Object.keys(cards).forEach(function (k) {
      if (k === "extra") return;
      var el = cards[k];
      if (!el) return;
      el.classList.toggle("dl-on", !!show[k]);
    });
    if (i !== 3) (cards.extra || []).forEach(function (el) { el.classList.remove("dl-on"); });

    // 步驟列
    var bar = $("dlSteps");
    if (bar) {
      [].slice.call(bar.children).forEach(function (b, idx) {
        b.classList.toggle("on", idx === i);
        b.classList.toggle("done", idx < i);
        b.setAttribute("aria-selected", idx === i ? "true" : "false");
      });
    }

    // 標題
    var s = STEPS[i];
    if ($("dlHeadN")) $("dlHeadN").textContent = s.n;
    if ($("dlHeadT")) $("dlHeadT").textContent = s.title;
    if ($("dlHeadS")) $("dlHeadS").textContent = s.sub;

    // 導覽
    if ($("dlPos")) $("dlPos").textContent = (i + 1) + " / " + STEPS.length;
    if ($("dlPrev")) $("dlPrev").disabled = i === 0;
    if ($("dlNext")) {
      var last = i === STEPS.length - 1;
      $("dlNext").textContent = last ? "完成 ✓" : "下一步 ›";
      $("dlNext").disabled = false;
    }

    paintArchHint();
  }

  /* ---------- 套用模式 ---------- */
  function apply() {
    var main = mainEl();
    if (!main) return;
    var cards = findCards();
    if (!cards) return;
    state.cards = cards;
    tagCards(cards);

    var want = window.innerWidth >= BREAK ? "desktop" : "mobile";
    if (want === state.mode) {
      if (want === "mobile") paint();
      return;
    }
    state.mode = want;

    main.classList.toggle("dl-desktop", want === "desktop");
    main.classList.toggle("dl-mobile", want === "mobile");

    if (want === "mobile") {
      buildSteps();
      buildHead();
      buildNav();
      buildArchHint();
      if (state.step > STEPS.length - 1) state.step = 0;
      paint();
    } else {
      // 桌機：全部顯示
      Object.keys(cards).forEach(function (k) {
        if (k === "extra") return;
        if (cards[k]) cards[k].classList.remove("dl-on");
      });
      (cards.extra || []).forEach(function (el) { el.classList.remove("dl-on"); });
      ["dlSteps", "dlStepHead", "dlNav"].forEach(function (id) {
        var el = $(id);
        if (el && el.parentNode) el.parentNode.removeChild(el);
      });
      // 提示條保留在卡片內（桌機也有用），但不顯示
      var ah = $("dlArchHint");
      if (ah) ah.style.display = "none";
    }
    if (want === "mobile") {
      var ah2 = $("dlArchHint");
      if (ah2) ah2.style.display = "";
    }
  }

  /* ---------- 監看歸檔設定變動 ---------- */
  function watchArch() {
    ["fDate", "fStation"].forEach(function (id) {
      var el = $(id);
      if (!el || el.__dlWatched) return;
      el.__dlWatched = 1;
      el.addEventListener("change", paintArchHint);
      el.addEventListener("input", paintArchHint);
    });
  }

  var rt = null;
  function onResize() {
    clearTimeout(rt);
    rt = setTimeout(function () { apply(); watchArch(); }, 160);
  }

  function boot() {
    if (!/\/drive\//.test(location.pathname)) return;
    apply();
    watchArch();
    window.addEventListener("resize", onResize);
    window.addEventListener("orientationchange", onResize);
    // 動態插入的卡片（樁號修正／舊資料整合）稍後再標記一次
    setTimeout(function () { apply(); watchArch(); }, 900);
    setTimeout(function () { apply(); watchArch(); }, 2200);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }

  global.DriveLayout = {
    apply: apply,
    go: go,
    step: function () { return state.step; },
    mode: function () { return state.mode; }
  };
})(typeof window !== "undefined" ? window : this);
