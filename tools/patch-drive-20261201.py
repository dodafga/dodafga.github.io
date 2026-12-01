#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""\u4e00\u6b21\u6027\u4fee\u88dc\uff1adrive/index.html \u79fb\u9664\u820a\u4eca\u65e5\u67e5\u9a57\u5340\u584a\u3001CSS \u6b65\u9a5f\u9806\u5e8f\u6539 4 \u6b65\u3002
   \u4f7f\u7528\u7cbe\u78ba\u5b57\u4e32\u6bd4\u5c0d\uff08\u4e0d\u7528 regex\uff09\uff0c\u907f\u514d\u8aa4\u522a\u5de2\u72c0 </div>\u3002"""
import io
import sys

OLD_BLOCK = (
    '    <!-- ============ \u4eca\u65e5\u67e5\u9a57\uff08\u4eba\u54e1\u53ea\u554f\u4e00\u6b21 \u2192 \u9010\u6a01 \u2192 \u5b8c\u6210\uff09 ============ -->\n'
    '    <div class="card" id="dailyCard">\n'
    '      <div class="cardhd">\n'
    '        <h2>\u4eca\u65e5\u67e5\u9a57</h2>\n'
    '        <span class="hintx">\u4eba\u54e1\u554f\u4e00\u6b21\u5c31\u56fa\u5b9a</span>\n'
    '      </div>\n'
    '      <div id="dailyMount"></div>\n'
    '    </div>\n'
    '\n'
)
NEW_BLOCK = (
    '    <!-- 2026-12-01\uff1a\u820a\u300c\u4eca\u65e5\u67e5\u9a57\u300d\u5340\u584a\u5df2\u79fb\u9664\uff1b\n'
    '         \u300c\u67e5\u9a57\u7d00\u9304\u8868\uff08\u7d14\u8f38\u5165\uff09\u300d\u6539\u540d\u70ba\u300c\u4eca\u65e5\u67e5\u9a57\u300d\uff0c\u7531 drive-layout.js \u81ea\u52d5\u5efa\u7acb\u3002 -->\n'
    '\n'
)

OLD_MOUNT = (
    "    try{ if(window.DailyFlow&&document.getElementById('dailyMount')) "
    "window.DailyFlow.mountDaily(document.getElementById('dailyMount')); }"
    "catch(e){ console.error('[daily]',e); }\n"
)

p = 'drive/index.html'
s = io.open(p, encoding='utf-8').read()
before = len(s)

if OLD_BLOCK not in s:
    print('FAIL: OLD_BLOCK not found')
    sys.exit(1)
s = s.replace(OLD_BLOCK, NEW_BLOCK, 1)

if OLD_MOUNT not in s:
    print('FAIL: OLD_MOUNT not found')
    sys.exit(1)
s = s.replace(OLD_MOUNT, '', 1)

s = s.replace('drive-layout.css?v=20261129a', 'drive-layout.css?v=20261201a')
s = s.replace('drive-layout.js?v=20261129a', 'drive-layout.js?v=20261201a')

io.open(p, 'w', encoding='utf-8').write(s)
print('index.html', before, '->', len(s))

c = 'assets/drive-layout.css'
t = io.open(c, encoding='utf-8').read()
t = t.replace(
    '\u624b\u6a5f\uff08<1024px\uff09\uff1a\u5206 5 \u6b65\u9a5f\uff081 \u4eba\u54e1\u65e5\u671f \u2192 2 \u7167\u7247\u4e0a\u50b3 \u2192 3 \u67e5\u9a57\u7d00\u9304\u8868 \u2192 4 \u6a01\u4f4d\u8cc7\u6599\u8868 \u2192 5 \u8f38\u5165\u8cc7\u6599\uff09',
    '\u624b\u6a5f\uff08<1024px\uff09\uff1a\u5206 4 \u6b65\u9a5f\uff081 \u4eca\u65e5\u67e5\u9a57 \u2192 2 \u7167\u7247\u4e0a\u50b3 \u2192 3 \u6a01\u4f4d\u8cc7\u6599\u8868 \u2192 4 \u8f38\u5165\u8cc7\u6599\uff09')

old_order = (
    'main.dl-desktop > .dl-s1{order:1}\n'
    'main.dl-desktop > .dl-s3{order:2}\n'
    'main.dl-desktop > .dl-s3b{order:3}\n'
    'main.dl-desktop > .dl-s2{order:4}\n'
    'main.dl-desktop > .dl-s5{order:5}\n'
    'main.dl-desktop > .dl-s4{order:6}\n'
    'main.dl-desktop > .dl-s4b{order:7}\n'
    'main.dl-desktop > .dl-s4c{order:8;grid-column:1 / -1}\n'
    'main.dl-desktop > .dl-extra{order:9;grid-column:1 / -1}')
new_order = (
    'main.dl-desktop > .dl-s2{order:1}\n'
    'main.dl-desktop > .dl-s3{order:2}\n'
    'main.dl-desktop > .dl-s3b{order:3}\n'
    'main.dl-desktop > .dl-s5{order:4}\n'
    'main.dl-desktop > .dl-s4{order:5}\n'
    'main.dl-desktop > .dl-s4b{order:6}\n'
    'main.dl-desktop > .dl-s4c{order:7;grid-column:1 / -1}\n'
    'main.dl-desktop > .dl-extra{order:8;grid-column:1 / -1}')
if old_order not in t:
    print('FAIL: css order block not found')
    sys.exit(1)
t = t.replace(old_order, new_order)
io.open(c, 'w', encoding='utf-8').write(t)
print('css ok')

h = io.open('drive/index.html', encoding='utf-8').read()
assert 'id="dailyCard"' not in h, 'dailyCard still present'
assert 'dailyMount' not in h, 'dailyMount still present'
assert 'drive-layout.js?v=20261201a' in h
assert 'drive-layout.css?v=20261201a' in h
# \u7d50\u69cb\u6aa2\u67e5\uff1a\u5361\u7247\u6578\u91cf\u4e0d\u8b8a
print('card count:', h.count('class="card"'))
print('VERIFY OK')
