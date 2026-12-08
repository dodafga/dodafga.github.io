# -*- coding: utf-8 -*-
"""V2 查驗單輸出改造
1. 表頭契約內容 -> 契約項次 + 契約內容
2. 查驗位置 = 該日各編號；施工項目及單元位置 = (項次，內容 \n 編號1、編號2)
3. 查驗日期 = 紀錄日期；申請日期 = 紀錄日期-1
"""
import io, os, re, sys

BASE = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "v2")
def rd(p):
    with io.open(os.path.join(BASE, p), encoding="utf-8") as f:
        return f.read()
def wr(p, s):
    with io.open(os.path.join(BASE, p), "w", encoding="utf-8") as f:
        f.write(s)

fails = []

def rep(s, old, new, n=1, tag=""):
    c = s.count(old)
    if c != n:
        fails.append("%s: expected %d got %d | %s" % (tag, n, c, old[:70]))
        return s
    return s.replace(old, new)

# ============================================================
# app.js
# ============================================================
a = rd("app.js")

# --- 1) 資料遷移：新增 contractNo / contractText ---
old = ('typeof t2.project.contract!="string"&&(t2.project.contract='
       't2.project.contract==null?"":String(t2.project.contract)),')
new = (old +
       'typeof t2.project.contractNo!="string"&&(t2.project.contractNo='
       't2.project.contract==null?"":String(t2.project.contract)),'
       'typeof t2.project.contractText!="string"&&(t2.project.contractText='
       't2.project.contractText==null?"":String(t2.project.contractText)),')
a = rep(a, old, new, 1, "migrate")

# --- 2) 表頭列：4 欄 -> 5 欄 ---
a = rep(a, '<div class="proj-row p4">', '<div class="proj-row p5">', 2, "p4->p5")

# --- 3) 編輯模式：對應契約 -> 契約項次 + 契約內容 ---
old = ('e3+=\'<label class="proj-fld"><span>對應契約</span>'
       '<input class="cell-input" data-act="proj-contract" '
       'value="\'+d(t3.project.contract)+\'" placeholder="例：壹.二.43"></label>\'')
new = ('e3+=\'<label class="proj-fld"><span>契約項次</span>'
       '<input class="cell-input" data-act="proj-contractNo" '
       'value="\'+d(t3.project.contractNo)+\'" placeholder="例：壹.二.43"></label>\','
       'e3+=\'<label class="proj-fld"><span>契約內容</span>'
       '<input class="cell-input" data-act="proj-contractText" '
       'value="\'+d(t3.project.contractText)+\'" '
       'placeholder="例：預壘樁（280kgf/cm2，直徑60cm）"></label>\'')
a = rep(a, old, new, 1, "edit-field")

# --- 4) 鎖定模式表頭顯示 ---
old = ('e3+=\'<div class="proj-fld"><span>對應契約</span><div class="std-cell">\'+'
       '(d(t3.project.contract)||\'<span class="muted-sm">—</span>\')+"</div></div>"')
new = ('e3+=\'<div class="proj-fld"><span>契約項次</span><div class="std-cell">\'+'
       '(d(t3.project.contractNo)||\'<span class="muted-sm">—</span>\')+"</div></div>",'
       'e3+=\'<div class="proj-fld"><span>契約內容</span><div class="std-cell">\'+'
       '(d(t3.project.contractText)||\'<span class="muted-sm">—</span>\')+"</div></div>"')
a = rep(a, old, new, 1, "locked-field")

# --- 5) 查驗資訊 明細 ---
old = ('e3+=\'<div class="proj-fld"><span>對應契約</span><div class="std-cell">\'+'
       '(d(i2.project.contract)||"—")+"</div></div>"')
new = ('e3+=\'<div class="proj-fld"><span>契約項次</span><div class="std-cell">\'+'
       '(d(i2.project.contractNo)||"—")+"</div></div>",'
       'e3+=\'<div class="proj-fld"><span>契約內容</span><div class="std-cell">\'+'
       '(d(i2.project.contractText)||"—")+"</div></div>"')
a = rep(a, old, new, 1, "info-detail")

# --- 6) 查驗資訊 表格表頭 ---
a = rep(a, '<th style="width:100px">對應契約</th>',
           '<th style="width:100px">契約項次</th>', 1, "info-th")

# --- 7) 查驗資訊 表格內容 ---
a = rep(a, 'a2+="<td>"+(d(t3.sh.project.contract)||\'<span class="muted-sm">—</span>\')+"</td>"',
           'a2+="<td>"+(d(t3.sh.project.contractNo)||\'<span class="muted-sm">—</span>\')+"</td>"',
           1, "info-td")

