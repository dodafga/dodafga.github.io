/*!
 * form-no.js — 查驗單編號與檔名規則
 *
 * 規則：
 *   編號格式 F-24-( )，括號內數字 = 查驗紀錄表的「總筆數」+ 1
 *   例：查驗紀錄表目前共 7 筆 → 編號 F-24-8（與查驗日期是哪一天無關）
 *   輸出檔名 = 「F-24-8查驗單」
 *
 * 資料來源（2026-12-01 起）：
 *   1. 主來源：localStorage 的 inspection-check-input-v1 — 查驗紀錄表（純輸入）
 *      每筆＝一支樁在某日的 EL 值與孔徑，以「日期＋樁號」去重後計數。
 *   2. 回退：若查驗紀錄表尚無資料（舊站台升級前），改用舊邏輯
 *      （SuiteStore logs ＋ inspection-pile-measure-v1 合併去重），
 *      避免既有站台一升級編號就跳回 F-24-1。
 *
 * 瀏覽器：window.FormNo
 * Node  ：require('./form-no.js')
 */
(function (global, factory) {
  if (typeof module === 'object' && typeof module.exports === 'object') {
    module.exports = factory(global);
  } else {
    global.FormNo = factory(global);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (global) {
  'use strict';

  var PM_KEY = 'inspection-pile-measure-v1';
  var CI_KEY = 'inspection-check-input-v1';
  var PILE_RE = /[A-Za-z]{1,8}\d*-[0-9]{1,3}/g;

  function parsePiles(txt) {
    var out = [], seen = {}, m;
    PILE_RE.lastIndex = 0;
    var s = String(txt || '');
    while ((m = PILE_RE.exec(s))) {
      if (!seen[m[0]]) { seen[m[0]] = 1; out.push(m[0]); }
    }
    return out;
  }

  function readPM() {
    try {
      var raw = global.localStorage && global.localStorage.getItem(PM_KEY);
      if (!raw) return [];
      var a = JSON.parse(raw);
      return Array.isArray(a) ? a : [];
    } catch (e) { return []; }
  }

  /** 查驗紀錄表（純輸入）：inspection-check-input-v1 */
  function readCI() {
    try {
      var raw = global.localStorage && global.localStorage.getItem(CI_KEY);
      if (!raw) return [];
      var a = JSON.parse(raw);
      return Array.isArray(a) ? a : [];
    } catch (e) { return []; }
  }

  function readLogs() {
    var s = global.SuiteStore;
    if (!s || typeof s.load !== 'function') return [];
    try {
      var d = s.load();
      return (d && d.logs) || [];
    } catch (e) { return []; }
  }

  /** 正規化日期為 yyyy-mm-dd（接受 2026/11/24、2026-11-24、Date） */
  function normDate(v) {
    if (!v) return '';
    if (v instanceof Date) {
      var p = function (n) { return n < 10 ? '0' + n : '' + n; };
      return v.getFullYear() + '-' + p(v.getMonth() + 1) + '-' + p(v.getDate());
    }
    var s = String(v).trim();
    var m = s.match(/^(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})/);
    if (m) {
      var mm = m[2].length === 1 ? '0' + m[2] : m[2];
      var dd = m[3].length === 1 ? '0' + m[3] : m[3];
      return m[1] + '-' + mm + '-' + dd;
    }
    return s;
  }

  /**
   * 計算查驗紀錄表的總列數（不分日期）
   * 以「日期＋樁號」為唯一鍵去重。
   */
  function countTotal() {
    var idx = {}, count = 0;

    /* 主來源：查驗紀錄表（純輸入） */
    var ci = readCI();
    if (ci.length) {
      ci.forEach(function (r) {
        var pile = String(r.pile || '').trim();
        var date = normDate(r.date);
        if (!pile || !date) return;
        var k = date + '|' + pile;
        if (!idx[k]) { idx[k] = 1; count++; }
      });
      return count;
    }

    /* 回退：舊資料（樁位資料） */
    readPM().forEach(function (r) {
      var pile = String(r.pile || '').trim();
      var date = normDate(r.date);
      if (!pile || !date) return;
      var k = date + '|' + pile;
      if (!idx[k]) { idx[k] = 1; count++; }
    });

    /* 查驗紀錄 */
    readLogs().forEach(function (l) {
      var date = normDate(l.date);
      var piles = (l.piles && l.piles.length) ? l.piles.slice() : parsePiles(l.location);
      if (!piles.length) {
        var k2 = 'log:' + (l.id || Math.random());
        if (!idx[k2]) { idx[k2] = 1; count++; }
        return;
      }
      piles.forEach(function (p) {
        p = String(p || '').trim();
        if (!p) return;
        var k = date + '|' + p;
        if (!idx[k]) { idx[k] = 1; count++; }
      });
    });

    return count;
  }

  function countRowsOn(dateISO) {
    var target = normDate(dateISO);
    if (!target) return 0;

    var idx = {}, count = 0;

    /* 主來源：查驗紀錄表（純輸入） */
    var ci = readCI();
    if (ci.length) {
      ci.forEach(function (r) {
        var pile = String(r.pile || '').trim();
        var date = normDate(r.date);
        if (!pile || date !== target) return;
        var k = date + '|' + pile;
        if (!idx[k]) { idx[k] = 1; count++; }
      });
      return count;
    }

    /* 回退：舊資料（樁位資料） */
    readPM().forEach(function (r) {
      var pile = String(r.pile || '').trim();
      var date = normDate(r.date);
      if (!pile || date !== target) return;
      var k = date + '|' + pile;
      if (!idx[k]) { idx[k] = 1; count++; }
    });

    /* 查驗紀錄 */
    readLogs().forEach(function (l) {
      var date = normDate(l.date);
      if (date !== target) return;
      var piles = (l.piles && l.piles.length) ? l.piles.slice() : parsePiles(l.location);
      if (!piles.length) {
        var k2 = 'log:' + (l.id || Math.random());
        if (!idx[k2]) { idx[k2] = 1; count++; }
        return;
      }
      piles.forEach(function (p) {
        p = String(p || '').trim();
        if (!p) return;
        var k = date + '|' + p;
        if (!idx[k]) { idx[k] = 1; count++; }
      });
    });

    return count;
  }

  /**
   * 產生編號
   * @param {string} dateISO 查驗日期
   * @param {number} [offset] 額外偏移（預設 0）
   * @returns {string} 例 "F-24-8"
   */
  function makeNo(dateISO, offset) {
    var n = countTotal() + 1 + (offset || 0);
    return 'F-24-' + n;
  }

  /** 檔名：F-24-8查驗單 */
  function makeFileName(dateISO, offset) {
    return makeNo(dateISO, offset) + '查驗單';
  }

  return {
    countTotal: countTotal,
    countRowsOn: countRowsOn,
    makeNo: makeNo,
    makeFileName: makeFileName,
    normDate: normDate,
    parsePiles: parsePiles,
    readCI: readCI,
    PM_KEY: PM_KEY,
    CI_KEY: CI_KEY
  };
});
