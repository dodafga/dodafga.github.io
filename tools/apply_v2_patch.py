# 從 f7f5dfa 的 v2 還原並套用本次改動（可重複執行、可驗證）
import os, sys

ROOT = sys.argv[1] if len(sys.argv) > 1 else 'v2'

def rd(f):
    return open(os.path.join(ROOT, f), encoding='utf-8').read()

def wr(f, s):
    open(os.path.join(ROOT, f), 'w', encoding='utf-8').write(s)

def rep(s, a, b, n=1, tag=''):
    c = s.count(a)
    assert c == n, ('COUNT', tag, c, 'EXPECT', n, repr(a[:80]))
    return s.replace(a, b)

# ================= app.js =================
s = rd('app.js')

# A) 第二層：每筆紀錄的 📷 拍照小按鈕
s = rep(s,
    '+(a3.sup?\'<span class="rec-meta">監造：\'+d(a3.sup)+"</span>":"")+"</div>",',
    ('+(a3.sup?\'<span class="rec-meta">監造：\'+d(a3.sup)+"</span>":"")'
     '+\'<div class="spacer"></div>'
     '<button type="button" class="rec-cam" data-act="rec-cam" data-rid="\'+d(a3.id)+\'" '
     'title="拍照並歸檔到本筆編號">📷</button></div>\','),
    tag='A')

# B) 查驗紀錄表：鎖定時也顯示操作欄與刪除鍵
s = rep(s, '(a2?"":\'<th class="c" style="width:56px">操作</th>\')',
           '\'<th class="c" style="width:56px">操作</th>\'', tag='B1')
s = rep(s, '(a2?5:6)', '6', tag='B2')
s = rep(s, '"</td>",a2||(e3+=', '"</td>",e3+=', tag='B3')
s = rep(s, '</button></td>\'),e3+="</tr>"', '</button></td>\',e3+="</tr>"', tag='B4')

# C) 第一層鎖定時隱藏
s = rep(s,
    'e3+=\'<div class="subcard"><div class="subcard-h"><div class="subcard-t">查驗資料表 · 第一層</div>',
    'e3+=\'<div class="subcard\'+(a2?" locked-hide":"")+\'"><div class="subcard-h"><div class="subcard-t">查驗資料表 · 第一層</div>',
    tag='C')

# D) 「📷 拍照」點擊處理
anchor = ('if(i2==="goto-cam")return c2&&(x.activeId=c2.id),x.page="cam",y(),'
          'void(window.CAM?window.CAM.enter(c2?c2.id:null).then(function(){E(),'
          'window.scrollTo({top:0,behavior:"smooth"})}):E());')
add = ('if(i2==="rec-cam"){var RCAM=d2.getAttribute("data-rid");c2&&(x.activeId=c2.id);x.page="cam";y();'
       'if(!window.CAM||!window.CAM.enterRecord){E();return}'
       'return void window.CAM.enterRecord(c2?c2.id:null,RCAM).then(function(){E(),'
       'window.scrollTo({top:0,behavior:"smooth"});'
       'var RN=window.CAM.state?window.CAM.state().recNo:"";'
       'r("📷 拍照將歸檔到 "+(RN||"本紀錄")+" 的資料夾")});}')
s = rep(s, anchor, add + anchor, tag='D')
wr('app.js', s)

# ================= app.css =================
c = rd('app.css')
if '.rec-cam{' not in c:
    c += '''
/* ===== 2026-12-08：紀錄表「📷 拍照」小鍵、第一層鎖定隱藏 ===== */
.locked-hide{display:none!important}
.rec-cam{
  flex:0 0 auto;margin-left:8px;padding:2px 8px;font-size:12px;line-height:1.5;
  border:1px solid var(--line,#d9dee6);border-radius:6px;background:#fff;
  color:#5b6472;cursor:pointer;font-family:inherit;opacity:.85
}
.rec-cam:hover{opacity:1;border-color:#0b66d6;color:#0b66d6;background:#f3f8ff}
.rec-cam:active{transform:translateY(1px)}
@media (max-width:520px){
  .rec-cam{padding:1px 6px;font-size:11px;margin-left:6px}
}
'''
    wr('app.css', c)

