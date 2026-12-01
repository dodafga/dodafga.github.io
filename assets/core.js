(function(global){"use strict";var LIMITS={MAX_EDGE:2e3,PREVIEW_EDGE:720,JPEG_QUALITY:.88,DETECT_WIDTH:480,DETECT_MAX_GLYPHS:400,DETECT_MAX_COMPONENTS:4e3,HISTORY_LIMIT:800,THUMB_CACHE:60,IMPORT_MAX_PAGES:20,RETRY_TIMES:2,RETRY_DELAY:600,TOAST_MS:3200,CONN_POLL_MS:6e4,TOKEN_WARN_MS:3e5};function pad2(n){return n<10?"0"+n:""+n}function todayISO(){var d=new Date;return d.getFullYear()+"-"+pad2(d.getMonth()+1)+"-"+pad2(d.getDate())}function isoToSlash(iso){if(!iso)return"";var p=String(iso).split("-");return p.length!==3?String(iso):p[0]+"/"+p[1]+"/"+p[2]}function rocDot(iso){if(!iso)return"";var p=String(iso).split("-");if(p.length!==3)return String(iso);var y=parseInt(p[0],10);if(isNaN(y))return String(iso);var m=parseInt(p[1],10),d=parseInt(p[2],10);return y-1911+"."+pad2(m)+"."+pad2(d)}function stampNow(){var d=new Date;return d.getFullYear()+pad2(d.getMonth()+1)+pad2(d.getDate())+"_"+pad2(d.getHours())+pad2(d.getMinutes())}function hhmmss(){var d=new Date;return pad2(d.getHours())+pad2(d.getMinutes())+pad2(d.getSeconds())}function esc(s){return String(s==null?"":s).replace(/[&<>"']/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]})}function safeUrl(u,fallback){var s=String(u==null?"":u).trim();return s?/^https?:\/\//i.test(s)?s:/^[a-z][a-z0-9+.\-]*:/i.test(s)?fallback||"":s:fallback||""}function safeDataUrl(u,fallback){var s=String(u==null?"":u).trim();return s&&(/^data:image\//i.test(s)||/^https?:\/\//i.test(s)||/^blob:/i.test(s))?s:fallback||""}function safeName(s,max){return String(s||"").trim().replace(/[\\/:*?"<>|]/g,"").replace(/\s+/g,"-").slice(0,max||40)}function fmtSize(b){return!b||b<0?"—":b<1024?b+" B":b<1024*1024?(b/1024).toFixed(1)+" KB":(b/1024/1024).toFixed(1)+" MB"}function clamp(v,lo,hi){return v<lo?lo:v>hi?hi:v}function debounce(fn,ms){var t=null;return function(){var self=this,args=arguments;t&&clearTimeout(t),t=setTimeout(function(){t=null,fn.apply(self,args)},ms||150)}}function coalesce(fn){var queued=!1,self=null,args=null;return function(){if(self=this,args=arguments,!queued){queued=!0;var run=function(){queued=!1,fn.apply(self,args)};typeof Promise!="undefined"?Promise.resolve().then(run):setTimeout(run,0)}}}function makeToast(target,ms){var timer=null,dur=ms||LIMITS.TOAST_MS;return function(msg,isErr){var el=typeof target=="string"?document.getElementById(target):target;el&&(el.textContent=msg,el.className="toast show"+(isErr?" err":""),timer&&clearTimeout(timer),timer=setTimeout(function(){el.className="toast"},dur))}}var store={get:function(k,dflt){try{var v=localStorage.getItem(k);return v==null?dflt===void 0?"":dflt:v}catch(e){return dflt===void 0?"":dflt}},set:function(k,v){try{return localStorage.setItem(k,v),!0}catch(e){return!1}},remove:function(k){try{return localStorage.removeItem(k),!0}catch(e){return!1}},getJSON:function(k,dflt){var raw=store.get(k,"");if(!raw)return dflt;try{return JSON.parse(raw)}catch(e){return store.remove(k),dflt}},setJSON:function(k,obj){try{return store.set(k,JSON.stringify(obj))}catch(e){return!1}}};function download(filename,content,mime){var blob=content instanceof Blob?content:new Blob([content],{type:(mime||"text/plain")+";charset=utf-8"}),url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url,a.download=filename,document.body.appendChild(a),a.click(),a.remove(),setTimeout(function(){try{URL.revokeObjectURL(url)}catch(e){}},4e3)}function $(id){return document.getElementById(id)}function on(el,ev,fn,opts){return!el||(typeof el=="string"&&(el=document.getElementById(el)),!el||!el.addEventListener)?!1:(el.addEventListener(ev,fn,opts),!0)}function toArray(list){var out=[],i;if(!list)return out;for(i=0;i<list.length;i++)out.push(list[i]);return out}global.Core={LIMITS,pad2,todayISO,isoToSlash,rocDot,stampNow,hhmmss,esc,safeUrl,safeDataUrl,safeName,fmtSize,clamp,debounce,coalesce,makeToast,store,download,$,on,toArray}})(typeof window!="undefined"?window:this),(function(global){"use strict";var path=String(global.location&&global.location.pathname||""),isDrive=/\/drive\//.test(path),isProgress=/\/progress\//.test(path);if(!isDrive&&!isProgress)return;function loadScript(src,cb){var s=document.createElement("script");s.src=src,s.onload=function(){try{cb()}catch(e){console.error(e)}},s.onerror=function(){console.error("[core] 載入失敗",src)},document.head.appendChild(s)}function makeCard(title,tagText,mountId){var card=document.createElement("div");card.className="card",card.id=mountId+"Card";var hd=document.createElement("div");hd.className="cardhd";var h2=document.createElement("h2");if(h2.textContent=title,hd.appendChild(h2),tagText){var tg=document.createElement("span");tg.className="hintx",tg.textContent=tagText,hd.appendChild(tg)}var bd=document.createElement("div"),mount=document.createElement("div");return mount.id=mountId,bd.appendChild(mount),card.appendChild(hd),card.appendChild(bd),card}function insertAfterCloudCard(card){var cloud=document.getElementById("cloudCard")||document.getElementById("cdbMount");if(cloud&&cloud.parentNode){var anchor=cloud.id==="cloudCard"?cloud:cloud.closest(".card");if(anchor&&anchor.parentNode)return anchor.parentNode.insertBefore(card,anchor.nextSibling),!0}var main=document.querySelector("main");return main?(main.appendChild(card),!0):!1}function boot(){
  if(!isProgress) return;
  if(!document.getElementById("pfxMount")){
    var c1=makeCard("\u6a01\u865f\u4fee\u6b63","\u6a01\u865f\u8a18\u932f\u53ef\u6539","pfxMount");
    insertAfterCloudCard(c1);
  }
  loadScript("../assets/pile-fix.js",function(){
    global.PileFix&&document.getElementById("pfxMount")&&global.PileFix.mount(document.getElementById("pfxMount"));
  });
  if(!document.getElementById("lgmMount")){
    var c2=makeCard("\u820a\u8cc7\u6599\u6574\u5408","\u820a\u7248\u67e5\u9a57\u7d00\u9304\u4f75\u5165\u65b0\u7248","lgmMount");
    insertAfterCloudCard(c2);
  }
  loadScript("../assets/legacy-merge.js",function(){
    global.LegacyMerge&&document.getElementById("lgmMount")&&global.LegacyMerge.mount(document.getElementById("lgmMount"));
  });
  if(!document.getElementById("msideMount")){
    var stats=document.getElementById("matStats");
    if(stats&&stats.parentNode){
      var wrap=document.createElement("div");
      wrap.style.margin="10px 0 0";
      var m=document.createElement("div");
      m.id="msideMount";
      wrap.appendChild(m);
      stats.parentNode.insertBefore(wrap,stats.nextSibling);
    }
  }
  loadScript("../assets/mat-side.js",function(){
    if(global.MatSide){
      try{global.MatSide.autoRunOnce()}catch(e){console.error("[mside]",e)}
      document.getElementById("msideMount")&&global.MatSide.mount(document.getElementById("msideMount"));
    }
  });
}
document.readyState==="loading"?document.addEventListener("DOMContentLoaded",boot):boot()})(typeof window!="undefined"?window:this);
