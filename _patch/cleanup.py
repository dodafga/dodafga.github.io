import io, os, subprocess
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
for rel in [".github/workflows/apply-r94.yml", ".github/workflows/cleanup-r94.yml",
            "_patch/apply.py", "_patch/r94.b64", "_patch/cleanup.py"]:
    p = os.path.join(ROOT, rel)
    if os.path.exists(p):
        os.remove(p)
        print("RM", rel)
subprocess.run(["git","config","user.email","bot@local"],cwd=ROOT)
subprocess.run(["git","config","user.name","r94-bot"],cwd=ROOT)
subprocess.run(["git","add","-A"],cwd=ROOT,check=True)
r=subprocess.run(["git","commit","-m","chore: remove one-shot r94 workflow and patch files"],cwd=ROOT,capture_output=True,text=True)
print(r.stdout,r.stderr)
subprocess.run(["git","push"],cwd=ROOT,check=True)
print("PUSHED")
