#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""One-shot full-file writer (runs on GitHub Actions runner)."""
import base64, gzip, io, json, os, subprocess, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
B64 = os.path.join(ROOT, "_v2sync", "patch.b64")

def sh(*a):
    r = subprocess.run(a, cwd=ROOT, capture_output=True, text=True)
    if r.returncode != 0:
        print("FAILED:", " ".join(a)); print(r.stdout); print(r.stderr); sys.exit(1)
    return r.stdout

def main():
    with io.open(B64, encoding="ascii") as fh:
        files = json.loads(gzip.decompress(base64.b64decode(fh.read())).decode("utf-8"))
    for rel, text in files.items():
        path = os.path.join(ROOT, rel)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with io.open(path, "w", encoding="utf-8", newline="") as fh:
            fh.write(text)
        print("WROTE %-46s %d bytes" % (rel, len(text)))
    for f in ["v2/drivecheck.js", "v2/drive.js", "assets/gdrive-token.js", "assets/gdrive.js"]:
        sh("node", "--check", f)
        print("OK", f)
    sh("git", "config", "user.name", "canon8741311")
    sh("git", "config", "user.email", "canon8741311@users.noreply.github.com")
    sh("git", "rm", "-r", "-q", "_v2sync")
    sh("git", "rm", "-q", ".github/workflows/apply-v2sync.yml")
    sh("git", "add", "-A")
    print(sh("git", "diff", "--cached", "--stat"))
    sh("git", "commit", "-m",
       "feat(drive): server-side token manager (cache/skew/single-flight/401-retry-once/fatal-no-retry)\n\n"
       "- Edge Function drive-token: memory cache, 90s skew, single-flight lock, 8s timeout,\n"
       "  exponential backoff on 429/5xx, invalid_grant/invalid_client never retried,\n"
       "  redacted logs, diag/status/selftest actions\n"
       "- assets/gdrive-token.js: 90s skew, fatal state stops retries, fatalState/clearFatal\n"
       "- assets/gdrive.js: 401 -> force refresh once -> retry once, fatal rethrown\n"
       "- v2/drive.js: fatal errors excluded from retry loop\n"
       "- v2/drivecheck.js: selftest button + token manager status rows")
    sh("git", "push", "origin", "HEAD:main")
    print("PUSHED")

if __name__ == "__main__":
    main()
