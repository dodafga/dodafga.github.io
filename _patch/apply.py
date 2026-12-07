import os, subprocess, urllib.request, sys

FILES = {
    "v2/app.js": "https://static.teamily.ai/sites/d4831895-5cef-494e-8495-8673e51b43b9/documents/app/app.js?tk=c2l0ZTpkNDgzMTg5NS01Y2VmLTQ5NGUtODQ5NS04NjczZTUxYjQzYjkvZG9jdW1lbnRzL2FwcDoxNzk2Njc5MjU4.NjMyZDE3ZDE2Yzg1OWZjZjc4MzQ3N2I1ZjZmZWQ5ZTE",
    "v2/app.css": "https://static.teamily.ai/sites/d4831895-5cef-494e-8495-8673e51b43b9/documents/app_v2/app.css?tk=c2l0ZTpkNDgzMTg5NS01Y2VmLTQ5NGUtODQ5NS04NjczZTUxYjQzYjkvZG9jdW1lbnRzL2FwcF92MjoxNzk2Njc5MjU4.OWQ5YWM2ZjE1ZTMyMWY1NmMyMzBjYTVhZjY5NjkyZTk",
    "v2/index.html": "https://static.teamily.ai/sites/d4831895-5cef-494e-8495-8673e51b43b9/documents/index_v4/index.html?tk=c2l0ZTpkNDgzMTg5NS01Y2VmLTQ5NGUtODQ5NS04NjczZTUxYjQzYjkvZG9jdW1lbnRzL2luZGV4X3Y0OjE3OTY2NzkyNTg.OTc1NjFhODkwZDdhNDIzYzRjNTUxYjI4YTY5MjJiZjk",
}

for path, url in FILES.items():
    os.makedirs(os.path.dirname(path), exist_ok=True)
    req = urllib.request.Request(url, headers={"User-Agent": "curl/8"})
    data = urllib.request.urlopen(req, timeout=60).read()
    open(path, "wb").write(data)
    print(path, len(data))

js = open("v2/app.js", encoding="utf-8").read()
print("nosLocked count:", js.count("nosLocked"))
assert "nosLocked" in js, "app.js missing nosLocked"
assert len(js) > 50000, "app.js too small"

def run(*a):
    print("+", " ".join(a))
    subprocess.run(a, check=True)

run("git", "config", "user.name", "dodafga")
run("git", "config", "user.email", "dodafga@users.noreply.github.com")
run("git", "add", "v2/app.js", "v2/app.css", "v2/index.html")
run("git", "commit", "-m", "feat(v2): separate header and inspection-record blocks, add number dropdown")
run("git", "push", "origin", "HEAD:main")

# cleanup one-time files
for p in [".github/workflows/apply-v2-split.yml", "_patch/apply.py"]:
    if os.path.exists(p):
        run("git", "rm", "-q", p)
run("git", "commit", "-m", "chore: remove one-time apply files")
run("git", "push", "origin", "HEAD:main")
print("DONE")
