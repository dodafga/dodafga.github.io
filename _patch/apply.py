import os, subprocess, sys

FILES = {
    "v2/app.js": "https://static.teamily.ai/sites/d4831895-5cef-494e-8495-8673e51b43b9/documents/app/app.js",
    "v2/index.html": "https://static.teamily.ai/sites/d4831895-5cef-494e-8495-8673e51b43b9/documents/index_v4/index.html",
}

def sh(*a, check=True):
    print("+", " ".join(a), flush=True)
    r = subprocess.run(a, capture_output=True, text=True)
    print(r.stdout[-2000:], r.stderr[-2000:], flush=True)
    if check and r.returncode != 0:
        sys.exit("FAILED: " + " ".join(a))
    return r

for path, url in FILES.items():
    os.makedirs(os.path.dirname(path), exist_ok=True)
    sh("curl", "-fsSL", "--retry", "3", "-o", path, url)
    size = os.path.getsize(path)
    print(path, size, flush=True)
    if size < 1000:
        sys.exit("too small: " + path)

js = open("v2/app.js", encoding="utf-8").read()
print("nosLocked:", js.count("nosLocked"), flush=True)
if "nosLocked" not in js:
    sys.exit("app.js missing nosLocked")

sh("git", "config", "user.name", "dodafga")
sh("git", "config", "user.email", "dodafga@users.noreply.github.com")
sh("git", "add", "v2/app.js", "v2/index.html")
sh("git", "commit", "-m", "feat(v2): separate header and inspection-record blocks, add number dropdown", check=False)
sh("git", "push", "origin", "HEAD:main")

for p in [".github/workflows/apply-patch.yml", "_patch/apply.py"]:
    if os.path.exists(p):
        sh("git", "rm", "-q", p, check=False)
sh("git", "commit", "-m", "chore: remove one-time apply files", check=False)
sh("git", "push", "origin", "HEAD:main", check=False)
print("DONE", flush=True)
