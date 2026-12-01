#!/usr/bin/env python3
"""One-shot patch: pile data protection (merge on load/save/pull/push)."""
import base64, gzip, json, io, hashlib, sys, os

SPEC_B64 = (
    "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"
)

def main():
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    spec = json.loads(gzip.decompress(base64.b64decode(SPEC_B64)).decode("utf-8"))
    changed = []
    for rel, v in spec.items():
        p = os.path.join(root, rel)
        t = io.open(p, encoding="utf-8").read()
        i = t.find(v["start"])
        if i < 0:
            print("MISS start", rel); return 1
        if v["end"]:
            j = t.find(v["end"], i)
            if j < 0:
                print("MISS end", rel); return 1
        else:
            j = i + len(v["start"])
        out = t[:i] + v["new"] + t[j:]
        h = hashlib.sha256(out.encode()).hexdigest()
        ok = (h == v["sha"])
        print("PATCHED", rel, len(out), h[:16], "OK" if ok else "SHA-MISMATCH")
        if not ok:
            return 1
        io.open(p, "w", encoding="utf-8", newline="").write(out)
        changed.append(rel)
    print("ALL OK", len(changed))
    return 0

if __name__ == "__main__":
    sys.exit(main())
