import gzip, io, json, os, subprocess, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
B64 = os.path.join(ROOT, "_patch", "r94.b64")


def load_spec():
    raw = io.open(B64, "rb").read()
    try:
        return json.loads(gzip.decompress(raw).decode("utf-8"))
    except Exception:
        pass
    import base64
    txt = raw.decode("ascii", "ignore").strip()
    return json.loads(gzip.decompress(base64.b64decode(txt)).decode("utf-8"))


def main():
    spec = load_spec()
    print("FILES", len(spec))
    for rel, v in spec.items():
        p = os.path.join(ROOT, rel)
        with io.open(p, encoding="utf-8", newline="") as fh:
            a = fh.read()
        if len(a) != v["len"]:
            print("LEN MISMATCH", rel, len(a), v["len"])
            sys.exit(1)
        res, pos = [], 0
        for i1, i2, new in v["ops"]:
            res.append(a[pos:i1])
            res.append(new)
            pos = i2
        res.append(a[pos:])
        out = "".join(res)
        with io.open(p, "w", encoding="utf-8", newline="") as fh:
            fh.write(out)
        print("PATCHED", rel, len(a), "->", len(out))
    for rel in spec:
        if rel.endswith(".js"):
            r = subprocess.run(["node", "--check", os.path.join(ROOT, rel)],
                               capture_output=True, text=True)
            if r.returncode != 0:
                print("SYNTAX FAIL", rel, r.stderr)
                sys.exit(1)
            print("SYNTAX OK", rel)
    subprocess.run(["git", "config", "user.email", "bot@local"], cwd=ROOT)
    subprocess.run(["git", "config", "user.name", "r94-bot"], cwd=ROOT)
    subprocess.run(["git", "add", "-A"], cwd=ROOT, check=True)
    r = subprocess.run(["git", "commit", "-m",
                        "fix(drive): apply guard, remove EL/dia, photo delete confirm, independent upload fields, exclude test keys"],
                       cwd=ROOT, capture_output=True, text=True)
    print(r.stdout, r.stderr)
    subprocess.run(["git", "push"], cwd=ROOT, check=True)
    print("PUSHED")


main()
