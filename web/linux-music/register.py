"""Register the metadata reader for exactly one unpacked Chromium extension."""
import argparse
import json
import os
import re
from pathlib import Path


def register(extension, profile):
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
        if json.loads(file.read_text()) != manifest:
            raise FileExistsError(f"Existing registration differs. Inspect {file} before replacing it.")
    else:
        with file.open("x") as f:
            json.dump(manifest, f, indent=2)
    return file


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("extension")
    config = Path(os.environ.get("XDG_CONFIG_HOME") or Path.home() / ".config")
    parser.add_argument("--profile", type=Path, default=config / "chromium",
                        help="Chromium user data directory, above Default")
    args = parser.parse_args()
    print(register(args.extension, args.profile))
