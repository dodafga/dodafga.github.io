#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
V2 第二層：在每筆紀錄旁顯示已歸檔照片張數。
可重複執行（idempotent）：已套用過就跳過。
用法：python3 tools/apply_pcnt_patch.py   （於 repo 根目錄執行）
"""
import io
import os
import sys

CAM = "\U0001F4F7"  # camera emoji

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
V2 = os.path.join(ROOT, "v2")


def read(p):
    with io.open(p, "r", encoding="utf-8") as f:
        return f.read()


def write(p, s):
    with io.open(p, "w", encoding="utf-8") as f:
        f.write(s)


def patch_app_js():
    p = os.path.join(V2, "app.js")
    s = read(p)
    changed = []

    old = '+d(i2)+"</span>"+(a3.insp?'
    new = '+d(i2)+"</span>"+PCNT(a3)+(a3.insp?'
    if old in s:
        assert s.count(old) == 1, "app.js: title anchor not unique"
        s = s.replace(old, new)
        changed.append("title-row")
    elif new not in s:
        raise SystemExit("app.js: title anchor not found")

    if "function PCNT(r){" not in s:
        anchor = 'function S(t2){var a2=p(t2),e2="";'
        assert s.count(anchor) == 1, "app.js: S() anchor not unique"
        helper = (
            'function PCNT(r){return \'<span class="rec-pcnt" data-pcnt-id="\'+d(r.id)'
            '+\'" data-pcnt-no="\'+d(r.no||"")+\'" title="\u5df2\u6b78\u6a94\u7167\u7247\u5f35\u6578">'
            + CAM + ' 0 \u5f35</span>\';}\n'
        )
        s = s.replace(anchor, helper + anchor)
        changed.append("PCNT")

    if "function fillPhotoCounts()" not in s:
        tail = "window.V2CLOUD.init().then(function(){O(window.V2CLOUD.info().online)}))})();"
        assert s.count(tail) == 1, "app.js: tail anchor not unique"
        inject = (
            "window.V2CLOUD.init().then(function(){O(window.V2CLOUD.info().online)}));\n"
            "function fillPhotoCounts(){\n"
            "  if(!window.CAM||!window.CAM.counts)return;\n"
            "  var sh=j();if(!sh)return;\n"
            "  var c=window.CAM.counts(sh.id)||{byId:{},byNo:{}};\n"
            "  var els=document.querySelectorAll(\"[data-pcnt-id]\");\n"
            "  for(var i=0;i<els.length;i++){\n"
            "    var el=els[i],id=el.getAttribute(\"data-pcnt-id\"),no=el.getAttribute(\"data-pcnt-no\");\n"
            "    var n=(c.byId[id]||0)+(no?(c.byNo[no]||0):0);\n"
            "    el.textContent=\"" + CAM + " \"+n+\" \u5f35\";\n"
            "    el.className=\"rec-pcnt\"+(n?\" on\":\"\");\n"
            "  }\n"
            "}\n"
            "window.V2FILLPHOTO=fillPhotoCounts;\n"
            "if(window.MutationObserver&&document.getElementById(\"main\")){\n"
            "  new MutationObserver(function(){fillPhotoCounts()})"
            ".observe(document.getElementById(\"main\"),{childList:true,subtree:true});\n"
            "}\n"
            "if(window.CAM&&window.CAM.load){window.CAM.load().then(fillPhotoCounts).catch(function(){});}\n"
            "})();"
        )
        s = s.replace(tail, inject)
        changed.append("fillPhotoCounts")

    write(p, s)
    return changed


def patch_cam_js():
    p = os.path.join(V2, "cam.js")
    s = read(p)
    if "counts: function (sheetId)" in s:
        return []

    old = """    load: function () {
      return openDB().then(function () { return dbAll(); })
        .then(function (rows) { S.photos = rows || []; })
        .catch(function () { S.photos = []; });
    }
  };"""
    assert s.count(old) == 1, "cam.js: load() anchor not unique"
    new = """    load: function () {
      return openDB().then(function () { return dbAll(); })
        .then(function (rows) { S.photos = rows || []; })
        .catch(function () { S.photos = []; });
    },
    /* \u6bcf\u7b46\u7d00\u9304\u5df2\u6b78\u6a94\u7684\u7167\u7247\u5f35\u6578\uff1abyId \u4f9d recId\u3001byNo \u4f9d\u7de8\u865f\uff08\u542b\u672a\u6307\u5b9a\u7d00\u9304\u7684\u820a\u7167\u7247\uff09 */
    counts: function (sheetId) {
      var byId = {}, byNo = {};
      S.photos.forEach(function (p) {
        if (p.sheetId !== sheetId) return;
        if (p.recId) byId[p.recId] = (byId[p.recId] || 0) + 1;
        else if (p.recNo) byNo[p.recNo] = (byNo[p.recNo] || 0) + 1;
      });
      return { byId: byId, byNo: byNo };
    }
  };"""
    s = s.replace(old, new)
    write(p, s)
    return ["counts"]


def patch_css():
    p = os.path.join(V2, "app.css")
    s = read(p)
    if ".rec-pcnt{" in s:
        return []
    s += (
        "\n/* \u7b2c\u4e8c\u5c64\uff1a\u6bcf\u7b46\u7d00\u9304\u5df2\u6b78\u6a94\u7167\u7247\u5f35\u6578 */\n"
        ".rec-pcnt{display:inline-flex;align-items:center;gap:2px;font-size:11px;font-weight:700;\n"
        "  color:#8a94a0;background:#eef1f4;border:1px solid #dde3e9;border-radius:999px;\n"
        "  padding:1px 7px;line-height:1.5;white-space:nowrap}\n"
        ".rec-pcnt.on{color:#0b66d6;background:#eaf3ff;border-color:#bcd8fb}\n"
        "@media (max-width:520px){.rec-pcnt{font-size:10.5px;padding:1px 6px}}\n"
    )
    write(p, s)
    return ["css"]


def patch_index():
    p = os.path.join(V2, "index.html")
    s = read(p)
    if "20261208d" in s:
        return []
    if "20261208c" not in s:
        raise SystemExit("index.html: version 20261208c not found")
    s = s.replace("20261208c", "20261208d")
    write(p, s)
    return ["version"]


def main():
    total = []
    total += patch_app_js()
    total += patch_cam_js()
    total += patch_css()
    total += patch_index()
    print("PATCHED:", total if total else "already applied")
    return 0


if __name__ == "__main__":
    sys.exit(main())