# ================= index.html =================
h = rd('index.html')
h = h.replace('20261208a', '20261208b')
wr('index.html', h)

# ================= cam.js =================
m = rd('cam.js')
m = rep(m, '''  var S = {
    sheetId: null,
    date: "",''', '''  var S = {
    sheetId: null,
    recId: null,           /* 指定紀錄：拍照直接歸檔到該筆編號的資料夾 */
    recNo: "",
    date: "",''', tag='cam-S')

m = rep(m, '''  function folderNo(sh) {
    if (!sh) return "未命名";''', '''  function targetNo(sh) {
    if (S.recNo) return S.recNo;
    return folderNo(sh);
  }
  function folderNo(sh) {
    if (!sh) return "未命名";''', tag='cam-targetNo')

m = rep(m, '''    if (f) f.textContent = "\U0001F4C1 " + folderNo(sh);
    if (dy) dy.textContent = dotDate(S.date) + " · 查驗助手/V2/" + S.date + "/";''',
'''    if (f) f.textContent = "\U0001F4C1 " + targetNo(sh);
    if (dy) dy.textContent = dotDate(S.date) + " · 查驗助手/V2/" + targetNo(sh) + "/" + S.date + "/";''',
    tag='cam-overlay')

m = rep(m, '''    h += '<div class="cam-path">歸檔路徑：<b>查驗助手</b> / <b>V2</b> / <b>' + esc(S.date) + '</b> /</div>';''',
'''    h += '<div class="cam-path">歸檔路徑：<b>查驗助手</b> / <b>V2</b> / <b>' + esc(targetNo(sh)) + '</b> / <b>' + esc(S.date) + '</b> /</div>';''',
    tag='cam-path')

m = rep(m, '''      '<span class="cam-big-s">' + esc(folderNo(sh)) + ' · ' + esc(dotDate(S.date)) + ' · 4:3 · 1～5 倍變焦</span></button>';''',
'''      '<span class="cam-big-s">' + esc(targetNo(sh)) + ' · ' + esc(dotDate(S.date)) + ' · 4:3 · 1～5 倍變焦</span></button>';''',
    tag='cam-big')

m = rep(m, '''    var date = S.date || todayISO();
    var no = folderNo(sh);''', '''    var date = S.date || todayISO();
    var no = targetNo(sh);
    var recNo = S.recNo || "";''', tag='cam-commit')

m = rep(m, '''        var rec = {
          id: uid(), sheetId: sh.id, sheetNo: no, date: date,
          name: name, path: "查驗助手/V2/" + date + "/" + name,''',
'''        var rec = {
          id: uid(), sheetId: sh.id, sheetNo: no, recNo: recNo,
          recId: S.recId || "", date: date,
          name: name, path: "查驗助手/V2/" + no + "/" + date + "/" + name,''', tag='cam-rec')

m = rep(m, '''        ? window.V2DRIVE.uploadMany(recs).then(function (n) {
            if (n > 0) toast("\u2601 已上傳 " + n + " 張到 Google Drive（查驗助手/V2/" + date + "）");''',
'''        ? window.V2DRIVE.uploadMany(recs, no).then(function (n) {
            if (n > 0) toast("\u2601 已上傳 " + n + " 張到 Google Drive（查驗助手/V2/" + no + "/" + date + "）");''',
    tag='cam-drive')

m = rep(m, '''    enter: function (sheetId) {
      var d = db();
      S.sheetId = sheetId || d.activeId || (d.sheets[0] && d.sheets[0].id) || null;
      S.date = todayISO();''',
'''    enter: function (sheetId) {
      var d = db();
      S.sheetId = sheetId || d.activeId || (d.sheets[0] && d.sheets[0].id) || null;
      S.recId = null;
      S.recNo = "";
      S.date = todayISO();''', tag='cam-enter')

# 插入 enterRecord（放在 enter 之後）
marker = '''        .catch(function (e) { S.photos = []; });
    },'''
