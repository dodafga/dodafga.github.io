/* 查驗助手 v2 · 原版頁面載入器（測試頁用）
 *
 * 目的：把「原查驗助手」的頁面本體與原版引擎載進目前這一頁，
 *       讓測試頁可以在同一個 realm 內套用 test- 前綴 shim。
 *
 * 重點：原頁的 script src／link href 都是相對路徑（例如 ../assets/core.js），
 *       直接注入會以「目前這一頁」為基準而 404。
 *       因此這裡一律先以「原頁網址」為基準解析成絕對 URL 再注入。
 */
(function (global) {
  'use strict';

  var cssDone = {};
  var cache = {};

  function ensureCss(href) {
    if (cssDone[href]) return;
    cssDone[href] = 1;
    var l = document.createElement('link');
    l.rel = 'stylesheet';
    l.href = href;
    document.head.appendChild(l);
  }

  function fetchPage(src) {
    if (cache[src]) return cache[src];
    cache[src] = fetch(src, { cache: 'no-cache' }).then(function (r) {
      if (!r.ok) throw new Error('載入原頁失敗 HTTP ' + r.status + '：' + src);
      return r.text();
    });
    return cache[src];
  }

  function runScripts(list) {
    var chain = Promise.resolve();
    list.forEach(function (item) {
      chain = chain.then(function () {
        return new Promise(function (res) {
          var s = document.createElement('script');
          if (item.src) {
            s.src = item.src;
            s.onload = function () { res(); };
            s.onerror = function () {
              try { console.warn('[v2] 原版 script 載入失敗：' + item.src); } catch (e) { }
              res();
            };
            document.head.appendChild(s);
          } else {
            s.textContent = item.text;
            document.head.appendChild(s);
            res();
          }
        });
      });
    });
    return chain;
  }

  function load(host, src, anchor) {
    if (!host) return Promise.resolve();
    host.innerHTML = '<div class="v2-loading">正在載入原版頁面…</div>';

    var base = new URL(src, location.href).href;

    return fetchPage(src).then(function (html) {
      var doc = new DOMParser().parseFromString(html, 'text/html');

      /* 1. 樣式：以原頁為基準解析成絕對 URL */
      [].slice.call(doc.querySelectorAll('link[rel="stylesheet"]')).forEach(function (l) {
        var h = l.getAttribute('href');
        if (h) ensureCss(new URL(h, base).href);
      });

      /* 2. 收集 script（外部解析成絕對 URL），再從 DOM 移除避免自動執行 */
      var scripts = [].slice.call(doc.querySelectorAll('script')).map(function (s) {
        return s.getAttribute('src') ? { src: new URL(s.getAttribute('src'), base).href } : { text: s.textContent };
      });
      [].slice.call(doc.querySelectorAll('script')).forEach(function (s) { s.remove(); });

      /* 3. 插入原頁 body */
      host.innerHTML = '';
      var frag = document.createDocumentFragment();
      [].slice.call(doc.body.childNodes).forEach(function (n) {
        frag.appendChild(document.importNode(n, true));
      });
      host.appendChild(frag);

      /* 4. 執行原版程式 */
      return runScripts(scripts).then(function () {
        if (anchor) {
          var t = document.getElementById(anchor);
          if (t && t.scrollIntoView) { try { t.scrollIntoView({ block: 'start' }); } catch (e) { } }
        }
      });
    }).catch(function (e) {
      console.error(e);
      host.innerHTML = '<div class="v2-err">載入失敗：' + (e && e.message ? e.message : e) +
        '<br><a href="' + src + '" target="_blank" rel="noopener">直接開原頁</a></div>';
    });
  }

  global.OrigLoader = { load: load };
})(window);
