#!/usr/bin/env python3
"""Per-user installer and signed preview updater for the Chromium VLC bridge."""
import argparse
import base64
import fcntl
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import urllib.request

PUBLIC = b"""-----BEGIN PUBLIC KEY-----
MIIBojANBgkqhkiG9w0BAQEFAAOCAY8AMIIBigKCAYEArruc/a32upMFOZ5K0Lk1
qMZcfmPQaSyBI2SzFid1Pehum2+2xwxUUWsrVfAKLzaTSTvXj1WM17A9K+3G7LIl
+K1gDqDUPnUoTWQdjJnCbXp2b+pXpNJlG5uj3LbjwECrhs/izlgbGwnzd1M1+IJv
LwLN+9emyoV68Jfg9QskJCfBdNRO8UVe9MEAr6NkcPNKIqdxqEv/ygrqyb9bSHVp
N90Pyef3GTikS+dcIy4ZphhliQnWpzmYDnWcYBAO/hYxRcYN+hOoIr7dWxuy0MUG
IGghMw4hqxAfQvlJy6XCIQqnFHpKrmidRtphA8iHWoYF4iEVyQygALqoQXRWZGq9
9td3zJUrNQIi85j/qe8K8DIOMe9otXjWG8cj6eRZkpGCmB9CyOLXIx9kOFr9+cYV
Lu1l0DHEzVkcMghi1jkSUoJ4PlhdRjxJhkXj+xO0YovhI1PPTZUwnoKfRqfNeedj
8mA4eUy+C17ll264hP79xRvdDJE6LfFQ6fqun9+jAjhBAgMBAAE=
-----END PUBLIC KEY-----
"""
URL = "https://develop.ttrpg-ninja.pages.dev/linux/release.json"
ROOT = Path.home() / ".local/share/ttrpg-ninja/linux-music"
CONFIG = Path(os.environ.get("XDG_CONFIG_HOME") or Path.home() / ".config")
UNITS = CONFIG / "systemd/user"
NAME = "ttrpg-music-update"
NATIVE = CONFIG / "chromium/NativeMessagingHosts/ninja.ttrpg.music.json"
ORIGIN = "chrome-extension://pdjbdkcgcbjmekapkbncnladpdjlaajb/"
SERVICE = """[Unit]
Description=Check signed TTRPG.Ninja VLC preview updates

[Service]
Type=oneshot
ExecStart=/usr/bin/python3 -I "%h/.local/share/ttrpg-ninja/linux-music/updater.py" update
NoNewPrivileges=yes
TimeoutStartSec=90
"""
TIMER = """[Unit]
Description=Daily TTRPG.Ninja VLC preview update

[Timer]
OnCalendar=daily
RandomizedDelaySec=30min
Persistent=true

[Install]
WantedBy=timers.target
"""


def write(path, data, mode=0o600):
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as tmp:
        tmp.write(data)
        os.fchmod(tmp.fileno(), mode)
    os.replace(tmp.name, path)


def verify(data):
    envelope = json.loads(data)
    payload = base64.b64decode(envelope["payload"], validate=True)
    signature = base64.b64decode(envelope["signature"], validate=True)
    with tempfile.TemporaryDirectory() as work:
        key, sig = Path(work) / "key", Path(work) / "sig"
        key.write_bytes(PUBLIC)
        sig.write_bytes(signature)
        subprocess.run(["openssl", "dgst", "-sha256", "-verify", key, "-signature", sig],
                       input=payload, check=True, stdout=subprocess.DEVNULL)
    release = json.loads(payload)
    if type(release["version"]) is not int or release["version"] < 1:
        raise ValueError("Invalid version")
    return release


def download():
    with urllib.request.urlopen(URL, timeout=20) as response:
        return verify(response.read(1024 * 1024))


def select(version):
    link = ROOT / ".next"
    link.unlink(missing_ok=True)
    link.symlink_to(str(version))
    link.replace(ROOT / "current")


