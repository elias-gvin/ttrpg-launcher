"""Publish a signed helper snapshot. The private key stays outside the checkout."""
import argparse
import base64
import json
from pathlib import Path
import runpy
import subprocess

src = Path(__file__).resolve().parent
public = src.parent / "app/public/linux"
verify = runpy.run_path(str(public / "music-helper.py"))["verify"]
target = public / "release.json"
parser = argparse.ArgumentParser()
parser.add_argument("--sign", type=int, metavar="VERSION")
args = parser.parse_args()
files = {name: (src / name).read_text() for name in ("host.py", "music-input")}
if args.sign is not None:
    if args.sign <= (verify(target.read_bytes())["version"] if target.exists() else 0):
        raise SystemExit("Choose a higher version")
    payload = json.dumps(dict(files, version=args.sign)).encode()
    key = Path.home() / ".local/share/ttrpg-ninja/linux-helper-preview.pem"
    signature = subprocess.check_output(["openssl", "dgst", "-sha256", "-sign", key], input=payload)
    data = json.dumps({k: base64.b64encode(v).decode() for k, v in
                       [("payload", payload), ("signature", signature)]}).encode()
    verify(data)
    target.write_bytes(data)
release = verify(target.read_bytes())
print("Verified release", release.pop("version"))
if release != files:
    raise SystemExit("Release differs from Linux helper sources")
