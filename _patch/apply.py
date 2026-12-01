import base64, gzip, io, json, os, subprocess, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PD = os.path.join(ROOT, "_patch")


def sh(*a):
    r = subprocess.run(a, cwd=ROOT, capture_output=True, text=True)
    if r.returncode:
        print("FAIL", a); print(r.stdout); print(r.stderr); sys.exit(1)
    return r.stdout


b64 = "".join(
    io.open(os.path.join(PD, "seg%d.txt" % i), encoding="ascii").read().strip()
    for i in (1, 2, 3, 4, 5, 6)
)
print("b64 len =", len(b64))
patches = json.loads(gzip.decompress(base64.b64decode(b64)).decode("utf-8"))
print("files =", len(patches))

changed = []
for rel, ops in patches.items():
    p = os.path.join(ROOT, rel)
    t = io.open(p, encoding="utf-8").read()
    b = t
    for i1, i2, rep in reversed(ops):
        t = t[:i1] + rep + t[i2:]
    if t == b:
        print("NOCHANGE", rel); continue
    io.open(p, "w", encoding="utf-8", newline="").write(t)
    changed.append(rel)
    print("PATCHED", rel, len(ops))

if not changed:
    print("nothing to do"); sys.exit(0)

sh("git", "config", "user.name", "teamily-agent")
sh("git", "config", "user.email", "agent@teamily.ai")
sh("git", "add", "-A")
sh("git", "commit", "-m", "feat: drive cards merge + desktop tighten, progress daily default, make filename fixed, auto reconcile, auto-fill EL/dia, pile data backup+rescue")
sh("git", "push", "origin", "HEAD:main")
print("PUSHED", len(changed))

sh("git", "rm", "-r", "--quiet", "_patch")
sh("git", "rm", "--quiet", ".github/workflows/apply-patch.yml")
sh("git", "commit", "-m", "chore: cleanup one-shot patch")
sh("git", "push", "origin", "HEAD:main")
print("CLEANED")
