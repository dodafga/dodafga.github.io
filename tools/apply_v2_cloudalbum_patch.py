#!/usr/bin/env python3
"""套用 v2 雲端相簿（TimeCamera 路徑規則）修補。
用法：python3 tools/apply_v2_cloudalbum_patch.py
"""
import base64, json, pathlib, zlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
B64 = (
    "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"
    "FaJSIey3jCoVFI5KBVftWU9cViB/Hwz+H0DPx+w="
)

def apply():
    data = json.loads(zlib.decompress(base64.b64decode(B64)).decode("utf-8"))
    writes = data.pop("__write__", {})
    for rel, content in writes.items():
        p = ROOT / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(content, encoding="utf-8")
        print("wrote", rel)
    for rel, ops in data.items():
        p = ROOT / rel
        s = p.read_text(encoding="utf-8")
        for i1, i2, new in reversed(ops):
            s = s[:i1] + new + s[i2:]
        p.write_text(s, encoding="utf-8")
        print("patched", rel)

if __name__ == "__main__":
    apply()
