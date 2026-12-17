#!/usr/bin/env python3
"""v2 雲端相簿（TimeCamera 路徑規則）修補狀態檢查。
修補已於 commit 4cc2f478 套用；本腳本僅確認狀態，不重複套用。
"""
import pathlib, sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
marker = ROOT / "v2" / "cloudalbum.js"
if marker.exists() and "V2CLOUDALBUM" in marker.read_text(encoding="utf-8"):
    print("already applied")
    sys.exit(0)
print("not applied")
sys.exit(1)
