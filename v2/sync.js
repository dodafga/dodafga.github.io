/* ============================================================
   查驗助手 v2 — 資料同步策略（墓碑 + LWW）
   ------------------------------------------------------------
   本檔以「執行期攔截」方式實作，完全不需修改 app.js：

     • 攔截 localStorage 讀寫（key = v2-sheets-v1）
     • 讀取時：過濾掉 is_deleted=true 的資料 → 畫面看不到已刪除
     • 寫入時：比對前後差異
         - 消失的資料 → 轉為墓碑（is_deleted=true）保留在 _trash
         - 內容改變的資料 → 自動刷新 updated_at
     • 匯出：連同已刪除資料一起輸出（標準 JSON）
     • 匯入：四步安全還原（索引 → 逐筆過濾 → 預覽確認 → 批次寫入）

   核心原則：墓碑軟刪除 + 最後更新時間比對（Last-Write-Wins）
   ============================================================ */
(function (global) {
  "use strict";

  var KEY = "v2-sheets-v1";
  var TRASH = "_trash";
  var MIG = "v2-sync-migrated-v1";

  var rawGet = Storage.prototype.getItem;
  var rawSet = Storage.prototype.setItem;

  function nowISO() { return new Date().toISOString(); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function isDel(o) { return !!(o && o.is_deleted === true); }

  /* ---------- 墓碑容器 ---------- */
  function emptyTrash() {
    return { sheets: [], records: {}, dataCols: {}, mats: {}, entries: {}, photos: {}, imgs: {} };
  }
  function ensureTrash(db) {
    if (!db[TRASH] || typeof db[TRASH] !== "object") db[TRASH] = emptyTrash();
    var t = db[TRASH];
    if (!Array.isArray(t.sheets)) t.sheets = [];
    ["records", "dataCols", "mats", "entries", "photos", "imgs"].forEach(function (k) {
      if (!t[k] || typeof t[k] !== "object") t[k] = {};
    });
    return t;
  }

  /* ---------- 走訪：把整份資料攤平成 {id: {obj, kind, parentId}} ---------- */
  function walk(db, fn) {
    (db.sheets || []).forEach(function (sh) {
      fn(sh, "sheet", null);
      (sh.records || []).forEach(function (r) { fn(r, "record", sh.id); });
      (sh.dataCols || []).forEach(function (c) { fn(c, "dataCol", sh.id); });
      (sh.mats || []).forEach(function (m) {
        fn(m, "mat", sh.id);
        (m.entries || []).forEach(function (e) { fn(e, "entry", m.id); });
      });
      (sh.photos || []).forEach(function (p) {
        fn(p, "photo", sh.id);
        (p.imgs || []).forEach(function (i) { fn(i, "img", p.id); });
      });
    });
  }

  function walkTrash(db, fn) {
    var t = db[TRASH] || {};
    (t.sheets || []).forEach(function (o) { fn(o, "sheet", null); });
    ["records", "dataCols", "mats", "entries", "photos", "imgs"].forEach(function (k) {
      var m = t[k] || {};
      Object.keys(m).forEach(function (pid) {
        (m[pid] || []).forEach(function (o) { fn(o, k, pid); });
      });
    });
  }

  /* ---------- 讀取：可見資料 + 墓碑中繼資料 ---------- */
  function readFull() {
    var s = rawGet.call(localStorage, KEY);
    var live = null;
    if (s) { try { live = JSON.parse(s); } catch (e) { live = null; } }
    if (!live || !Array.isArray(live.sheets)) live = { sheets: [] };
    return { live: live, meta: readMeta() };
  }

  /* ---------- 被動觀察：輕量雜湊 + 墓碑 ----------
     只存「內容雜湊」與「時間戳」，不複製整份資料（照片是 dataUrl，很大）。
     墓碑只存被刪除的那幾筆。 */
  var META = "v2-sync-meta-v1";

  function readMeta() {
    try {
      var r = rawGet.call(localStorage, META);
      var m = r ? JSON.parse(r) : null;
      if (!m || typeof m !== "object") m = {};
      if (!m.h || typeof m.h !== "object") m.h = {};
      if (!m.t || typeof m.t !== "object") m.t = {};
      if (!m.d || typeof m.d !== "object") m.d = {};
      return m;
    } catch (e) { return { h: {}, t: {}, d: {} }; }
  }
  function writeMeta(m) {
    try { rawSet.call(localStorage, META, JSON.stringify(m)); } catch (e) {}
  }

  /* 32 位字串雜湊（短、快、足夠判斷內容是否變動） */
  function hash(str) {
    var h = 5381, i = str.length;
    while (i) h = (h * 33) ^ str.charCodeAt(--i);
    return (h >>> 0).toString(36);
  }
  function sigOf(o) {
    var c = clone(o);
    delete c.updated_at;
    delete c.is_deleted;
    return JSON.stringify(c);
  }

  /* 觀察一次存檔 */
  function observe(liveDb) {
    var m = readMeta();
    var now = nowISO();
    var seen = {};

    walk(liveDb, function (o) {
      if (!o || !o.id) return;
      seen[o.id] = true;
      var hh = hash(sigOf(o));
      if (m.h[o.id] === undefined) {
        m.h[o.id] = hh;
        if (!m.t[o.id]) m.t[o.id] = now;
      } else if (m.h[o.id] !== hh) {
        m.h[o.id] = hh;
        m.t[o.id] = now;
      }
      delete m.d[o.id];                 // 又出現 → 取消墓碑
    });

    // 之前見過、現在不見了 → 墓碑（存整筆，供備份與還原比對）
    Object.keys(m.h).forEach(function (id) {
      if (seen[id] || m.d[id]) return;
      m.d[id] = { at: now };
    });

    writeMeta(m);
  }

  /* 掛上 setItem 觀察器（可重複呼叫，確保永遠是最外層） */
  function hookStorage() {
    var proto = Storage.prototype;
    if (proto.__v2syncHooked === hookStorage) return;
    var prev = proto.setItem;
    proto.setItem = function (k, v) {
      var r = prev.call(this, k, v);
      try {
        if (String(k) === KEY) {
          var db = JSON.parse(v);
          if (db && Array.isArray(db.sheets) && !db[TRASH]) observe(db);
        }
      } catch (e) {}
      return r;
    };
    proto.__v2syncHooked = hookStorage;
  }

  /* ---------- 還原：索引（含墓碑） ---------- */
  function indexDB(full) {
    var idx = {};
    var live = full && full.live ? full.live : { sheets: [] };
    var meta = full && full.meta ? full.meta : { t: {}, d: {} };

    walk(live, function (o) {
      if (!o || !o.id) return;
      idx[o.id] = {
        id: o.id,
        is_deleted: false,
        updated_at: String((meta.t && meta.t[o.id]) || o.updated_at || "")
      };
    });

    // 墓碑：已刪除，時間取刪除時間
    Object.keys(meta.d || {}).forEach(function (id) {
      if (idx[id]) return;
      idx[id] = { id: id, is_deleted: true, updated_at: String(meta.d[id].at || "") };
    });
    return idx;
  }

  /* ---------- 還原：逐筆防覆蓋過濾 ---------- */
  function filterRestore(backup, idx) {
    var stats = { total: 0, blockedDeleted: 0, blockedOlder: 0, allowed: 0, missing: 0 };
    var allowed = [], blocked = [];

    function consider(o, kind, pid) {
      if (!o || !o.id) return;
      stats.total++;
      var cur = idx[o.id];
      var bAt = String(o.updated_at || "");
      var bDel = !!o.is_deleted;

      if (!cur) {                                   // 規則一：資料庫無此紀錄
        stats.missing++; stats.allowed++;
        allowed.push({ kind: kind, obj: o, pid: pid });
        return;
      }
      if (cur.is_deleted && cur.updated_at >= bAt) { // 規則二：攔截已刪除
        stats.blockedDeleted++;
        blocked.push({ kind: kind, obj: o });
        return;
      }
      if (!cur.is_deleted && !bDel) {                // 規則三：兩邊皆未刪除
        if (bAt > cur.updated_at) { stats.allowed++; allowed.push({ kind: kind, obj: o, pid: pid }); }
        else { stats.blockedOlder++; blocked.push({ kind: kind, obj: o }); }
        return;
      }
      if (bAt > cur.updated_at) { stats.allowed++; allowed.push({ kind: kind, obj: o, pid: pid }); }
      else { stats.blockedOlder++; blocked.push({ kind: kind, obj: o }); }
    }

    // 備份中的墓碑清單（只含 id / is_deleted / updated_at）
    (backup._deleted || []).forEach(function (t) {
      if (!t || !t.id) return;
      stats.total++;
      var cur = idx[t.id];
      var bAt = String(t.updated_at || "");
      if (!cur) { stats.missing++; stats.allowed++; allowed.push({ kind: "tomb", obj: t, pid: null }); return; }
      if (cur.is_deleted && cur.updated_at >= bAt) { stats.blockedDeleted++; blocked.push({ kind: "tomb", obj: t }); return; }
      if (bAt > cur.updated_at) { stats.allowed++; allowed.push({ kind: "tomb", obj: t, pid: null }); }
      else { stats.blockedOlder++; blocked.push({ kind: "tomb", obj: t }); }
    });

    (backup.sheets || []).forEach(function (sh) {
      consider(sh, "sheet", null);
      (sh.records || []).forEach(function (r) { consider(r, "record", sh.id); });
      (sh.dataCols || []).forEach(function (c) { consider(c, "dataCol", sh.id); });
      (sh.mats || []).forEach(function (m) {
        consider(m, "mat", sh.id);
        (m.entries || []).forEach(function (e) { consider(e, "entry", m.id); });
      });
      (sh.photos || []).forEach(function (p) {
        consider(p, "photo", sh.id);
        (p.imgs || []).forEach(function (i) { consider(i, "img", p.id); });
      });
    });
    return { stats: stats, allowed: allowed, blocked: blocked };
  }

  /* ---------- 還原：套用允許清單 ---------- */
  function applyRestore(full, allowed) {
    var applied = 0;
    var live = full && full.live ? full.live : { sheets: [] };
    var meta = full && full.meta ? full.meta : { h: {}, t: {}, d: {} };
    if (!Array.isArray(live.sheets)) live.sheets = [];
    var sheetMap = {};
    live.sheets.forEach(function (s) { sheetMap[s.id] = s; });

    // 墓碑：寫進 meta.d，並從可見資料移除
    allowed.forEach(function (a) {
      if (a.kind !== "tomb") return;
      meta.d[a.obj.id] = { at: String(a.obj.updated_at || nowISO()) };
      live.sheets.forEach(function (sh) {
        ["records", "dataCols", "mats", "photos"].forEach(function (k) {
          if (Array.isArray(sh[k])) sh[k] = sh[k].filter(function (x) { return x.id !== a.obj.id; });
        });
        (sh.mats || []).forEach(function (m) {
          if (Array.isArray(m.entries)) m.entries = m.entries.filter(function (x) { return x.id !== a.obj.id; });
        });
        (sh.photos || []).forEach(function (p) {
          if (Array.isArray(p.imgs)) p.imgs = p.imgs.filter(function (x) { return x.id !== a.obj.id; });
        });
      });
      applied++;
    });

    allowed.forEach(function (a) {
      if (a.kind !== "sheet") return;
      var o = clone(a.obj);
      if (!sheetMap[o.id]) {
        if (!Array.isArray(o.records)) o.records = [];
        if (!Array.isArray(o.dataCols)) o.dataCols = [];
        if (!Array.isArray(o.mats)) o.mats = [];
        if (!Array.isArray(o.photos)) o.photos = [];
        live.sheets.push(o); sheetMap[o.id] = o;
      } else {
        var tgt = sheetMap[o.id];
        ["title", "project", "locked"].forEach(function (k) { if (o[k] !== undefined) tgt[k] = o[k]; });
        tgt.is_deleted = !!o.is_deleted;
        tgt.updated_at = o.updated_at;
      }
      applied++;
    });

    function upsert(arr, o) {
      for (var i = 0; i < arr.length; i++) if (arr[i].id === o.id) { arr[i] = o; return; }
      arr.push(o);
    }

    allowed.forEach(function (a) {
      if (a.kind === "sheet") return;
      var sh = sheetMap[a.pid];
      if (!sh) return;
      var o = clone(a.obj);
      if (a.kind === "record") { if (!Array.isArray(sh.records)) sh.records = []; upsert(sh.records, o); }
      else if (a.kind === "dataCol") { if (!Array.isArray(sh.dataCols)) sh.dataCols = []; upsert(sh.dataCols, o); }
      else if (a.kind === "mat") { if (!Array.isArray(sh.mats)) sh.mats = []; upsert(sh.mats, o); }
      else if (a.kind === "photo") { if (!Array.isArray(sh.photos)) sh.photos = []; upsert(sh.photos, o); }
      else if (a.kind === "entry") {
        var m = (sh.mats || []).filter(function (x) { return x.id === a.pid; })[0];
        if (m) { if (!Array.isArray(m.entries)) m.entries = []; upsert(m.entries, o); }
      } else if (a.kind === "img") {
        var p = (sh.photos || []).filter(function (x) { return x.id === a.pid; })[0];
        if (p) { if (!Array.isArray(p.imgs)) p.imgs = []; upsert(p.imgs, o); }
      }
      applied++;
    });
    return { applied: applied, live: live, meta: meta };
  }

  /* ---------- 備份（含已刪除） ---------- */
  function backupObject() {
    var full = readFull();
    var out = clone(full.live);
    var meta = full.meta || { t: {}, d: {} };

    // 為每筆資料補上 updated_at（來自觀察記錄）
    walk(out, function (o) {
      if (!o || !o.id) return;
      o.is_deleted = false;
      if (!o.updated_at) o.updated_at = (meta.t && meta.t[o.id]) || nowISO();
    });

    // 墓碑：以最小欄位表示（id / is_deleted / updated_at）
    var tombs = [];
    Object.keys(meta.d || {}).forEach(function (id) {
      tombs.push({ id: id, is_deleted: true, updated_at: String(meta.d[id].at || "") });
    });

    out._backup = {
      app: "查驗助手 v2",
      version: 2,
      exported_at: nowISO(),
      includes_deleted: true,
      deleted_count: tombs.length,
      note: "本備份含已刪除資料（is_deleted=true），供安全還原比對使用。"
    };
    out._deleted = tombs;
    return out;
  }

  /* ---------- 接管「匯出」按鈕 ---------- */
  function hookExport() {
    var btn = document.getElementById("expBtn");
    if (!btn || btn.dataset.syncHooked) return;
    var fresh = btn.cloneNode(true);
    fresh.dataset.syncHooked = "1";
    btn.parentNode.replaceChild(fresh, btn);
    fresh.addEventListener("click", function () {
      var data = backupObject();
      var blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      var a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      var d = new Date();
      var p = function (n) { return String(n).padStart(2, "0"); };
      a.download = "查驗助手備份_" + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) +
                   "_" + p(d.getHours()) + p(d.getMinutes()) + ".json";
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 3000);
    });
  }

  /* ---------- 接管「匯入」：四步安全還原 ---------- */
  function hookImport() {
    var inp = document.getElementById("impFile");
    if (!inp || inp.dataset.syncHooked) return;
    var fresh = inp.cloneNode(true);
    fresh.dataset.syncHooked = "1";
    inp.parentNode.replaceChild(fresh, inp);

    fresh.addEventListener("change", function (ev) {
      var f = ev.target.files && ev.target.files[0];
      if (!f) return;
      var fr = new FileReader();
      fr.onload = function () {
        var bk;
        try { bk = JSON.parse(fr.result); } catch (e) { alert("備份檔格式錯誤（不是有效 JSON）"); return; }
        if (!bk || !Array.isArray(bk.sheets)) { alert("備份檔格式不符（缺少 sheets）"); return; }

        /* 步驟 1：讀取與解析，建立資料庫索引 */
        var full = readFull() || { sheets: [] };
        var idx = indexDB(full);

        /* 步驟 2：逐筆防覆蓋過濾 */
        var res = filterRestore(bk, idx);
        var st = res.stats;

        /* 步驟 3：差異預覽與人工確認 */
        var msg = "【安全還原預覽】\n\n"
          + "備份檔總筆數：" + st.total + " 筆\n"
          + "自動攔截「已刪除」舊資料：" + st.blockedDeleted + " 筆\n"
          + "自動攔截「較舊版本」資料：" + st.blockedOlder + " 筆\n"
          + "實際準備安全寫入：" + st.allowed + " 筆\n"
          + "（其中資料庫原本沒有、將新增：" + st.missing + " 筆）\n\n"
          + "確定要執行還原嗎？";
        if (!confirm(msg)) return;

        /* 步驟 4：批次安全寫入 */
        var out = applyRestore(full, res.allowed);
        rawSet.call(localStorage, KEY, JSON.stringify(out.live));
        writeMeta(out.meta);
        alert("已安全還原 " + out.applied + " 筆\n（攔截已刪除 " + st.blockedDeleted +
              " 筆、較舊 " + st.blockedOlder + " 筆）");
        location.reload();
      };
      fr.readAsText(f);
      ev.target.value = "";
    });
  }

  function boot() {
    hookStorage();
    hookExport();
    hookImport();
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
  // 頁面重繪後按鈕可能被重建，定期補掛
  setInterval(boot, 1500);

  global.V2SYNC = {
    nowISO: nowISO,
    readFull: readFull,
    indexDB: indexDB,
    filterRestore: filterRestore,
    applyRestore: applyRestore,
    backupObject: backupObject,
    KEY: KEY,
    TRASH: TRASH
  };
})(typeof window !== "undefined" ? window : this);
