#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""一次性補丁：把 /drive/ 的樁位資料核對結果移進「樁位資料」區塊，並依查驗日期核對。"""
import io, os, sys

ROOT = sys.argv[1] if len(sys.argv) > 1 else "."

def rd(p):
    with io.open(os.path.join(ROOT, p), encoding="utf-8") as f:
        return f.read()

def wr(p, s):
    with io.open(os.path.join(ROOT, p), "w", encoding="utf-8", newline="") as f:
        f.write(s)

def rep(s, old, new, label):
    n = s.count(old)
    if n != 1:
        raise SystemExit("FAIL %s: found %d occurrences" % (label, n))
    return s.replace(old, new, 1)

# ---------------- check-input.js ----------------
p = "assets/check-input.js"
s = rd(p)

s = rep(s,
    "結果直接顯示在下方。',",
    "結果顯示在下方「樁位資料」區塊內。',",
    "lead")

s = rep(s,
    "      '  <div class=\"ci-auto\" id=\"ciAuto\"></div>',\n",
    "",
    "remove-ciAuto")

s = rep(s,
    "      '    ② <b>自動核對</b>：列出「有查驗、但樁位資料還沒有記錄」的樁號，以及「有樁位資料、但還沒有查驗」的樁號。',",
    "      '    ② <b>自動核對</b>：依查驗日期列出「有查驗、但樁位資料還沒有記錄」的樁號，以及「有樁位資料、但查驗資料還沒齊全」的樁號；<b>結果顯示在「樁位資料」區塊內</b>。',",
    "note2")

OLD_RECON = """    /* 自動核對（不需按鈕，任何變動就重算） */
    function autoReconcile() {
      var box = $('ciAuto');
      if (!box) return;
      var r = reconcile('');

      if (!r.total) {
        box.className = 'ci-auto';
        box.innerHTML = '<div class="ca-h">樁位資料核對</div>' +
          '<div class="ca-none">尚無查驗紀錄，還無法核對。</div>';
        return;
      }

      var html = '<div class="ca-h">樁位資料核對　<span class="ca-sub">自動檢核</span></div>';

      if (r.noPile.length) {
        box.className = 'ci-auto bad';
        html += '<div class="ca-line bad">✗ 還有 <b>' + r.noPile.length + '</b> 支查驗還沒有樁位資料紀錄</div>';
        html += '<div class="ca-chips">' +
          r.noPile.map(function (x) { return '<span class="ca-chip">' + esc(x) + '</span>'; }).join('') +
          '</div>';
        html += '<div class="ca-tip">到「樁位資料表」補齊這幾支樁，或確認樁號是否輸入錯誤。</div>';
      } else {
        box.className = 'ci-auto ok';
        html += '<div class="ca-line ok">✓ 全部 ' + r.total + ' 筆查驗都有對應的樁位資料</div>';
      }

      if (r.noCheck.length) {
        html += '<div class="ca-line warn">○ 另有 <b>' + r.noCheck.length + '</b> 支樁有樁位資料、但還沒有查驗紀錄</div>';
        html += '<div class="ca-chips">' +
          r.noCheck.map(function (x) { return '<span class="ca-chip warn">' + esc(x) + '</span>'; }).join('') +
          '</div>';
      }

      html += '<div class="ca-foot">查驗紀錄 <b>' + r.total + '</b> 筆　·　樁位資料 <b>' + r.pileCount + '</b> 筆</div>';
      box.innerHTML = html;
    }
"""

