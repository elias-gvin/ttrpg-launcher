#!/usr/bin/env python3
"""Read-only Chromium Native Messaging host for the GM's dedicated music route."""
import base64
import configparser
import json
import os
import struct
import subprocess as sp
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import unquote, urlsplit
from uuid import uuid4

import dbus
from dbus.mainloop.glib import DBusGMainLoop
from gi.repository import GLib

VLC = "org.videolan.VLC"
SERVICE = "org.mpris.MediaPlayer2.vlc"
PATH = "/org/mpris/MediaPlayer2"
PLAYER = "org.mpris.MediaPlayer2.Player"
PROPS = "org.freedesktop.DBus.Properties"


def routed_player(graph):
    """Require one dedicated loopback pair and exactly one playback client."""
    nodes = {o["id"]: o["info"]["props"] for o in graph if o["type"].endswith(":Node")}
    sinks = [i for i, p in nodes.items() if p.get("node.name") == "ttrpg.music.sink"]
    inputs = [p for p in nodes.values() if p.get("node.description") == "TTRPG Music"]
    if len(sinks) != 1 or len(inputs) != 1:
        return None
    sink = nodes[sinks[0]]
    source = inputs[0]
    group = sink.get("node.link-group")
    if (not group or group != source.get("node.link-group") or sink.get("media.class") != "Audio/Sink"
            or source.get("node.name") != "ttrpg.music.source" or source.get("media.class") != "Audio/Source"):
        return None
    clients = {o["info"]["output-node-id"] for o in graph if o["type"].endswith(":Link")
               and o["info"]["input-node-id"] == sinks[0]}
    if len(clients) != 1:
        return None
    props = nodes.get(clients.pop(), {})
    if props.get("media.class") != "Stream/Output/Audio":
        return None
    app = props.get("pipewire.access.portal.app_id")
    instance = props.get("pipewire.access.portal.instance_id")
    if app or instance:
        return ("flatpak", str(instance)) if app == VLC and instance else None
    pid = props.get("application.process.id")
    if pid and props.get("application.process.binary") in ("vlc", "vlc.bin"):
        return "vlc", str(pid)


def identity(bus, owner):
    daemon = dbus.Interface(bus.get_object("org.freedesktop.DBus", "/org/freedesktop/DBus"),
                            "org.freedesktop.DBus")
    pid = daemon.GetConnectionUnixProcessID(owner, timeout=1)
    info = configparser.ConfigParser(interpolation=None)
    if info.read(f"/proc/{pid}/root/.flatpak-info"):
        if info.get("Application", "name", fallback=None) == VLC:
            return "flatpak", info.get("Instance", "instance-id", fallback=None)
        return None
    return "vlc", str(pid)


def thumbnail(url, cache):
    """Local VLC cache only. Give the decoder bounded bytes rather than a path or URL."""
    try:
        art = urlsplit(url)
        if art.scheme != "file" or art.netloc:
            return None
        file = Path(unquote(art.path)).resolve()
        if not file.is_relative_to(cache) or not file.is_file():
            return None
        with file.open("rb") as f:
            data = f.read(2_000_001)
        if len(data) > 2_000_000:
            return None
        if data.startswith(b"\x89PNG\r\n\x1a\n"):
            fmt = "png_pipe"
        elif data.startswith(b"\xff\xd8\xff"):
            fmt = "jpeg_pipe"
        else:
            return None
        jpeg = sp.check_output(["ffmpeg", "-loglevel", "error", "-max_alloc", "33554432",
                                "-f", fmt, "-i", "-", "-frames:v", "1", "-vf",
                                "scale=96:96:force_original_aspect_ratio=increase,crop=96:96",
                                "-q:v", "6", "-f", "mjpeg", "-"],
                               input=data, stderr=sp.DEVNULL, timeout=2)
        if jpeg and len(jpeg) <= 6000:
            return "data:image/jpeg;base64," + base64.b64encode(jpeg).decode("ascii")
    except (OSError, ValueError, RuntimeError, sp.SubprocessError):
        return None


def player_properties(bus, owner):
    return dbus.Interface(bus.get_object(owner, PATH), PROPS)


def read_track(bus, owner, player, options):
    props = player_properties(bus, owner)
    status = props.Get(PLAYER, "PlaybackStatus", timeout=1)
    details = options.get("details") is True
    if status == "Stopped":
        return ({"state": "stopped"} if details else {}), None, None
    if status not in ("Playing", "Paused"):
        return {}, None, None
    meta = props.Get(PLAYER, "Metadata", timeout=1)
    track = {}
    if details:
        track["state"] = str(status).lower()
        try:
            position = int(props.Get(PLAYER, "Position", timeout=1))
            if position >= 0:
                track["positionMs"] = position // 1000
        except (dbus.DBusException, TypeError, ValueError):
            pass  # Some players do not expose Position.
        for field in ("title", "artist", "album"):
            value = meta.get("xesam:" + field)
            if isinstance(value, list):
                value = ", ".join(s for s in value if isinstance(s, str))
            if isinstance(value, str) and value.strip():
                track[field] = value.strip()[:160]
    cover = None
    url = meta.get("mpris:artUrl")
    if options.get("cover") is True and url:
        root = (Path.home() / ".var/app" / VLC / "cache" if player[0] == "flatpak"
                else Path(os.environ.get("XDG_CACHE_HOME") or Path.home() / ".cache"))
        cover = str(url), root / "vlc/art"
    return track, meta.get("mpris:trackid"), cover


