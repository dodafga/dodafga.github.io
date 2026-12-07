import os, subprocess, sys

def sh(*a, check=True):
    print("+", " ".join(a), flush=True)
    r = subprocess.run(a, capture_output=True, text=True)
    print(r.stdout[-1500:], r.stderr[-1500:], flush=True)
    if check and r.returncode != 0:
        sys.exit("FAILED: " + " ".join(a))

sh("git", "config", "user.name", "dodafga")
sh("git", "config", "user.email", "dodafga@users.noreply.github.com")
for p in [".github/workflows/apply-patch.yml", "_patch/apply.py"]:
    if os.path.exists(p):
        sh("git", "rm", "-q", p, check=False)
sh("git", "commit", "-m", "chore: remove one-time apply files", check=False)
sh("git", "push", "origin", "HEAD:main", check=False)
print("DONE", flush=True)