NEW_RECON = """    /* 核對結果一律顯示在「樁位資料」區塊內，不顯示在別的地方 */
    function ensureReconHost() {
      var host = $('pmRecon');
      if (host) return host;
      var pile = $('pileCard');
      if (!pile) return null;
      host = document.createElement('div');
      host.id = 'pmRecon';
      host.className = 'ci-auto';
      var mountEl = $('pmMount');
      if (mountEl && mountEl.parentNode === pile) {
        pile.insertBefore(host, mountEl.nextSibling);
      } else {
        pile.appendChild(host);
      }
      return host;
    }

    /* 核對依「查驗日期」：優先用今日查驗的日期，其次用樁位資料的日期 */
    function reconDate() {
      var d = ($('ciDate') && $('ciDate').value) || ($('pmDate') && $('pmDate').value) || '';
      return normDate(d || todayISO());
    }

    /* 自動核對（不需按鈕，任何變動就重算） */
    function autoReconcile() {
      var box = ensureReconHost();
      if (!box) return;
      var date = reconDate();
      var r = reconcile(date);

      if (!r.total && !r.pileCount) {
        box.className = 'ci-auto';
        box.innerHTML = '<div class="ca-h">樁位資料核對　<span class="ca-sub">' + esc(isoToSlash(date)) + '</span></div>' +
          '<div class="ca-none">' + esc(isoToSlash(date)) + ' 尚無查驗紀錄與樁位資料。</div>';
        return;
      }

      var html = '<div class="ca-h">樁位資料核對　<span class="ca-sub">' + esc(isoToSlash(date)) + '　自動檢核</span></div>';

      if (r.noPile.length) {
        box.className = 'ci-auto bad';
        html += '<div class="ca-line bad">✗ 當日還有 <b>' + r.noPile.length + '</b> 支查驗還沒有樁位資料紀錄</div>';
        html += '<div class="ca-chips">' +
          r.noPile.map(function (x) { return '<span class="ca-chip">' + esc(x) + '</span>'; }).join('') +
          '</div>';
        html += '<div class="ca-tip">到「樁位資料表」補齊這幾支樁，或確認樁號是否輸入錯誤。</div>';
      } else if (r.total) {
        box.className = 'ci-auto ok';
        html += '<div class="ca-line ok">✓ 當日 ' + r.total + ' 筆查驗都有對應的樁位資料</div>';
      } else {
        box.className = 'ci-auto';
      }

      if (r.noCheck.length) {
        html += '<div class="ca-line warn">○ 當日另有 <b>' + r.noCheck.length + '</b> 支樁的查驗資料還沒齊全（有樁位資料、尚無查驗紀錄）</div>';
        html += '<div class="ca-chips">' +
          r.noCheck.map(function (x) { return '<span class="ca-chip warn">' + esc(x) + '</span>'; }).join('') +
          '</div>';
      }

      html += '<div class="ca-foot">' + esc(isoToSlash(date)) + '　查驗紀錄 <b>' + r.total + '</b> 筆　·　樁位資料 <b>' + r.pileCount + '</b> 筆</div>';
      box.innerHTML = html;
    }
"""
s = rep(s, OLD_RECON, NEW_RECON, "autoReconcile")

OLD_VIS = """    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) autoReconcile();
    });

    render();
"""
NEW_VIS = """    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) autoReconcile();
    });

    /* 樁位資料區塊自己的日期一改，核對結果就跟著換日 */
    function watchPmDate() {
      var d = $('pmDate');
      if (!d || d.__ciWatched) return;
      d.__ciWatched = 1;
      d.addEventListener('change', autoReconcile);
      d.addEventListener('input', autoReconcile);
    }
    watchPmDate();
    setTimeout(watchPmDate, 600);
    setTimeout(watchPmDate, 2000);

    /* 樁位資料在同一頁被新增／刪除時不會觸發 storage 事件，因此輕量輪詢重算 */
    var lastSig = '';
    function sig() {
      try {
        var pm = readPM(), ci = rows();
        return pm.length + '|' + ci.length + '|' + (($('pmDate') && $('pmDate').value) || '') + '|' + (($('ciDate') && $('ciDate').value) || '');
      } catch (e) { return ''; }
    }
    setInterval(function () {
      if (document.hidden) return;
      var s = sig();
      if (s !== lastSig) { lastSig = s; autoReconcile(); }
    }, 1500);

    render();
"""
s = rep(s, OLD_VIS, NEW_VIS, "watchPmDate")
wr(p, s)

# ---------------- drive-layout.js ----------------
p = "assets/drive-layout.js"
s = rd(p)
s = rep(s, "check-input.js?v=20261201g", "check-input.js?v=20261201h", "ci-ver")
wr(p, s)

# ---------------- drive/index.html ----------------
p = "drive/index.html"
s = rd(p)
s = rep(s, "drive-layout.js?v=20261201c", "drive-layout.js?v=20261201d", "dl-ver")
wr(p, s)

print("PATCH OK")