# --- 8) 查詢關鍵字比對 ---
a = rep(a, '[a3.no,t3.project.item,t3.project.name,t3.project.contract,a3.insp,a3.sup,t3.title]',
           '[a3.no,t3.project.item,t3.project.name,t3.project.contractNo,t3.project.contractText,a3.insp,a3.sup,t3.title]',
           1, "search-kw")

# --- 9) 輸入處理 ---
a = rep(a, 'if(s2==="proj-contract")return l2.project.contract=e2.value,void y();',
           'if(s2==="proj-contractNo")return l2.project.contractNo=e2.value,void y();'
           'if(s2==="proj-contractText")return l2.project.contractText=e2.value,void y();',
           1, "input-handler")

# --- 10) 新增「前一日」日期格式器 ---
cfunc = ('function c(t2){var a2=/^(\\d{4})-(\\d{2})-(\\d{2})$/.exec(String(t2||"").trim());'
         'return a2?+a2[1]-1911+"年"+ +a2[2]+"月"+ +a2[3]+"日":String(t2||"")}')
if a.count(cfunc) != 1:
    fails.append("cfunccount %d" % a.count(cfunc))
else:
    a = a.replace(cfunc, cfunc +
        'function cprev(t2){var a2=/^(\\d{4})-(\\d{2})-(\\d{2})$/.exec(String(t2||"").trim());'
        'if(!a2)return"";var d2=new Date(+a2[1],+a2[2]-1,+a2[3]);d2.setDate(d2.getDate()-1);'
        'return d2.getFullYear()-1911+"年"+(d2.getMonth()+1)+"月"+d2.getDate()+"日"}')

# --- 11) 查驗單預覽：二、施工項目及單元位置 ---
old = 'e4+=\'<div class="dp-line dp-ind">(一) \'+d(t4.project.item||"")+"</div>"'
new = ('e4+=\'<div class="dp-line dp-ind">(一) \'+d(((t4.project.contractNo||"")'
       '+(t4.project.contractText?"，"+t4.project.contractText:""))) +"</div>",'
       'e4+=\'<div class="dp-line dp-ind">\''
       '+d((t4.records||[]).filter(function(r){return r.date&&r.date===a3.date})'
       '.map(function(r){return r.no}).filter(function(v){return v}).join("、"))+"</div>"')
a = rep(a, old, new, 1, "prev-items")

# --- 12) 四、(一) 查驗位置 ---
old = 'e4+=\'<div class="dp-line dp-ind">(一) 查驗位置: \'+d(t4.project.contract||"")+"</div>"'
new = ('e4+=\'<div class="dp-line dp-ind">(一) 查驗位置: \''
       '+d((t4.records||[]).filter(function(r){return r.date&&r.date===a3.date})'
       '.map(function(r){return r.no}).filter(function(v){return v}).join("、"))+"</div>"')
a = rep(a, old, new, 1, "prev-loc")

# --- 13) 四、(二) 查驗內容 ---
old = 'e4+=\'<div class="dp-line dp-ind">(二) 查驗內容:\'+d(t4.project.item||"")+"</div>"'
new = 'e4+=\'<div class="dp-line dp-ind">(二) 查驗內容:\'+d(t4.project.contractText||"")+"</div>"'
a = rep(a, old, new, 1, "prev-content")

# --- 14) 申請日期 = 日期-1 ---
old = 'e4+=\'<div class="dp-line dp-right">申請日期： \'+d(c(a3.date))+"</div>"'
new = 'e4+=\'<div class="dp-line dp-right">申請日期： \'+d(cprev(a3.date))+"</div>"'
a = rep(a, old, new, 1, "prev-apply")

# ============================================================
# tplgen.js
# ============================================================
t = rd("tplgen.js")

# --- buildInsp：變數宣告 ---
old = ('    var proj = (sh.project && sh.project.name) || "";\n'
       '    var item = (sh.project && sh.project.item) || "";\n'
       '    var insp = (rec && rec.insp) || "";\n'
       '    var sup = (rec && rec.sup) || "";\n'
       '    var dtw = fmtTwDate(rec && rec.date);')
new = ('    var proj = (sh.project && sh.project.name) || "";\n'
       '    var item = (sh.project && sh.project.item) || "";\n'
       '    var contractNo = (sh.project && sh.project.contractNo) || "";\n'
       '    var contractText = (sh.project && sh.project.contractText) || "";\n'
       '    var insp = (rec && rec.insp) || "";\n'
       '    var sup = (rec && rec.sup) || "";\n'
       '    var visitDate = (rec && rec.date) || "";\n'
       '    var dtw = fmtTwDate(visitDate);\n'
       '    var applyTw = fmtTwDateMinus1(visitDate);\n'
       '\n'
       '    /* 該日全部查驗編號（依紀錄順序、去重） */\n'
       '    var dayNos = [];\n'
       '    (sh.records || []).forEach(function (r) {\n'
       '      if (!r || !r.date || r.date !== visitDate) return;\n'
       '      var no = String(r.no || "").trim();\n'
       '      if (no && dayNos.indexOf(no) < 0) dayNos.push(no);\n'
       '    });\n'
       '    if (!dayNos.length) {\n'
       '      var cur = String((rec && rec.no) || "").trim();\n'
       '      if (cur) dayNos.push(cur);\n'
       '    }\n'
       '    var locText = dayNos.join("、");\n'
       '\n'
       '    /* 施工項目及單元位置：（契約項次，內容 {換行} 編號1、編號2…） */\n'
       '    var head = [];\n'
       '    if (contractNo) head.push(contractNo);\n'
       '    if (contractText) head.push(contractText);\n'
       '    var itemsText = head.join("，");\n'
       '    if (locText) itemsText = itemsText ? itemsText + "\\n" + locText : locText;')
