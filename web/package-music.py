"""Sign the Linux preview locally. Only the CRX and feed go to Pages."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import zipfile

root = Path(__file__).resolve().parent
src = root / 'chromium-music'
out = root / 'app/public/extensions'
base = 'https://develop.ttrpg-ninja.pages.dev/extensions'
app = 'pdjbdkcgcbjmekapkbncnladpdjlaajb'
files = ['popup.css', 'popup.html', 'popup.js', 'tab.js', 'worker.js']
manifest = json.loads((src / 'manifest.json').read_text())
manifest['update_url'] = base + '/updates.xml'
version = manifest['version']
feed = f'''<?xml version="1.0" encoding="UTF-8"?>
<gupdate xmlns="http://www.google.com/update2/response" protocol="2.0">
  <app appid="{app}">
    <updatecheck codebase="{base}/music.crx" version="{version}" />
  </app>
</gupdate>
'''


def check():
    if (out / 'updates.xml').read_text() != feed:
        raise SystemExit('Stale music update feed')
    with zipfile.ZipFile(out / 'music.crx') as archive:
        if set(archive.namelist()) != {'manifest.json', *files} or json.loads(archive.read('manifest.json')) != manifest:
            raise SystemExit('Stale music manifest or unexpected contents')
        for name in files:
            if archive.read(name) != (src / name).read_bytes():
                raise SystemExit(f'Stale {name}. Bump the extension version and run python3 web/package-music.py')


def package():
    if (out / 'music.crx').exists():
        with zipfile.ZipFile(out / 'music.crx') as archive:
            old = json.loads(archive.read('manifest.json'))['version']
        if list(map(int, version.split('.'))) <= list(map(int, old.split('.'))):
            raise SystemExit('Increase the manifest version before signing')
    key = Path.home() / '.local/share/ttrpg-ninja/music-develop.pem'
    public = subprocess.check_output(['openssl', 'pkey', '-in', key, '-pubout', '-outform', 'DER'])
    digest = hashlib.sha256(public).hexdigest()[:32]
    if digest.translate(str.maketrans('0123456789abcdef', 'abcdefghijklmnop')) != app:
        raise SystemExit('Wrong preview signing key')
    with tempfile.TemporaryDirectory() as tmp:
        folder = Path(tmp) / 'music'
        folder.mkdir()
        for name in files:
            (folder / name).write_bytes((src / name).read_bytes())
        (folder / 'manifest.json').write_text(json.dumps(manifest, indent=2))
        subprocess.run(['chromium', '--headless', f'--user-data-dir={tmp}/profile',
                        f'--pack-extension={folder}', f'--pack-extension-key={key}'], check=True)
        (out / 'music.crx').write_bytes(folder.with_suffix('.crx').read_bytes())
        (out / 'updates.xml').write_text(feed)


if __name__ == '__main__':
    if len(sys.argv) == 1:
        package()
    elif sys.argv[1:] != ['--check']:
        raise SystemExit('Usage: python3 web/package-music.py [--check]')
    check()
