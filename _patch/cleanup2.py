import os, subprocess, sys, shutil

def sh(*a, check=True):
    print("+", " ".join(a), flush=True)
    r = subprocess.run(a, capture_output=True, text=True)
    print(r.stdout[-1500:], r.stderr[-1500:], flush=True)
    if check and r.returncode != 0:
        sys.exit("FAILED: " + " ".join(a))

sh("git", "config", "user.name", "dodafga")
sh("git", "config", "user.email", "dodafga@users.noreply.github.com")

if os.path.isdir("_patch"):
    shutil.rmtree("_patch", ignore_errors=True)
    print("removed _patch/", flush=True)

wf = ".github/workflows/apply-patch.yml"
if os.path.exists(wf):
    sh("git", "rm", "-q", wf, check=False)

sh("git", "add", "-A", check=False)
sh("git", "commit", "-m", "chore: remove one-time apply files", check=False)
sh("git", "push", "origin", "HEAD:main", check=False)
print("DONE", flush=True)