def upgrade(release):
    version = release["version"]
    current = ROOT / "current"
    active = int(current.readlink().name) if current.is_symlink() else 0
    previous = ROOT / "previous"
    old = int(previous.read_text()) if previous.exists() else 0
    skipped = ROOT / "skipped"
    rejected = int(skipped.read_text()) if skipped.exists() else 0
    if version <= max(active, rejected):
        print(f"Active release {active}. No newer release.")
        return
    with tempfile.TemporaryDirectory(dir=ROOT) as temp:
        stage = Path(temp)
        for file in ("host.py", "music-input"):
            write(stage / file, release[file].encode(), 0o700)
        subprocess.run(["/usr/bin/python3", "-I", "-B", "-c",
                        "import runpy,sys; runpy.run_path(sys.argv[1])", stage / "host.py"], check=True)
        subprocess.run(["/bin/sh", "-n", stage / "music-input"], check=True)
        destination = ROOT / str(version)
        if destination.exists():
            # A previous attempt may have exited between staging and switching.
            if destination.is_symlink() or any((destination / name).read_bytes() != (stage / name).read_bytes()
                                              for name in ("host.py", "music-input")):
                raise ValueError("Unexpected release directory")
        else:
            stage.rename(destination)
    if active:
        write(previous, str(active).encode())
    select(version)
    for obsolete in {old, rejected} - {0, active, version}:
        folder = ROOT / str(obsolete)
        if folder.is_dir() and not folder.is_symlink():
            for name in ("host.py", "music-input"):
                (folder / name).unlink(missing_ok=True)
            if not any(folder.iterdir()):
                folder.rmdir()
    print(f"Installed release {version}")


def install(replace):
    missing = [name for name in ("openssl", "systemctl", "pw-loopback", "pw-link", "pw-dump")
               if not shutil.which(name)]
    if missing:
        raise SystemExit("Install missing commands: " + ", ".join(missing))
    subprocess.run(["systemctl", "--user", "show-environment"], stdout=subprocess.DEVNULL, check=True)
    manifest = dict(name="ninja.ttrpg.music", type="stdio", description="TTRPG.Ninja VLC preview",
                    path=str(ROOT / "current/host.py"), allowed_origins=[ORIGIN])
    if NATIVE.exists() and json.loads(NATIVE.read_bytes()) != manifest:
        if not replace:
            raise SystemExit(f"Existing registration: {NATIVE}. Review before using --replace-registration.")
        backup = ROOT / "original-registration.json"
        if backup.exists() and backup.read_bytes() != NATIVE.read_bytes():
            raise SystemExit(f"Backup already exists: {backup}. Review the registration manually.")
        write(backup, NATIVE.read_bytes())
    upgrade(download())
    write(ROOT / "updater.py", Path(__file__).read_bytes())
    write(NATIVE, json.dumps(manifest, indent=2).encode())
    write(UNITS / (NAME + ".service"), SERVICE.encode())
    write(UNITS / (NAME + ".timer"), TIMER.encode())
    subprocess.run(["systemctl", "--user", "daemon-reload"], check=True)
    subprocess.run(["systemctl", "--user", "enable", "--now", NAME + ".timer"], check=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["install", "update", "rollback"], default="install", nargs="?")
    parser.add_argument("--replace-registration", action="store_true")
    args = parser.parse_args()
    ROOT.mkdir(mode=0o700, parents=True, exist_ok=True)
    with (ROOT / "lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        if args.action == "install":
            install(args.replace_registration)
        elif args.action == "update":
            upgrade(download())
        else:
            previous = ROOT / "previous"
            if not previous.exists():
                raise SystemExit("No previous release")
            version = int(previous.read_text())
            if not (ROOT / str(version) / "host.py").is_file():
                raise SystemExit("Previous release missing")
            current = int((ROOT / "current").readlink().name)
            if current == version:
                raise SystemExit("Previous release already active")
            write(ROOT / "skipped", str(current).encode())
            select(version)
            print(f"Restored release {version}. Updates resume with the next newer release.")


if __name__ == "__main__":
    main()