assert m.count(marker) >= 1
enter_rec = '''        .catch(function (e) { S.photos = []; });
    },
    /* 由紀錄表的「📷 拍照」進入：直接歸檔到該筆編號的資料夾 */
    enterRecord: function (sheetId, recId) {
      var d = db();
      S.sheetId = sheetId || d.activeId || null;
      var sh = sheetById(S.sheetId);
      var rec = null;
      if (sh) {
        var rs = sh.records || [];
        for (var i = 0; i < rs.length; i++) if (rs[i].id === recId) { rec = rs[i]; break; }
      }
      S.recId = rec ? rec.id : null;
      S.recNo = rec ? String(rec.no || "").trim() : "";
      S.date = (rec && rec.date) ? rec.date : todayISO();
      S.staging = [];
      S.view = "cam";
      return openDB().then(function () { return dbAll(); })
        .then(function (rows) { S.photos = rows || []; })
        .catch(function (e) { S.photos = []; });
    },'''
m = m.replace(marker, enter_rec, 1)
wr('cam.js', m)

# ================= drive.js =================
d = rd('drive.js')
start = d.find('  /* 上傳一張；')
end = d.find('  global.V2DRIVE = {')
assert start > 0 and end > start, (start, end)
new = '''  /* 上傳一張；rec = { date, name, dataUrl, sheetNo }
   * 路徑：查驗助手 / V2 / [編號] / 日期 / 檔名.jpg
   * 用 Drive 原生巢狀建夾（ensureNamedFolder），不用字串拼路徑，
   * 避免出現名稱含 "/" 的資料夾。 */
  function uploadOne(rec, folderNo) {
    var P = mod();
    if (!P || !rec || !rec.dataUrl) return Promise.resolve(null);
    var no = String(folderNo || rec.sheetNo || "").trim();
    var date = rec.date || "";
    return connect().then(function () {
      return P.ensureNamedFolder(V2_FOLDER, APP_ROOT_ID).then(function (v2Id) {
        var p = no ? P.ensureNamedFolder(no, v2Id) : Promise.resolve(v2Id);
        return p.then(function (noId) {
          return P.ensureNamedFolder(date || "_no-date", noId).then(function (dayId) {
            var meta = { name: rec.name || (rec.id + ".jpg"), parents: [dayId] };
            var form = new FormData();
            form.append("metadata", new Blob([JSON.stringify(meta)], { type: "application/json" }));
            form.append("file", dataUrlToBlob(rec.dataUrl), meta.name);
            return P.uploadMultipart(form, "id,name,webViewLink,size").then(function (j) {
              return {
                id: j.id, name: j.name,
                webViewLink: j.webViewLink || ("https://drive.google.com/file/d/" + j.id + "/view"),
                path: "查驗助手/V2/" + (no ? no + "/" : "") + date + "/" + j.name
              };
            });
          });
        });
      });
    });
  }

  /* 循序上傳，避免手機記憶體爆掉 */
  function uploadMany(recs, folderNo) {
    var arr = (recs || []).slice();
    if (!arr.length) return Promise.resolve(0);
    var done = 0;
    return arr.reduce(function (p, rec) {
      return p.then(function () {
        return uploadOne(rec, folderNo).then(function (r) { if (r) done++; }).catch(function () {});
      });
    }, Promise.resolve()).then(function () { return done; });
  }

'''
d = d[:start] + new + d[end:]
d = d.replace(''' * 路徑規則（2026-12-07 起）：
 *   查驗助手 / V2 / <日期 YYYY-MM-DD> / <檔名>.jpg''',
''' * 路徑規則（2026-12-08 起）：
 *   查驗助手 / V2 / <紀錄表編號> / <日期 YYYY-MM-DD> / <檔名>.jpg
 *   例：查驗助手 / V2 / PL4-5 / 2026-12-08 / PL4-5_20261208_01.jpg
 *   （未指定編號時退回 查驗助手 / V2 / <日期> / <檔名>.jpg）''')
wr('drive.js', d)

print('PATCH OK')
