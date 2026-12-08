#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""V2 查驗單：申請日期可手動指定（預設 查驗日期-1）
可重複執行；每個替換都要求唯一命中，否則中止。
"""
import sys, os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
V2 = os.path.join(ROOT, "v2")


def load(name):
    with open(os.path.join(V2, name), encoding="utf-8") as f:
        return f.read()


def save(name, s):
    with open(os.path.join(V2, name), "w", encoding="utf-8") as f:
        f.write(s)


def rep(s, old, new, label):
    n = s.count(old)
    if n != 1:
        print("FAIL %s count=%d" % (label, n))
        sys.exit(1)
    print("OK %s" % label)
    return s.replace(old, new)


# ---------- app.js ----------
s = load("app.js")

if '"date","insp","sup","no","applyDate"' not in s:
    s = rep(s, '["date","insp","sup","no"].forEach',
            '["date","insp","sup","no","applyDate"].forEach', "migrate")

if 'data-act="form-apply"' not in s:
    s = rep(
        s,
        't3+="</select></label>",t3+="</div></div>"',
        't3+="</select></label>",'
        't3+=\'<label class="proj-fld" style="max-width:320px"><span>申請日期（預設 查驗日期-1）</span>'
        '<input class="cell-input" type="date" data-act="form-apply" value="\'+d(e3&&e3.applyDate?e3.applyDate:"")+\'"></label>\','
        't3+=\'<button type="button" class="btn ghost sm" data-act="form-apply-reset" '
        'title="清除後自動用查驗日期-1">回復預設</button>\','
        't3+="</div></div>"',
        "form-apply-field")

if "a3.applyDate?c(a3.applyDate):cprev(a3.date)" not in s:
    s = rep(s, "d(cprev(a3.date))",
            "d(a3.applyDate?c(a3.applyDate):cprev(a3.date))", "preview")

if 's2==="form-apply"' not in s:
    s = rep(
        s,
        'if(s2==="info-kw"){',
        'if(s2==="form-apply"){var fsA=L(x.formSheetId),'
        'frA=fsA&&fsA.records.filter(function(t4){return t4.id===x.formRecordId})[0];'
        'if(frA){frA.applyDate=e2.value,y(),E()}return}'
        'if(s2==="info-kw"){',
        "input-handler")

if 'i2==="form-apply-reset"' not in s:
    s = rep(
        s,
        'if(i2==="rec-cam"){var RCAM=',
        'if(i2==="form-apply-reset"){var fsB=L(x.formSheetId),'
        'frB=fsB&&fsB.records.filter(function(t4){return t4.id===x.formRecordId})[0];'
        'if(frB){frB.applyDate="",y(),E(),r("申請日期已回復預設（查驗日期-1）")}return}'
        'if(i2==="rec-cam"){var RCAM=',
        "click-handler")

save("app.js", s)

# ---------- tplgen.js ----------
t = load("tplgen.js")
if "var applyDate = (rec && rec.applyDate)" not in t:
    t = rep(
        t,
        "    var applyTw = fmtTwDateMinus1(visitDate);",
        '    var applyDate = (rec && rec.applyDate) || "";\n'
        "    var applyTw = applyDate ? fmtTwDate(applyDate) : fmtTwDateMinus1(visitDate);",
        "tplgen-apply")
save("tplgen.js", t)

# ---------- index.html ----------
h = load("index.html")
h2 = h.replace("tplgen.js?v=20261204n", "tplgen.js?v=20261208e")
h2 = h2.replace("app.js?v=20261208d", "app.js?v=20261208e")
if h2 != h:
    print("OK index-version")
    save("index.html", h2)
else:
    print("SKIP index-version (already)")

print("DONE")
