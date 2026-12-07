import os, subprocess, sys

def sh(*a, check=True):
    print("+", " ".join(a), flush=True)
    r = subprocess.run(a, capture_output=True, text=True)
    print(r.stdout[-3000:], r.stderr[-3000:], flush=True)
    if check and r.returncode != 0:
        sys.exit("FAILED: " + " ".join(a))
    return r

# The correct v2/app.js already exists in history at 1f684c50 (60,556 bytes, has nosLocked).
sh("git", "checkout", "1f684c50", "--", "v2/app.js")

size = os.path.getsize("v2/app.js")
print("v2/app.js size:", size, flush=True)
if size < 50000:
    sys.exit("app.js too small: %d" % size)

js = open("v2/app.js", encoding="utf-8").read()
print("nosLocked:", js.count("nosLocked"), flush=True)
if "nosLocked" not in js:
    sys.exit("app.js missing nosLocked")

sh("git", "config", "user.name", "dodafga")
sh("git", "config", "user.email", "dodafga@users.noreply.github.com")
sh("git", "add", "v2/app.js")
sh("git", "commit", "-m", "fix(v2): restore app.js (was corrupted by placeholder)", check=False)
sh("git", "push", "origin", "HEAD:main")

for p in [".github/workflows/apply-patch.yml", "_patch/apply.py"]:
    if os.path.exists(p):
        sh("git", "rm", "-q", p, check=False)
sh("git", "commit", "-m", "chore: remove one-time apply files", check=False)
sh("git", "push", "origin", "HEAD:main", check=False)
print("DONE", flush=True)
