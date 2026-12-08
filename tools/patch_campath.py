#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""一次性修補：cam.js 的 Drive 路徑順序改為 日期/樁號（與後端 photos-upload 一致）。
可重複執行（idempotent）。
"""
import io
import sys

PATH = "v2/cam.js"

OLD1 = 'path: "查驗助手/V2/" + no + "/" + date + "/" + name,'
NEW1 = 'path: "查驗助手/V2/" + date + "/" + no + "/" + name,'

OLD2 = '（查驗助手/V2/" + no + "/" + date + "）'
NEW2 = '（查驗助手/V2/" + date + "/" + no + "）'


def main() -> int:
    with io.open(PATH, "r", encoding="utf-8") as f:
        src = f.read()

    before = src
    n1 = src.count(OLD1)
    n2 = src.count(OLD2)
    src = src.replace(OLD1, NEW1).replace(OLD2, NEW2)

    if src == before:
        print("no change needed (already patched)")
        return 0

    with io.open(PATH, "w", encoding="utf-8", newline="") as f:
        f.write(src)

    print("patched: path=%d toast=%d" % (n1, n2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
