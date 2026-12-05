import io, re, sys, urllib.request

RAW = "https://raw.githubusercontent.com/dodafga/dodafga.github.io/main/v2/"


def get(name):
    with urllib.request.urlopen(RAW + name) as r:
        return r.read().decode("utf-8")


def put(name, s):
    with io.open("v2/" + name, "w", encoding="utf-8", newline="") as f:
        f.write(s)
    print("wrote", name, len(s.encode("utf-8")), "bytes")


def must(cond, msg):
    if not cond:
        print("FAIL:", msg)
        sys.exit(1)


# ---------------- index.html ----------------
h = get("index.html")
h = re.sub(r'<meta name="viewport" content="[^"]*">',
           '<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, minimum-scale=1.0, user-scalable=no, viewport-fit=cover">',
           h, count=1)
must("user-scalable=no" in h, "viewport")
if "zoomlock.js" not in h:
    h = h.replace('<link rel="stylesheet" href="camfs.css',
                  '<script src="zoomlock.js?v=20261205g"></script>\n<link rel="stylesheet" href="camfs.css', 1)
must("zoomlock.js" in h, "zoomlock tag")
for pat in ("app.css", "camfs.css", "app.js", "cam.js", "zoomlock.js"):
    h = re.sub(r"(" + re.escape(pat) + r"\?v=)[0-9a-z]+", r"\g<1>20261205g", h)
put("index.html", h)

# ---------------- cam.js ----------------
c = get("cam.js")

old_zoom = ("'<div class=\"camfs-zoom\">' +\n"
            "        '<input type=\"range\" id=\"camFsZoom\" min=\"1\" max=\"5\" step=\"0.1\" value=\"1\" aria-label=\"\u8b8a\u7126\">' +\n"
            "        '<span class=\"camfs-zval\" id=\"camFsZoomVal\">1.0\u00d7</span>' +\n"
            "        '<div class=\"camfs-zq\" id=\"camFsZq\">' +\n"
            "          '<button type=\"button\" data-z=\"1\">1\u00d7</button>' +\n"
            "          '<button type=\"button\" data-z=\"2\">2\u00d7</button>' +\n"
            "          '<button type=\"button\" data-z=\"3\">3\u00d7</button>' +\n"
            "          '<button type=\"button\" data-z=\"5\">5\u00d7</button>' +\n"
            "        '</div>' +\n"
            "      '</div>' +")
new_zoom = ("'<div class=\"camfs-zoom\">' +\n"
            "        '<input type=\"range\" id=\"camFsZoom\" min=\"1\" max=\"5\" step=\"0.1\" value=\"1\" aria-label=\"\u8b8a\u7126\">' +\n"
            "        '<div class=\"camfs-zq\" id=\"camFsZq\">' +\n"
            "          '<button type=\"button\" data-z=\"1\">1\u00d7</button>' +\n"
            "          '<button type=\"button\" data-z=\"2\">2\u00d7</button>' +\n"
            "          '<button type=\"button\" data-z=\"3\">3\u00d7</button>' +\n"
            "          '<button type=\"button\" data-z=\"5\">5\u00d7</button>' +\n"
            "        '</div>' +\n"
            "        '<span class=\"camfs-zval\" id=\"camFsZoomVal\">1.0\u00d7</span>' +\n"
            "      '</div>' +")
must(old_zoom in c, "zoom row block")
c = c.replace(old_zoom, new_zoom, 1)

old_cell = ("'<button type=\"button\" class=\"camfs-cell camfs-zcell\" id=\"camFsZcell\" aria-label=\"\u8b8a\u7126\u500d\u7387\">' +\n"
            "            '<span class=\"cico\" id=\"camFsZcellTxt\">1\u00d7</span><i class=\"zlab\">\u500d\u7387</i>' +\n"
            "          '</button>' +")
must(old_cell in c, "zcell button")
c = c.replace(old_cell, "'<span class=\"camfs-cell camfs-spacer\" aria-hidden=\"true\"></span>' +", 1)

old_h = ("    /* \u8b8a\u7126\uff1a\u53f3\u5074\u683c\u5b50\u5faa\u74b0 1\u21922\u21923\u21925 */\n"
         "    d.querySelector(\"#camFsZcell\").addEventListener(\"click\", function () {\n"
         "      var seq = [1, 2, 3, 5], i = seq.indexOf(nearestStep(S.zoom));\n"
         "      setZoom(seq[(i + 1) % seq.length]);\n"
         "    });\n")
must(old_h in c, "zcell handler")
c = c.replace(old_h, "", 1)

old_s = "    var cell = fsEl.querySelector(\"#camFsZcellTxt\");\n"
must(old_s in c, "zcellTxt var")
c = c.replace(old_s, "", 1)
old_s2 = "    if (cell) cell.textContent = (Math.round(z * 10) % 10 === 0 ? Math.round(z) : z.toFixed(1)) + \"\u00d7\";\n"
must(old_s2 in c, "zcellTxt set")
c = c.replace(old_s2, "", 1)

