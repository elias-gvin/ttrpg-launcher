"""Integration tests with real signatures and temporary per-user directories."""
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

public = Path(__file__).resolve().parents[1] / "app/public/linux"
spec = importlib.util.spec_from_file_location("updater", public / "music-helper.py")
u = importlib.util.module_from_spec(spec)
spec.loader.exec_module(u)


class Updates(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        home = Path(tmp.name)
        mock = patch.multiple(u, ROOT=home / "app", UNITS=home / "units", NATIVE=home / "native.json",
                              URL=(public / "release.json").as_uri())
        mock.start()
        self.addCleanup(mock.stop)
        self.release = u.download()

    def run_action(self, *args):
        with patch.object(sys, "argv", ["installer", *args]):
            u.main()

    def test_install(self):
        u.NATIVE.write_text('{"path":"old"}')
        real = subprocess.run
        calls = []

        def run(cmd, **kwargs):
            if cmd[0] == "systemctl":
                calls.append(cmd)
                return
            return real(cmd, **kwargs)

        with patch.object(subprocess, "run", run):
            with self.assertRaises(SystemExit):
                self.run_action()
            self.run_action("install", "--replace-registration")
            self.run_action("install")
        self.assertEqual(calls[-1], ["systemctl", "--user", "enable", "--now", u.NAME + ".timer"])
        self.assertEqual((u.ROOT / "original-registration.json").read_text(), '{"path":"old"}')
        native = json.loads(u.NATIVE.read_text())
        self.assertEqual(native["allowed_origins"], [u.ORIGIN])
        self.assertTrue(os.access(native["path"], os.X_OK))
        self.assertTrue(os.access(u.ROOT / "current/music-input", os.X_OK))
        self.assertEqual((u.UNITS / (u.NAME + ".timer")).read_text(), u.TIMER)
        self.assertEqual((u.ROOT / "updater.py").read_bytes(), (public / "music-helper.py").read_bytes())

    def test_update(self):
        self.run_action("update")
        old = u.ROOT / "current/host.py"
        initial = old.resolve()
        data = json.loads((public / "release.json").read_text())
        data["payload"] = "AAAA" + data["payload"][4:]
        with self.assertRaises(subprocess.CalledProcessError):
            u.verify(json.dumps(data))
        new = dict(self.release, version=self.release["version"] + 1)
        with self.assertRaises(subprocess.CalledProcessError):
            u.upgrade(dict(new, **{"music-input": "if"}))
        self.assertEqual(initial, old.resolve())
        u.upgrade(new)
        self.assertNotEqual(initial, old.resolve())
        self.assertTrue(initial.exists())
        self.run_action("update")
        self.assertNotEqual(initial, old.resolve())
        self.run_action("rollback")
        u.upgrade(new)
        self.assertEqual(initial, old.resolve())
        u.upgrade(dict(new, version=new["version"] + 1))
        self.assertTrue(initial.exists())
        self.assertFalse((u.ROOT / str(new["version"])).exists())


if __name__ == "__main__":
    unittest.main()
