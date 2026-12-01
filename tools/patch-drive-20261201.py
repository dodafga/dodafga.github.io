#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""一次性修補：drive/index.html 移除舊今日查驗區塊、CSS 步驟順序改 4 步。"""
import io
import re
import sys

# ---------- drive/index.html ----------
p = 'drive/index.html'
s = io.open(p, encoding='utf-8').read()
before = len(s)

pat = re.compile(
    r'[ \t]*<!--\s*=+\s*今日查驗（人員只問一次.*?-->\s*'
    r'<div class="card" id="dailyCard">.*?\n[ \t]*</div>\s*\n',
    re.S)
s2, n1 = pat.subn(
    '    <!-- 2026-12-01：舊「今日查驗」區塊已移除；\n'
    '         「查驗紀錄表（純輸入）」改名為「今日查驗」，由 drive-layout.js 自動建立。 -->\n',
    s)
if n1 != 1:
    print('FAIL: dailyCard block matches =', n1)
    sys.exit(1)
s = s2

pat2 = re.compile(
    r"[ \t]*try\{\s*if\(window\.DailyFlow&&document\.getElementById\('dailyMount'\)\).*?\n")
s2, n2 = pat2.subn('', s)
if n2 != 1:
    print('FAIL: mountDaily matches =', n2)
    sys.exit(1)
s = s2

s = s.replace('drive-layout.css?v=20261129a', 'drive-layout.css?v=20261201a')
s = s.replace('drive-layout.js?v=20261129a', 'drive-layout.js?v=20261201a')

io.open(p, 'w', encoding='utf-8').write(s)
print('index.html', before, '->', len(s))

# ---------- assets/drive-layout.css ----------
c = 'assets/drive-layout.css'
t = io.open(c, encoding='utf-8').read()
t = t.replace(
    '手機（<1024px）：分 5 步驟（1 人員日期 → 2 照片上傳 → 3 查驗紀錄表 → 4 樁位資料表 → 5 輸入資料）',
    '手機（<1024px）：分 4 步驟（1 今日查驗 → 2 照片上傳 → 3 樁位資料表 → 4 輸入資料）')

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

# ---------- 驗證 ----------
h = io.open('drive/index.html', encoding='utf-8').read()
assert 'id="dailyCard"' not in h, 'dailyCard still present'
assert 'dailyMount' not in h, 'dailyMount still present'
assert 'drive-layout.js?v=20261201a' in h
assert 'drive-layout.css?v=20261201a' in h
print('VERIFY OK')