c = c.replace('<div class="camrv-stage" id="camRvStage">',
              '<div class="camrv-stage" id="camRvStage" data-zoomable>', 1)
c = c.replace('<div class="alblb-stage" id="albLbStage">',
              '<div class="alblb-stage" id="albLbStage" data-zoomable>', 1)
must('camRvStage" data-zoomable' in c, "rv zoomable")
must('albLbStage" data-zoomable' in c, "lb zoomable")
must("camFsZcell" not in c, "zcell fully removed")
put("cam.js", c)

# ---------------- camfs.css ----------------
s = get("camfs.css")
s = s.replace(".camfs{\n  position:fixed;inset:0;z-index:9900;background:#000;color:#fff;\n  display:none;flex-direction:column;\n  -webkit-user-select:none;user-select:none;",
              ".camfs{\n  position:fixed;inset:0;z-index:9900;background:#000;color:#fff;\n  display:none;flex-direction:column;\n  -webkit-user-select:none;user-select:none;\n  touch-action:none;-webkit-touch-callout:none;", 1)
s = s.replace(".camrv{\n  position:fixed;inset:0;z-index:9950;background:#000;color:#fff;\n  display:none;flex-direction:column;\n  -webkit-user-select:none;user-select:none;",
              ".camrv{\n  position:fixed;inset:0;z-index:9950;background:#000;color:#fff;\n  display:none;flex-direction:column;\n  -webkit-user-select:none;user-select:none;\n  touch-action:none;-webkit-touch-callout:none;", 1)
s = s.replace(".camfs-sheet{\n  position:absolute;left:0;right:0;bottom:0;z-index:6;\n  max-height:72%;display:none;flex-direction:column;",
              ".camfs-sheet{\n  position:absolute;left:0;right:0;bottom:0;z-index:6;\n  max-height:72%;display:none;flex-direction:column;\n  touch-action:none;", 1)
must(s.count("touch-action:none") >= 3, "touch-action count")

if ".camfs-spacer" not in s:
    s = s.replace(".camfs-zcell .zlab{",
                  "/* \u5feb\u9580\u53f3\u5074\u4f54\u4f4d\uff08\u8207\u5de6\u5074\u78ba\u8a8d\u683c\u540c\u5bec\uff0c\u8b93\u5feb\u9580\u7f6e\u4e2d\uff09 */\n.camfs-spacer{visibility:hidden;pointer-events:none}\n\n.camfs-zcell .zlab{", 1)
must(".camfs-spacer" in s, "spacer css")

s = re.sub(r"\.camfs-zq button\{min-width:\d+px;height:\d+px;padding:0 \d+px;font-size:[\d.]+px;border-radius:\d+px\}",
           ".camfs-zq button{min-width:26px;height:20px;padding:0 5px;font-size:10px;border-radius:10px}", s)
s = re.sub(r"\.camfs-zq button\{min-width:\d+px;height:\d+px;font-size:[\d.]+px\}",
           ".camfs-zq button{min-width:26px;height:20px;font-size:10px}", s)
s = s.replace(".camfs-zoom input[type=range]{flex:1 1 auto;min-width:60px}",
              ".camfs-zoom input[type=range]{flex:1 1 auto;min-width:0}")
s = s.replace(".camfs-zoom{gap:7px}", ".camfs-zoom{gap:6px}")
s = s.replace(".camfs-zval{min-width:34px;font-size:11px}", ".camfs-zval{min-width:32px;font-size:10.5px}")
s = s.replace(".camfs-zq button{min-width:25px;padding:0 4px;font-size:10px}",
              ".camfs-zq button{min-width:24px;height:19px;padding:0 4px;font-size:9.5px}")
s = s.replace(".camfs-zval{min-width:30px;font-size:10px}", ".camfs-zval{min-width:28px;font-size:10px}")
s = s.replace(".camfs-zoom{gap:5px;padding-left:12px;padding-right:12px}",
              ".camfs-zoom{gap:4px;padding-left:12px;padding-right:12px}")
put("camfs.css", s)

# ---------------- app.css ----------------
a = get("app.css")
a = a.replace(".alblb{position:fixed;inset:0;z-index:9950;background:#000;color:#fff;display:none;flex-direction:column;\n  -webkit-user-select:none;user-select:none;padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom)}",
              ".alblb{position:fixed;inset:0;z-index:9950;background:#000;color:#fff;display:none;flex-direction:column;\n  -webkit-user-select:none;user-select:none;touch-action:none;-webkit-touch-callout:none;padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom)}", 1)
must("touch-action:none" in a, "alblb touch-action")
put("app.css", a)

print("PATCH_OK")
