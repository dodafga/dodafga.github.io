/* 查驗助手 v2 · 資料層
 * 設計原則（吸取 v1 覆蓋事故）：
 *  1. 任何寫入前先讀既有資料並合併；筆數變少一律阻擋，除非呼叫端明確 force。
 *  2. 讀取時同時合併主鍵、.bak、舊鍵，筆數變多就回頭修復主鍵。
 *  3. 正式頁永不讀取、永不寫入 test- 開頭的鍵。
 *  4. 測試頁（/test/）所有鍵自動加 test- 前綴，且不同步上雲端。
 */
(function (global) {
  'use strict';

  var NS = 'v2-';
  var TEST_NS = 'test-v2-';
  var IS_TEST = /(^|\/)test(\/|$)/.test(String(location.pathname || '').replace(/index\.html$/, ''));

  var KEYS = {
    inspect:  'inspection',      // 查驗紀錄
    matSchema:'material-schema', // 材料紀錄欄位設定
    material: 'material',        // 材料紀錄
    dataSchema:'data-schema',    // 資料紀錄欄位設定
    data:     'data',            // 資料紀錄
    photo:    'photo',           // 照片歸檔
    pile:     'pile',            // 樁位資料
    progress: 'progress',        // 預定進度
    staff:    'staff'            // 人員清單
  };

  /* 舊版（v1）鍵，只在首次匯入時讀取，永不寫回 */
  var LEGACY = {
    inspect:  ['inspection-check-input-v1', 'inspection-log-rows-v1'],
    material: ['inspection-materials-v1'],
    photo:    ['inspection-drive-photo-history'],
    pile:     ['inspection-pile-measure-v1', 'inspection-pile-measure', 'inspection-pile-measure-v1.bak']
  };

  var listeners = [];
  /* 正式頁寫 v2-migrated、測試頁寫 test-v2-migrated，兩者絕不交叉 */
  var migratedFlag = (IS_TEST ? TEST_NS : NS) + 'migrated';

  function full(name) {
    var base = String(name).indexOf(NS) === 0 ? String(name).slice(NS.length) : String(name);
    return (IS_TEST ? TEST_NS : NS) + base;
  }
  function scopeName(fullKey) {
    return String(fullKey).indexOf(NS) === 0 ? String(fullKey).slice(NS.length) : String(fullKey);
  }
  function isTestKey(k) { return String(k).indexOf('test-') === 0; }

  function rawGet(k) {
    try { return localStorage.getItem(k); } catch (e) { return null; }
  }
  function rawSet(k, v) {
    try { localStorage.setItem(k, v); return true; } catch (e) { return false; }
  }
  function parse(txt) {
    if (txt == null) return null;
    try {
      var v = JSON.parse(txt);
      if (v && typeof v === 'object' && v.t) v = v.v; // supabase 包裝格式
      return v;
    } catch (e) { return null; }
  }
  function asArray(v) { return Array.isArray(v) ? v : null; }

  /* ---------- 合併 ---------- */
  function rowKey(row, name) {
    if (!row || typeof row !== 'object') return null;
    if (name === KEYS.pile) return String(row.date || '') + '|' + String(row.pile || '');
    if (name === KEYS.inspect) return String(row.date || '') + '|' + String(row.no || row.pile || '');
    if (row.id) return 'id:' + row.id;
    return JSON.stringify(row);
  }
  function filled(row) {
    var n = 0;
    if (row && typeof row === 'object') {
      for (var k in row) {
        if (!Object.prototype.hasOwnProperty.call(row, k)) continue;
        var v = row[k];
        if (v == null) continue;
        if (typeof v === 'object') { n += 1; continue; }
        if (String(v) !== '') n += 1;
      }
    }
    return n;
  }
  function merge(name, a, b) {
    var idx = {}, order = [];
    function add(list) {
      if (!list) return;
      for (var i = 0; i < list.length; i++) {
        var r = list[i];
        if (!r || typeof r !== 'object') continue;
        var k = rowKey(r, name);
        if (k == null) continue;
        if (!idx[k]) { idx[k] = r; order.push(k); }
        else if (filled(r) > filled(idx[k])) { idx[k] = r; }
      }
    }
    add(a); add(b);
    return order.map(function (k) { return idx[k]; });
  }

  /* ---------- 讀（合併所有來源） ---------- */
  function readList(name) {
    var key = full(name);
    var sources = [];
    var main = asArray(parse(rawGet(key)));
    if (main) sources.push(main);
    var bak = asArray(parse(rawGet(key + '.bak')));
    if (bak) sources.push(bak);

    if (!IS_TEST) {
      var leg = LEGACY[name] || [];
      for (var i = 0; i < leg.length; i++) {
        var lv = asArray(parse(rawGet(leg[i])));
        if (lv) sources.push(lv);
        var lb = asArray(parse(rawGet(leg[i] + '.bak')));
        if (lb) sources.push(lb);
      }
    }

    var out = [];
    for (var s = 0; s < sources.length; s++) out = merge(name, out, sources[s]);

    /* 合併後比主鍵多 → 自動修復主鍵 */
    if (main && out.length > main.length) {
      rawSet(key, JSON.stringify(out));
      var bakArr = asArray(parse(rawGet(key + '.bak')));
      if (!bakArr || bakArr.length < out.length) rawSet(key + '.bak', JSON.stringify(out));
    }
    return out;
  }

  function readObj(name, def) {
    var key = full(name);
    var v = parse(rawGet(key));
    if (v && typeof v === 'object' && !Array.isArray(v)) return v;
    var b = parse(rawGet(key + '.bak'));
    if (b && typeof b === 'object' && !Array.isArray(b)) {
      rawSet(key, JSON.stringify(b));
      return b;
    }
    return def;
  }

  /* ---------- 寫（合併 + 防縮減） ---------- */
  function writeList(name, rows, opts) {
    opts = opts || {};
    var key = full(name);
    var incoming = Array.isArray(rows) ? rows : [];
    var current = readList(name);

    if (!opts.replace) {
      var merged = merge(name, current, incoming);
      if (merged.length < current.length && !opts.force) {
        return {
          ok: false, blocked: true, reason: 'shrink',
          before: current.length, after: merged.length,
          message: '寫入被阻擋：' + current.length + ' 筆會變成 ' + merged.length + ' 筆。為避免資料遺失，請確認後再刪除。'
        };
      }
      if (incoming.length === 0 && current.length > 0 && !opts.force) {
        return {
          ok: false, blocked: true, reason: 'empty',
          before: current.length, after: 0,
          message: '寫入被阻擋：不可用空資料覆蓋 ' + current.length + ' 筆既有資料。'
        };
      }
      rows = merged;
    }

    var payload = JSON.stringify(rows);
    var prev = rawGet(key);
    if (prev) {
      var pv = asArray(parse(prev));
      var pb = asArray(parse(rawGet(key + '.bak')));
      if (!pb || (pv && pv.length > pb.length)) rawSet(key + '.bak', prev);
    }
    rawSet(key, payload);
    emit(name, rows);
    return { ok: true, count: rows.length, before: current.length, after: rows.length };
  }

  function writeObj(name, obj) {
    var key = full(name);
    var prev = rawGet(key);
    if (prev) rawSet(key + '.bak', prev);
    rawSet(key, JSON.stringify(obj));
    emit(name, obj);
    return { ok: true };
  }

  function emit(name, payload) {
    for (var i = 0; i < listeners.length; i++) {
      try { listeners[i](name, payload); } catch (e) {}
    }
    try {
      global.dispatchEvent(new CustomEvent('v2-store', { detail: { name: name, payload: payload } }));
    } catch (e) {}
  }
  function on(fn) { if (typeof fn === 'function') listeners.push(fn); }

  /* ---------- 單筆操作（一律走合併寫入） ---------- */
  function uid(p) {
    return (p || 'x') + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }
  function upsert(name, row) {
    var list = readList(name);
    if (!row.id) row.id = uid('r');
    var k = rowKey(row, name);
    var found = false;
    for (var i = 0; i < list.length; i++) {
      if (rowKey(list[i], name) === k) { list[i] = Object.assign({}, list[i], row); found = true; break; }
    }
    if (!found) list.push(row);
    var r = writeList(name, list, { force: true });
    return { ok: r.ok, row: row, count: list.length };
  }
  function removeById(name, id) {
    var list = readList(name).filter(function (r) { return String(r.id) !== String(id); });
    return writeList(name, list, { force: true, replace: true });
  }

  /* ---------- 首次匯入舊資料（只讀舊鍵，不改舊鍵） ---------- */
  function migrateOnce() {
    if (rawGet(migratedFlag) === '1') return 0;
    var total = 0;
    Object.keys(LEGACY).forEach(function (name) {
      var existing = readList(name);
      var incoming = [];
      var leg = LEGACY[name] || [];
      for (var i = 0; i < leg.length; i++) {
        var v = asArray(parse(rawGet(leg[i])));
        if (v) incoming = merge(name, incoming, v);
      }
      var merged = merge(name, incoming, existing);
      if (merged.length > existing.length) {
        total += merged.length - existing.length;
        var key = full(name);
        rawSet(key, JSON.stringify(merged));
        if (!rawGet(key + '.bak')) rawSet(key + '.bak', JSON.stringify(merged));
      }
    });
    rawSet(migratedFlag, '1');
    return total;
  }

  function clearTestKeys() {
    var removed = 0;
    try {
      for (var i = localStorage.length - 1; i >= 0; i--) {
        var k = localStorage.key(i);
        if (k && isTestKey(k)) { localStorage.removeItem(k); removed++; }
      }
    } catch (e) {}
    return removed;
  }

  function stats() {
    var out = {};
    Object.keys(KEYS).forEach(function (n) {
      var v = readList(n);
      out[n] = Array.isArray(v) ? v.length : 0;
    });
    return out;
  }

  global.V2Store = {
    NS: NS, TEST_NS: TEST_NS, IS_TEST: IS_TEST, KEYS: KEYS, LEGACY: LEGACY,
    full: full, scopeName: scopeName, isTestKey: isTestKey,
    readList: readList, readObj: readObj, writeList: writeList, writeObj: writeObj,
    upsert: upsert, removeById: removeById, merge: merge, uid: uid,
    migrateOnce: migrateOnce, clearTestKeys: clearTestKeys, stats: stats, on: on,
    rawGet: rawGet, rawSet: rawSet, parse: parse
  };
})(window);
