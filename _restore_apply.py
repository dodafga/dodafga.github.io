# -*- coding: utf-8 -*-
import io

p = 'index.html'
s = io.open(p, encoding='utf-8').read()

def rep(a, b):
    global s
    assert s.count(a) == 1, ('NOT UNIQUE/FOUND: %r count=%d' % (a[:60], s.count(a)))
    s = s.replace(a, b)

rep('<title>查驗助手｜表單製作 · 相片歸檔 · 資料進度頁</title>',
    '<title>查驗助手｜查驗單 · 相片歸檔 · 相片表 · 資料進度頁</title>')

rep('<span class="cur" id="menuCur">表單製作</span>',
    '<span class="cur" id="menuCur">查驗單</span>')

rep('data-mode="make" class="on"', 'data-mode="form" class="on"')
rep('<span class="ic" aria-hidden="true">📝</span><span class="lbl">表單製作</span>',
    '<span class="ic" aria-hidden="true">📋</span><span class="lbl">查驗單</span>')

rep('    <button type="button" role="menuitem" data-mode="progress">',
    '    <button type="button" role="menuitem" data-mode="photo">\n'
    '      <span class="ic" aria-hidden="true">📷</span><span class="lbl">相片表</span>'
    '<span class="tick" aria-hidden="true">✓</span>\n'
    '    </button>\n'
    '    <button type="button" role="menuitem" data-mode="progress">')

rep('    make:  { src:"make/index.html",   name:"表單製作", sub:"查驗單 · 相片表 · 附件（活頁簿 Excel）三區塊整合 · 相片表可從歸檔資料挑照片 · 一鍵下載" }',
    '    form:  { src:"form/index.html",  name:"查驗單",       sub:"工程施工中請驗單 · 版面沿用 F-24-03 範本 · 附件共用欄位 · Google Drive 備份 · A4 直式" },\n'
    '    photo: { src:"photo/index.html", name:"相片表",   sub:"工程照片記錄表 · 每頁 3 張 · 照片尺寸與範本一致 · A4 直式" }')

rep('var ORDER = ["make","drive","progress"];',
    'var ORDER = ["form","drive","photo","progress"];')

s = s.replace('if(!MODES[key]) key = "make";', 'if(!MODES[key]) key = "form";')
s = s.replace('show(MODES[initial] ? initial : "make");', 'show(MODES[initial] ? initial : "form");')

io.open(p, 'w', encoding='utf-8').write(s)
print('index.html OK', len(s))

q = 'settings/index.html'
t = io.open(q, encoding='utf-8').read()
a = '<a href="../make/index.html">表單製作</a>'
b = '<a href="../form/index.html">查驗單</a>'
assert t.count(a) == 1, 'settings link not found'
io.open(q, 'w', encoding='utf-8').write(t.replace(a, b))
print('settings OK')
