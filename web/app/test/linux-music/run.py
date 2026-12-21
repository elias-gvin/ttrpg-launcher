"""Reproduce the Linux music experiment without connecting to the desktop session."""

import cmath
import configparser
import json
import os
import select
import shutil
import signal
import subprocess as sp
import sys
import tempfile
import time
from array import array
from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack
from pathlib import Path
from urllib.parse import unquote, urlsplit

import dbus
from dbus.mainloop.glib import DBusGMainLoop
from gi.repository import GLib

VLC = "org.videolan.VLC"
SERVICE = "org.mpris.MediaPlayer2.vlc"
PATH = "/org/mpris/MediaPlayer2"
PLAYER = "org.mpris.MediaPlayer2.Player"
PROPERTIES = "org.freedesktop.DBus.Properties"


def output(*args):
    return sp.check_output(args, timeout=8, text=True)


def wait_for(check, reason):
    deadline = time.monotonic() + 6
    while time.monotonic() < deadline:
        if result := check():
            return result
        time.sleep(0.05)
    raise TimeoutError(reason)


def stop(proc):
    if proc.poll() is None:
        os.killpg(proc.pid, signal.SIGTERM)
        try:
            proc.wait(timeout=2)
        except sp.TimeoutExpired:
            os.killpg(proc.pid, signal.SIGKILL)
            proc.wait()


def isolate(home, start, desktop=False):
    chrome = os.getenv("CHROME") or shutil.which("chromium")
    if not chrome:
        raise RuntimeError("Set CHROME to your Chromium executable")
    env = dict(PATH=os.environ["PATH"], USER=os.environ["USER"], CHROME=chrome, LANG="C.UTF-8",
               HOME=home, XDG_RUNTIME_DIR=home, XDG_CONFIG_HOME=home + "/config",
               XDG_CACHE_HOME=home + "/cache", XDG_DATA_HOME=home + "/data",
               XDG_STATE_HOME=home + "/state", GIO_USE_VFS="local",
               DBUS_SESSION_BUS_ADDRESS="unix:path=" + home + "/bus",
               PIPEWIRE_RUNTIME_DIR=home, PIPEWIRE_REMOTE="pipewire-0",
               PULSE_SERVER="unix:" + home + "/pulse/native", PULSE_RUNTIME_PATH=home + "/pulse",
               PULSE_SINK="speakers")
    os.environ.clear()
    os.environ.update(env)
    start("dbus-daemon", "--session", "--nofork", "--address=" + env["DBUS_SESSION_BUS_ADDRESS"])
    start("pipewire")
    wait_for(lambda: Path(home, "pipewire-0").is_socket(), "PipeWire startup")
    start("wireplumber", "--profile=policy")  # no hardware monitors
    start("pipewire-pulse")
    wait_for(lambda: Path(home, "pulse/native").is_socket(), "PulseAudio compatibility socket")
    output("pactl", "load-module", "module-null-sink", "sink_name=speakers", "channels=2")
    if desktop:
        start(Path(__file__).resolve().parents[3] / "linux-music/music-input")
        wait_for(lambda: "ttrpg.music.source" in output("pactl", "list", "short", "sources"), "desktop input")
        return
    start("pw-loopback", "-n", "ninja", "-c", "2",
          "-i", "node.name=ninja.tap node.autoconnect=false node.dont-reconnect=true",
          "-o", 'node.name=ninja.source node.description="TTRPG Music" '
                'media.class=Audio/Source node.virtual=true priority.session=1')
    wait_for(lambda: "ninja.source" in output("pactl", "list", "short", "sources"), "music input")


def play_fixtures(home, start, sink="speakers"):
    music = Path(home, "music")
    music.mkdir()
    songs = []
    for hz, title in [(440, "First"), (554, "Second"), (660, "Third"), (920, None), (1330, None)]:
        file = music / (title + ".flac") if title else Path(home, f"{hz}.wav")
        if title:
            songs.append(file)
        cover = ["-f", "lavfi", "-i", "color=c=blue:s=96x96:d=0.04", "-c:v", "png",
                 "-disposition:v", "attached_pic"] if title == "Second" else []
        output("ffmpeg", "-loglevel", "error", "-f", "lavfi", "-i",
               f"sine=frequency={hz}:duration={30 if title else 4}:sample_rate=48000", *cover, "-ac", "2",
               "-metadata", "title=" + (title or "Tab"), "-metadata", "artist=Lab",
               "-metadata", "album=Test album", file)
    start("flatpak", "run", "--die-with-parent", "--no-documents-portal", "--no-a11y-bus",
          "--unshare=network", "--nosocket=x11", "--nodevice=all", "--nofilesystem=host:reset",
          f"--filesystem={music}:ro", "--env=XDG_CONFIG_HOME=/tmp/config",
          "--env=XDG_CACHE_HOME=/tmp/cache", "--env=XDG_DATA_HOME=/tmp/data",
          f"--env=PULSE_SINK={sink}", "--command=vlc", VLC, "-I", "dummy", "--extraintf=dbus",
          "--ignore-config", "--no-one-instance", "--no-video", "--aout=pulse",
          "--no-media-library", "--no-metadata-network-access", *songs)