class TrackObservation:
    # The MPRIS item ID and local paths never leave the native host.
    def __init__(self):
        self.last = self.track_id = None

    def update(self, track, track_id, seek_ms=None):
        track = dict(track)
        if track.get("state") in ("playing", "paused"):
            if seek_ms is not None:
                track.update(movement="seek", positionMs=seek_ms, signal=uuid4().hex)
            elif track_id and self.track_id and self.track_id != track_id:
                track.update(movement="item", signal=uuid4().hex)
        self.track_id = track_id
        self.last = track


def send(track):
    data = json.dumps(track).encode()
    sys.stdout.buffer.write(struct.pack("=I", len(data)) + data)
    sys.stdout.buffer.flush()


def observe(options):
    DBusGMainLoop(set_as_default=True)
    loop = GLib.MainLoop()
    bus = dbus.SessionBus(private=True)
    bus.set_exit_on_disconnect(False)
    bus.call_on_disconnection(lambda _: loop.quit())
    pinned = owner = pending = None
    seek_ms = None
    observation = TrackObservation()
    cover_key = cover_future = cover_ready = last_sent = None

    def snapshot():
        nonlocal pinned, owner
        graph = json.loads(sp.check_output(["pw-dump"], timeout=2))
        player = routed_player(graph)
        if not player or (pinned and pinned != player):
            # VLC can remove its output ports at Stop. Confirm only playback
            # status from the same previously matched owner after a port loss.
            if owner and observation.last and "state" in observation.last:
                props = player_properties(bus, owner)
                status = props.Get(PLAYER, "PlaybackStatus", timeout=1)
                if status in ("Stopped", "Paused"):
                    return {"state": str(status).lower()}, None, None
            owner = None
            return {}, None, None
        pinned = player
        names = {bus.get_name_owner(name) for name in bus.list_names()
                 if name == SERVICE or name.startswith(SERVICE + ".")}
        matches = [name for name in names if identity(bus, name) == player]
        if len(matches) != 1:
            owner = None
            return {}, None, None
        owner = matches[0]
        return read_track(bus, owner, player, options)

    def publish():
        nonlocal last_sent
        payload = observation.last
        if cover_ready:
            payload = {**payload, "artwork": cover_ready}
        if payload != last_sent:
            send(payload)
            last_sent = payload

    def decoded(future):
        nonlocal cover_ready
        if future is cover_future:
            cover_ready = future.result()
            publish()
        return False

    def refresh():
        nonlocal pending, seek_ms, cover_key, cover_future, cover_ready
        pending = None
        try:
            track, track_id, cover = snapshot()
        except (OSError, ValueError, KeyError, configparser.Error, dbus.DBusException, sp.SubprocessError):
            track, track_id, cover = {}, None, None
        observation.update(track, track_id, seek_ms)
        seek_ms = None
        key = (track_id, cover) if cover else None
        if key != cover_key:
            cover_key, cover_ready = key, None
            if cover_future:
                cover_future.cancel()
            cover_future = executor.submit(thumbnail, *cover) if cover else None
            if cover_future:
                cover_future.add_done_callback(lambda future: GLib.idle_add(decoded, future))
        publish()
        return False

    def schedule():
        nonlocal pending
        if pending is None:
            pending = GLib.timeout_add(100, refresh)

    def changed(interface, updates, invalidated, sender=None):
        if interface == PLAYER and sender == owner and (
                {"Metadata", "PlaybackStatus"} & (set(updates) | set(invalidated))):
            schedule()

    def seeked(position, sender=None):
        nonlocal seek_ms
        if sender == owner and position >= 0 and options.get("details") is True:
            seek_ms = int(position) // 1000
            schedule()

    def renamed(name, _previous, _next):
        if name == SERVICE or name.startswith(SERVICE + "."):
            schedule()

    bus.add_signal_receiver(changed, "PropertiesChanged", PROPS, path=PATH, sender_keyword="sender")
    bus.add_signal_receiver(seeked, "Seeked", PLAYER, path=PATH, sender_keyword="sender")
    bus.add_signal_receiver(renamed, "NameOwnerChanged", "org.freedesktop.DBus",
                            bus_name="org.freedesktop.DBus")

    def closed(*_):
        loop.quit()
        return False

    def ports(fd, condition):
        if condition & GLib.IO_HUP or not os.read(fd, 65536):
            return closed()
        schedule()
        return True

    # No player controls or audio routing run in this process.
    with ThreadPoolExecutor(max_workers=1) as executor, sp.Popen(
            ["pw-link", "-ml"], stdout=sp.PIPE, stdin=sp.DEVNULL) as events:
        try:
            GLib.io_add_watch(0, GLib.PRIORITY_DEFAULT, GLib.IO_IN | GLib.IO_HUP, closed)
            GLib.io_add_watch(events.stdout.fileno(), GLib.PRIORITY_DEFAULT, GLib.IO_IN | GLib.IO_HUP, ports)
            refresh()
            loop.run()
        finally:
            if cover_future:
                cover_future.cancel()
            events.terminate()
            bus.close()


if __name__ == "__main__":
    size, = struct.unpack("=I", sys.stdin.buffer.read(4))
    if 0 < size <= 1024:
        options = json.loads(sys.stdin.buffer.read(size))
        if isinstance(options, dict) and (options.get("details") is True or options.get("cover") is True):
            observe(options)
