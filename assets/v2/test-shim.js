/* 查驗助手 v2 · 測試隔離 shim
 * 只給 /test/v2/ 底下的測試頁使用，正式頁（/v2/、/progress/、/drive/、/make/）絕不載入。
 *
 * 作用：把這個視窗所有 localStorage 存取自動加上 "test-" 前綴，
 *       因此測試寫入的每一個鍵都是 test-*，正式資料鍵完全碰不到。
 *       同時封鎖對外同步（supabase 請求直接擋掉），測試資料不上雲端。
 */
(function (global) {
  'use strict';

  var PREFIX = 'test-';
  var LS = global.localStorage;

  function isTest(k) { return String(k).indexOf(PREFIX) === 0; }
  function full(k) { return isTest(k) ? String(k) : PREFIX + String(k); }

  /* 先取得「原生」的 key()，之後包裝才不會遞迴 */
  var rawKey = null;
  try {
    var f = document.createElement('iframe');
    f.style.display = 'none';
    document.documentElement.appendChild(f);
    rawKey = f.contentWindow.Storage.prototype.key;
    f.remove();
  } catch (e) { rawKey = null; }

  try {
    var proto = Object.getPrototypeOf(LS) || global.Storage.prototype;
    var _get = proto.getItem;
    var _set = proto.setItem;
    var _rm = proto.removeItem;

    proto.getItem = function (k) { return _get.call(this, full(k)); };
    proto.setItem = function (k, v) { return _set.call(this, full(k), v); };
    proto.removeItem = function (k) { return _rm.call(this, full(k)); };

    /* key(i)：只回報 test- 開頭的鍵（去掉前綴），讓原版程式掃不到正式鍵 */
    proto.key = function (i) {
      if (!rawKey) return null;
      var n = 0;
      for (var j = 0; j < 100000; j++) {
        var k = rawKey.call(this, j);
        if (k == null) break;
        if (isTest(k)) { if (n === i) return k.slice(PREFIX.length); n++; }
      }
      return null;
    };

    /* length：只算 test- 開頭的鍵 */
    Object.defineProperty(proto, 'length', {
      configurable: true,
      get: function () {
        if (!rawKey) return 0;
        var n = 0;
        for (var j = 0; j < 100000; j++) {
          var k = rawKey.call(this, j);
          if (k == null) break;
          if (isTest(k)) n++;
        }
        return n;
      }
    });
  } catch (e) {
    console.error('[test-shim] 無法包裝 localStorage', e);
  }

  /* 封鎖雲端同步：測試資料不上傳 */
  try {
    var _fetch = global.fetch;
    global.fetch = function (url, opts) {
      var u = String(url || '');
      if (/supabase\.co|supabase\.in|rest\/v1|storage\/v1/i.test(u)) {
        return Promise.resolve(new Response('{"blocked":"test-mode"}', {
          status: 200, headers: { 'Content-Type': 'application/json' }
        }));
      }
      return _fetch.apply(this, arguments);
    };
  } catch (e) { }

  global.__V2_TEST_MODE = true;
  try {
    document.addEventListener('DOMContentLoaded', function () {
      var bar = document.createElement('div');
      bar.textContent = '⚠ 測試模式 · 所有資料寫入 test-* 鍵 · 不上傳雲端';
      bar.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:99999;' +
        'background:#B07A2E;color:#fff;font:700 12px/1.6 -apple-system,sans-serif;' +
        'text-align:center;padding:5px 10px;pointer-events:none';
      document.body.appendChild(bar);
    });
  } catch (e) { }
})(window);