def verify_background_audio():
    # Positive control. A quiet receiver proves little if Chromium muted both test tabs.
    pcm = sp.check_output(["ffmpeg", "-loglevel", "error", "-f", "pulse", "-i", "speakers.monitor",
                           "-t", "0.5", "-ac", "1", "-ar", "8000", "-f", "s16le", "-"], timeout=5)
    samples = array("h", pcm)
    for hz in (920, 1330):
        wave = -2j * cmath.pi * hz / 8000
        peak = abs(sum(x * cmath.exp(wave * i) for i, x in enumerate(samples))) / len(samples)
        if peak < 100:
            raise RuntimeError(f"Missing control tone on the virtual speakers ({hz} Hz)")
    print("Both Chromium tabs audible on the virtual speakers")


def nodes(graph):
    return {o["id"]: o["info"]["props"] for o in graph if o["type"].endswith(":Node")}


def instance(props):
    app = props.get("pipewire.access.portal.app_id")
    key = props.get("pipewire.access.portal.instance_id")
    return (app, str(key)) if app and key else None


def mirror(events):
    # Listen for audio ports independently of MPRIS. Re-read the graph because VLC
    # can recycle a numeric port ID for another channel on the next song.
    selected = previous = None
    while os.read(events.fileno(), 65536):
        graph = json.loads(output("pw-dump"))
        devices = nodes(graph)
        matches = [(i, p) for i, p in devices.items()
                   if p.get("media.class") == "Stream/Output/Audio"
                   and (key := instance(p)) and key[0] == VLC and (not selected or key == selected)]
        if len(matches) != 1:
            continue
        source, props = matches[0]
        if props["object.serial"] == previous:
            continue
        tap = next(i for i, p in devices.items() if p.get("node.name") == "ninja.tap")
        ports = {(p["node.id"], p["port.name"]): str(o["id"]) for o in graph
                 if o["type"].endswith(":Port") for p in [o["info"]["props"]]}
        links = [(ports.get((source, "output_" + ch)), ports.get((tap, "input_" + ch)))
                 for ch in ("FL", "FR")]
        if all(src and dst for src, dst in links):
            for src, dst in links:
                output("pw-link", src, dst)
            selected, previous = instance(props), props["object.serial"]
            yield selected


def player_instance(bus, owner):
    pid = dbus.Interface(
        bus.get_object("org.freedesktop.DBus", "/org/freedesktop/DBus"), "org.freedesktop.DBus"
    ).GetConnectionUnixProcessID(owner)
    info = configparser.ConfigParser(interpolation=None)
    if info.read(f"/proc/{pid}/root/.flatpak-info"):
        return info["Application"]["name"], info["Instance"]["instance-id"]


def thumbnail(url):
    # Test fixtures only. Never fetch a remote URL or open an arbitrary path from a player.
    art = urlsplit(url)
    if art.scheme != "file" or art.netloc:
        return None
    cache = Path.home() / ".var/app" / VLC / "cache/vlc/art"
    file = Path(unquote(art.path)).resolve()
    if not file.is_relative_to(cache) or not file.is_file() or file.stat().st_size > 65536:
        return None
    jpeg = sp.check_output(["ffmpeg", "-loglevel", "error", "-f", "png_pipe", "-i", "-",
                            "-frames:v", "1", "-vf", "scale=96:96", "-f", "mjpeg", "-"],
                           input=file.read_bytes(), timeout=3)
    return jpeg if len(jpeg) <= 6000 else None


