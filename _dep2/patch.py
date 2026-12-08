# v2 quick-add patch (temporary, self-deleting)
import base64, io, sys, os
P='v2/app.js'
s=open(P,encoding='utf-8').read()
if 'data-act="qk-add"' in s:
    print('ALREADY PATCHED'); sys.exit(0)

old = """e3+='<div class="opt-add"><button type="button" class="btn sm" data-act="rec-add">\uff0b \u65b0\u589e\u4e00\u7b46\u67e5\u9a57\u7d00\u9304</button></div>'"""
assert s.count(old)==1, 'anchor1 %d'%s.count(old)

new = (
"""e3+='<div class="qk"><div class="qk-h">\u26a1 \u5feb\u901f\u65b0\u589e<span class="layer-sub">\u7de8\u865f\u53ef\u591a\u9078\uff0c\u52fe\u597d\u4e00\u6b21\u5efa\u7acb\u7576\u65e5\u591a\u7b46</span></div>',"""
"""e3+='<div class="qk-row">',"""
"""e3+='<label class="proj-fld" style="max-width:180px"><span>\u65e5\u671f</span><input class="cell-input" type="date" id="qkDate" value="'+s()+'"></label>',"""
"""e3+='<label class="proj-fld" style="max-width:180px"><span>\u67e5\u9a57\u4eba\u54e1</span>'+C("qk-insp","",x.people.insp,"\u2014 \u9078\u64c7 \u2014","")+'</label>',"""
"""e3+='<label class="proj-fld" style="max-width:180px"><span>\u76e3\u9020\u4eba\u54e1</span>'+C("qk-sup","",x.people.sup,"\u2014 \u9078\u64c7 \u2014","")+'</label>',"""
"""e3+="</div>",e3+='<div class="qk-nos">',e3+=x.nos.length?x.nos.map(function(t4){return '<label class="qk-no"><input type="checkbox" class="qk-cb" value="'+d(t4)+'"><span>'+d(t4)+"</span></label>"}).join(""):'<span class="muted-sm">\u5c1a\u7121\u7de8\u865f\uff0c\u8acb\u5148\u6309\u300c\u270f\ufe0f \u7de8\u8f2f\u300d\u65bc\u8a2d\u5b9a\u968e\u6bb5\u52a0\u5165\u7de8\u865f\u540d\u55ae\u3002</span>',"""
"""e3+="</div>",e3+='<div class="opt-add"><button type="button" class="btn primary sm" data-act="qk-add">\uff0b \u5efa\u7acb\u52fe\u9078\u7684\u7de8\u865f</button><button type="button" class="btn ghost sm" data-act="qk-all">\u5168\u9078</button><button type="button" class="btn ghost sm" data-act="qk-none">\u6e05\u9664</button></div></div>',"""
"""e3+='<div class="opt-add"><button type="button" class="btn sm" data-act="rec-add">\uff0b \u65b0\u589e\u4e00\u7b46\u67e5\u9a57\u7d00\u9304</button></div>'"""
)
s=s.replace(old,new)

anchor = """if(i2==="rec-add")return c2.records.push({id:e(),date:s(),insp:"",sup:"",no:""}),y(),void E();"""
assert s.count(anchor)==1, 'anchor2 %d'%s.count(anchor)
handler = (
"""if(i2==="qk-all"||i2==="qk-none"){Array.prototype.forEach.call(document.querySelectorAll(".qk-cb"),function(t4){t4.checked=i2==="qk-all"});return}"""
"""if(i2==="qk-add"){var qd=(a("qkDate")||{}).value||s(),qi=(document.querySelector('[data-act="qk-insp"]')||{}).value||"",qs=(document.querySelector('[data-act="qk-sup"]')||{}).value||"",qsel=[];Array.prototype.forEach.call(document.querySelectorAll(".qk-cb"),function(t4){t4.checked&&qsel.push(t4.value)});if(!qsel.length)return r("\u8acb\u5148\u52fe\u9078\u81f3\u5c11\u4e00\u500b\u7de8\u865f","bad"),void 0;var qmade=0,qskip=0;qsel.forEach(function(t4){var dup=c2.records.some(function(t5){return t5.date===qd&&t5.no===t4});if(dup){qskip++;return}c2.records.push({id:e(),date:qd,insp:qi,sup:qs,no:t4}),qmade++});y(),E();return void r(qmade?"\u5df2\u5efa\u7acb "+qmade+" \u7b46\u67e5\u9a57\u7d00\u9304"+(qskip?"\uff08\u7565\u904e "+qskip+" \u7b46\u91cd\u8907\uff09":""):"\u52fe\u9078\u7684\u7de8\u865f\u5728 "+qd+" \u90fd\u5df2\u6709\u7d00\u9304\uff08"+qskip+" \u7b46\uff09",qmade?"":"bad")}"""
+ anchor
)
s=s.replace(anchor,handler)
open(P,'w',encoding='utf-8').write(s)

# css
C='v2/app.css'
c=open(C,encoding='utf-8').read()
if '.qk{' not in c:
    c+="""
/* \u5feb\u901f\u65b0\u589e\uff08\u7de8\u865f\u591a\u9078\uff09 */
.qk{border:1px solid #dbe4f0;background:#f7fafd;border-radius:10px;padding:10px 12px;margin:10px 0}
.qk-h{font-weight:700;font-size:13px;color:#1f3a5f;margin-bottom:8px;display:flex;align-items:baseline;gap:8px;flex-wrap:wrap}
.qk-row{display:flex;gap:10px;flex-wrap:wrap;margin-bottom:8px}
.qk-nos{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:9px}
.qk-no{display:inline-flex;align-items:center;gap:5px;border:1px solid #cfdcec;background:#fff;border-radius:999px;padding:4px 11px;font-size:13px;cursor:pointer;user-select:none}
.qk-no input{margin:0;width:14px;height:14px;cursor:pointer}
.qk-no:has(input:checked){background:#e8f1ff;border-color:#4a86d8;color:#1b4f9c;font-weight:700}
@media(max-width:520px){.qk-row .proj-fld{max-width:none!important;flex:1 1 100%}}
"""
    open(C,'w',encoding='utf-8').write(c)

# index version
I='v2/index.html'
h=open(I,encoding='utf-8').read()
h=h.replace('20261208b','20261208c')
open(I,'w',encoding='utf-8').write(h)
print('PATCHED OK')
