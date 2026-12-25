"""Offline checks for source selection, consent and the local artwork boundary."""
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from host import VLC, TrackObservation, read_track, routed_player, thumbnail
from register import register


def node(index, name, kind, **props):
    return {"id": index, "type": "PipeWire:Interface:Node",
            "info": {"props": {"node.name": name, "media.class": kind, **props}}}


def link(index):
    return {"type": "PipeWire:Interface:Link", "info": {"input-node-id": 1, "output-node-id": index}}


def route():
    return [
        node(1, "ttrpg.music.sink", "Audio/Sink", **{"node.link-group": "pair"}),
        node(2, "ttrpg.music.source", "Audio/Source", **{
            "node.link-group": "pair", "node.description": "TTRPG Music"}),
        node(3, "VLC", "Stream/Output/Audio", **{
            "pipewire.access.portal.app_id": VLC, "pipewire.access.portal.instance_id": 321,
            "application.process.id": 2, "application.process.binary": "vlc.bin"}),
        link(3), link(3),
    ]


class Desktop(unittest.TestCase):
    def test_match_flatpak_instance_not_sandbox_pid(self):
        graph = route()
        self.assertEqual(routed_player(graph), ("flatpak", "321"))
        del graph[2]["info"]["props"]["pipewire.access.portal.instance_id"]
        self.assertIsNone(routed_player(graph))

    def test_competing_stream_or_duplicate_input_suppresses_metadata(self):
        self.assertIsNone(routed_player(route() + [node(4, "Browser", "Stream/Output/Audio"), link(4)]))
        self.assertIsNone(routed_player(route() + [
            node(5, "other", "Audio/Source", **{"node.description": "TTRPG Music"})]))

    def test_unrelated_route_or_no_links(self):
        graph = route()
        self.assertIsNone(routed_player(graph[:3]))
        graph[0]["info"]["props"]["node.link-group"] = "other"
        self.assertIsNone(routed_player(graph))

    def test_native_vlc_only(self):
        graph = route()
        props = {"application.process.id": 123, "application.process.binary": "vlc"}
        graph[2] = node(3, "VLC", "Stream/Output/Audio", **props)
        self.assertEqual(routed_player(graph), ("vlc", "123"))
        graph[2]["info"]["props"]["application.process.binary"] = "chromium"
        self.assertIsNone(routed_player(graph))

    @patch("host.dbus.Interface")
    @patch("host.thumbnail")
    def test_only_selected_fields_and_no_urls(self, art, interface):
        meta = {"xesam:title": "Song", "xesam:artist": ["A", "B"], "xesam:url": "private",
                "mpris:artUrl": "file:///private", "mpris:trackid": "/track/1"}
        interface.return_value.Get.side_effect = ["Playing", meta, "Playing", meta]
        self.assertEqual(read_track(interface, "owner", ("flatpak", "321"), {"details": True}),
                         ({"title": "Song", "artist": "A, B"}, "/track/1", None))
        track, track_id, cover = read_track(interface, "owner", ("flatpak", "321"), {"cover": True})
        self.assertEqual((track, track_id), ({}, "/track/1"))
        self.assertEqual(cover[0], "file:///private")
        art.assert_not_called()

    @patch("host.dbus.Interface")
    def test_confirmed_stop_is_distinct_from_pause_and_requires_detail_sharing(self, interface):
        interface.return_value.Get.side_effect = ["Stopped", "Paused", "Unknown", "Stopped"]
        player = ("flatpak", "321")
        self.assertEqual(read_track(interface, "owner", player, {"details": True}), ({"stopped": True}, None, None))
        for options in ({"details": True}, {"details": True}, {"cover": True}):
            self.assertEqual(read_track(interface, "owner", player, options), ({}, None, None))

    def test_only_observed_restarts_advance_the_playback_id(self):
        observer = TrackObservation()
        first = observer.update({"title": "Song"}, "/track/1")
        self.assertIsNone(observer.update({"title": "Song"}, "/track/1"))
        cover = observer.update({"title": "Song", "artwork": "jpeg"}, "/track/1")
        self.assertEqual(cover["playback"], first["playback"])
        replay = observer.update({"title": "Song", "artwork": "jpeg"}, "/track/1", restarted=True)
        self.assertNotEqual(replay["playback"], first["playback"])
        self.assertIsNone(observer.update({"title": "Song", "artwork": "jpeg"}, "/track/1"))
        next_track = observer.update({"title": "Song", "artwork": "jpeg"}, "/track/2")
        self.assertNotEqual(next_track["playback"], replay["playback"])
        self.assertEqual(observer.update({}, None), {})
        self.assertIsNone(observer.update({}, None))

    def test_stopped_track_keeps_its_playback_id_until_restart(self):
        observer = TrackObservation()
        first = observer.update({"title": "Song"}, "/track/1")
        self.assertEqual(observer.update({"stopped": True}, None),
                         {"stopped": True, "playback": first["playback"]})
        self.assertIsNone(observer.update({"stopped": True}, None))
        replay = observer.update({"title": "Song"}, "/track/1")
        self.assertNotEqual(replay["playback"], first["playback"])

    @patch("host.sp.check_output")
    def test_no_remote_or_outside_art_and_optional_decoder(self, decode):
        with tempfile.TemporaryDirectory() as tmp:
            cache = Path(tmp) / "art"
            cache.mkdir()
            file = Path(tmp) / "outside.png"
            file.write_bytes(b"\x89PNG\r\n\x1a\n")
            alias = cache / "alias.png"
            alias.symlink_to(file)
            for url in (alias.as_uri(), file.as_uri(), "https://example.test/cover", "file://host/a"):
                self.assertIsNone(thumbnail(url, cache))
            decode.assert_not_called()
            image = file.rename(cache / "cover.png")
            decode.side_effect = FileNotFoundError()
            self.assertIsNone(thumbnail(image.as_uri(), cache))
            decode.assert_called_once()

    def test_registration_is_restricted_and_does_not_replace_another_extension(self):
        with tempfile.TemporaryDirectory() as tmp:
            with self.assertRaises(ValueError):
                register("*", Path(tmp))
            manifest = register("a" * 32, Path(tmp))
            saved = manifest.read_bytes()
            with self.assertRaises(FileExistsError):
                register("b" * 32, Path(tmp))
            self.assertEqual(saved, manifest.read_bytes())


if __name__ == "__main__":
    unittest.main()