def run(start, selected):
    browser = start("node", Path(__file__).with_name("chromium.mjs"), stdin=sp.PIPE, stdout=sp.PIPE,
                    stderr=None, text=True)

    def measure(hz):
        print(hz, file=browser.stdin, flush=True)
        if not select.select([browser.stdout], [], [], 20)[0]:
            raise TimeoutError("Chromium measurement")
        line = browser.stdout.readline()
        if not line:
            raise RuntimeError("Chromium exited before reporting levels")
        levels = json.loads(line)
        print("WebRTC receiver [440, 554, 660, 920, 1330] Hz, dB", levels, flush=True)

    measure(440)  # Audio alone, before the metadata client connects.
    verify_background_audio()
    DBusGMainLoop(set_as_default=True)
    control = dbus.SessionBus()
    player = dbus.Interface(control.get_object(SERVICE, PATH), PLAYER)
    bus = dbus.SessionBus(private=True)
    bus.set_exit_on_disconnect(False)
    names = [name for name in bus.list_names() if name.startswith("org.mpris.MediaPlayer2.")]
    print("Chromium MPRIS players for two active tabs", sum("chromium" in name for name in names))
    owners = {bus.get_name_owner(name) for name in names}
    matches = [owner for owner in owners if player_instance(bus, owner) == selected]
    assert matches == [bus.get_name_owner(SERVICE)], "ambiguous MPRIS source"
    props = dbus.Interface(bus.get_object(matches[0], PATH), PROPERTIES)
    current = None

    def clear(_bus):
        nonlocal current
        current = None
        print("Metadata observer disconnected. Track cleared.")

    bus.call_on_disconnection(clear)

    def refresh():
        nonlocal current
        metadata = props.Get(PLAYER, "Metadata")
        track = (str(metadata.get("xesam:title", "")), ", ".join(metadata.get("xesam:artist", [])),
                 str(metadata.get("xesam:album", "")))
        art = thumbnail(str(metadata.get("mpris:artUrl", "")))
        current = (*track, bool(art))
        print("MPRIS", track, f"{len(art)} byte JPEG" if art else "no cover")

    def changed(interface, updates, invalidated):
        if interface == PLAYER and ("Metadata" in updates or "Metadata" in invalidated):
            refresh()

    subscription = props.connect_to_signal("PropertiesChanged", changed)
    refresh()
    assert current == ("First", "Lab", "Test album", False)
    player.Next()
    measure(554)

    def received(expected):
        while GLib.MainContext.default().iteration(False):
            pass
        return current == expected

    wait_for(lambda: received(("Second", "Lab", "Test album", True)), "MPRIS track change and cover")
    subscription.remove()
    bus.close()
    wait_for(lambda: received(None), "MPRIS disconnect")
    measure(554)
    player.Next()
    measure(660)
    player.Stop()
    measure(0)  # No tab should replace a stopped VLC stream.
    verify_background_audio()
    browser.stdin.close()
    if browser.wait(timeout=5):
        raise RuntimeError("Chromium failed")


if __name__ == "__main__":
    # Unwind the ExitStack even when a test runner cancels the parent process.
    signal.signal(signal.SIGTERM, lambda sig, _frame: sys.exit(128 + sig))
    with tempfile.TemporaryDirectory(prefix="ninja-audio-", dir="/tmp") as tmp, ExitStack() as stack:
        def launch(*args, **kwargs):
            kwargs.setdefault("stderr", sp.DEVNULL)
            proc = sp.Popen(args, start_new_session=True, **kwargs)
            stack.callback(stop, proc)
            return proc

        desktop = "--desktop" in sys.argv
        isolate(tmp, launch, desktop)
        if desktop or "--tab" in sys.argv:
            os.chdir(Path(__file__).resolve().parents[2])
            if desktop:
                play_fixtures(tmp, launch, "ttrpg.music.sink")
            else:
                os.environ["LONG_MUSIC_TEST"] = "1"
            browser = launch("node", "test/music-extension.mjs", "--desktop" if desktop else "--tab", stderr=None)
            sys.exit(browser.wait(timeout=100))
        play_fixtures(tmp, launch)
        # A separate worker follows PipeWire changes even when nobody reads D-Bus.
        monitor = launch("pw-link", "-mo", stdout=sp.PIPE)
        links = mirror(monitor.stdout)
        with ThreadPoolExecutor(max_workers=1) as pool:
            try:
                selected = pool.submit(next, links).result(timeout=8)
                watching = pool.submit(list, links)
                run(launch, selected)
            finally:
                stop(monitor)
            watching.result()