t = rep(t, old, new, 1, "tpl-vars")

# --- buildInsp：對應表 ---
old = ('''      "@@K:PROJECT@@": proj,        /* 一、工程名稱 */
      "@@K:ITEMS@@": item,          /* 二、施工項目與單元位置 */
      "@@K:DATETW@@": dtw,          /* 三、預定抽(查)驗日期 / 申請日期 */
      "@@K:NO@@": (sh.project && sh.project.contract) || "",  /* 查驗位置＝表頭「對應契約」*/
      "@@K:ITEM@@": item,           /* 查驗內容：只用工項文字，不帶入查驗資料表 */''')
new = ('''      "@@K:PROJECT@@": proj,        /* 一、工程名稱 */
      "@@K:ITEMS@@": itemsText,     /* 二、施工項目與單元位置（項次，內容 / 編號1、編號2） */
      "@@K:DATEVISIT@@": dtw,       /* 三、預定抽(查)驗日期 ＝ 紀錄日期 */
      "@@K:DATEAPPLY@@": applyTw,   /* 申請日期 ＝ 紀錄日期 - 1 */
      "@@K:NO@@": locText,          /* 查驗位置 ＝ 該日全部查驗編號 */
      "@@K:ITEM@@": contractText,   /* 查驗內容 ＝ 表頭契約內容 */''')
t = rep(t, old, new, 1, "tpl-map")

# --- 把兩個 DATETW 依出現順序改成 DATEVISIT / DATEAPPLY ---
old = ('    /* 佔位符所在 run：保留其 rPr，多行時以 <w:br/> 展成多個 run */')
new = ('    /* 範本兩處 @@K:DATETW@@（查驗日期 / 申請日期）依出現順序拆成兩個鍵 */\n'
       '    var dseq = 0;\n'
       '    doc = doc.replace(/<w:t xml:space="preserve">@@K:DATETW@@<\\/w:t>/g, function () {\n'
       '      var key = dseq === 0 ? "@@K:DATEVISIT@@" : "@@K:DATEAPPLY@@";\n'
       '      dseq++;\n'
       '      return \'<w:t xml:space="preserve">\' + key + "</w:t>";\n'
       '    });\n'
       '\n'
       '    /* 佔位符所在 run：保留其 rPr，多行時以 <w:br/> 展成多個 run */')
t = rep(t, old, new, 1, "tpl-datesplit")

# --- 新增 fmtTwDateMinus1 ---
old = ('''  function fmtTwDate(iso) {
    var d = parseDate(iso);
    if (!d) return "";
    return rocY(d.y) + "年" + d.m + "月" + d.d + "日";
  }''')
new = (old + '''

  /* 前一日（申請日期 = 查驗日期 - 1） */
  function fmtTwDateMinus1(iso) {
    var d = parseDate(iso);
    if (!d) return "";
    var t = new Date(d.y, d.m - 1, d.d);
    t.setDate(t.getDate() - 1);
    return rocY(t.getFullYear()) + "年" + (t.getMonth() + 1) + "月" + t.getDate() + "日";
  }''')
t = rep(t, old, new, 1, "tpl-minus1")

# ============================================================
# app.css：新增 p5 版型
# ============================================================
c = rd("app.css")
old = '.proj-row.p4{grid-template-columns:1.4fr 1.4fr 1fr 1fr}'
new = ('.proj-row.p4{grid-template-columns:1.4fr 1.4fr 1fr 1fr}'
       '.proj-row.p5{grid-template-columns:1.2fr 1.3fr .8fr .8fr 1.8fr}'
       '@media(max-width:760px){.proj-row.p5{grid-template-columns:1fr 1fr}}')
c = rep(c, old, new, 1, "css-p5")

# ============================================================
if fails:
    print("FAILED:")
    for f in fails: print("  -", f)
    sys.exit(1)

wr("app.js", a)
wr("tplgen.js", t)
wr("app.css", c)
print("OK: app.js %d, tplgen.js %d, app.css %d" % (len(a), len(t), len(c)))
