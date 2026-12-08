#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""一次性修補：photos-upload 檔名加入 4 碼隨機碼，避免跨批次同秒撞名。
可重複執行（idempotent）。
"""
import io
import sys

PATH = "supabase/functions/photos-upload/index.ts"

OLD = '''function buildFileName(date: string, pileNo: string, when: Date, dup: number): string {
  const hh = pad2(when.getHours());
  const mm = pad2(when.getMinutes());
  const ss = pad2(when.getSeconds());
  const suffix = dup > 0 ? "-" + (dup + 1) : "";
  return `${date}_${pileNo}_${hh}${mm}${ss}${suffix}.jpg`;
}'''

NEW = '''/** 4 碼隨機碼（小寫英數），確保跨批次同秒上傳也不會撞名 */
function rand4(): string {
  const A = "abcdefghijklmnopqrstuvwxyz0123456789";
  let s = "";
  for (let i = 0; i < 4; i++) s += A[Math.floor(Math.random() * A.length)];
  return s;
}

function buildFileName(date: string, pileNo: string, when: Date, dup: number): string {
  const hh = pad2(when.getHours());
  const mm = pad2(when.getMinutes());
  const ss = pad2(when.getSeconds());
  const suffix = dup > 0 ? "-" + (dup + 1) : "";
  return `${date}_${pileNo}_${hh}${mm}${ss}_${rand4()}${suffix}.jpg`;
}'''


def main() -> int:
    with io.open(PATH, "r", encoding="utf-8") as f:
        src = f.read()

    if "function rand4()" in src:
        print("no change needed (already patched)")
        return 0

    if OLD not in src:
        print("ERROR: target block not found", file=sys.stderr)
        return 1

    src = src.replace(OLD, NEW, 1)
    with io.open(PATH, "w", encoding="utf-8", newline="") as f:
        f.write(src)

    print("patched: rand4 added")
    return 0


if __name__ == "__main__":
    sys.exit(main())
