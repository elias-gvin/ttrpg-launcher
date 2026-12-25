"""Register the metadata reader for exactly one Chromium extension."""
import argparse
import json
import os
import re
import tempfile
from pathlib import Path


PREVIEW = "pdjbdkcgcbjmekapkbncnladpdjlaajb"


def register(extension, profile, *, migrate=False):
    if not re.fullmatch("[a-p]{32}", extension):
        raise ValueError("Expected the extension ID shown by chrome://extensions")
    manifest = {
        "name": "ninja.ttrpg.music",
        "description": "Optional TTRPG.Ninja desktop track details",
        "path": str(Path(__file__).resolve().with_name("host.py")),
        "type": "stdio",
        "allowed_origins": [f"chrome-extension://{extension}/"],
    }
    folder = profile / "NativeMessagingHosts"
    folder.mkdir(mode=0o700, parents=True, exist_ok=True)
    file = folder / (manifest["name"] + ".json")
    if file.exists():
        old = json.loads(file.read_text())
        if old == manifest:
            return file
        if not (migrate and extension == PREVIEW and isinstance(old, dict)
                and {**old, "allowed_origins": manifest["allowed_origins"]} == manifest):
            raise FileExistsError(f"Existing registration differs. Inspect {file} before replacing it.")
        with tempfile.NamedTemporaryFile("w", dir=folder, delete=False) as tmp:
            json.dump(manifest, tmp, indent=2)
        os.replace(tmp.name, file)
    else:
        with file.open("x") as f:
            json.dump(manifest, f, indent=2)
    return file


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("extension", nargs="?")
    parser.add_argument("--preview", action="store_true",
                        help="Register the signed preview and replace the old ID for this same helper")
    config = Path(os.environ.get("XDG_CONFIG_HOME") or Path.home() / ".config")
    parser.add_argument("--profile", type=Path, default=config / "chromium",
                        help="Chromium user data directory, above Default")
    args = parser.parse_args()
    if bool(args.extension) == args.preview:
        parser.error("Choose either EXTENSION_ID or --preview")
    print(register(PREVIEW if args.preview else args.extension, args.profile, migrate=args.preview))
