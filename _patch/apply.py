import base64, gzip, io, json, os, subprocess, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
B64 = os.path.join(ROOT, "_patch", "r94.b64")


def main():
    with io.open(B64, encoding="ascii") as fh:
        raw = gzip.decompress(base64.b64decode(fh.read())).decode("utf-8")
    files = json.loads(raw)
    for rel, content in files.items():
        p = os.path.join(ROOT, rel)
        d = os.path.dirname(p)
        if d and not os.path.isdir(d):
            os.makedirs(d)
        with io.open(p, "w", encoding="utf-8", newline="") as fh:
            fh.write(content)
        print("WROTE", rel, len(content))
    for rel in files:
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
