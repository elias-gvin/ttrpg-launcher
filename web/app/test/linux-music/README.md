# Linux music experiment

Can a GM share an already playing VLC instance, keep hearing it locally and add track details only when available? This lab tests the audio path through a local WebRTC receiver and observes metadata separately in Python. It makes no changes to the site, the extension or the desktop audio configuration.

## Reproduce

From `web/app`, with the app's npm dependencies installed, run

```sh
python3 test/linux-music/run.py
```

The test needs a Linux user session capable of running Flatpak, a system install of `org.videolan.VLC`, Chromium (`CHROME` can set its path), Node, Python 3.9+ with dbus-python and PyGObject, `dbus-daemon`, PipeWire with its PulseAudio server and CLI tools, WirePlumber with the `policy` profile, `pactl` and FFmpeg with PulseAudio support. Use a regular user. The script runs its own D-Bus, PipeWire and [WirePlumber policy](https://pipewire.pages.freedesktop.org/wireplumber/daemon/multi_instance.html) in a temporary home. It generates every test signal locally. No room, microphone, extension or dev server is needed.

## Extension checks

Run these separately, also from `web/app`. They use port 5473 and the actual GM UI. The test substitutes local methods for room join and network publication. The command above tests the real audio transport separately.

- `python3 test/linux-music/run.py --desktop` runs the [dedicated input and host](../../../linux-music/README.md), registers Native Messaging only in a disposable browser profile and checks the same outgoing stream through missing provider, cover change, ambiguous routing, detach, reconnect and extension uninstall. This also needs `paplay` and `dbus-send`.
- `python3 test/linux-music/run.py --tab` uses real Chromium tab capture. The Media Session getter throws for 35 seconds. The same audio must survive, recover the next track even if the table misses its first update, tolerate broken artwork and stop on navigation.

## What the original experiment checks

1. VLC plays a 440 Hz file through virtual speakers. The test mirrors only that instance's stereo output into a [PipeWire loopback](https://docs.pipewire.org/page_man_pw-loopback_1.html) named **TTRPG Music**. Its capture side has auto-connect disabled.
2. Chromium plays 920 Hz and 1330 Hz in two other tabs. A separate measurement on the virtual speakers confirms both are audible. The app's [device selection, capture, mix and Opus settings](../../src/rtc/music.ts) feed one local WebRTC connection. The receiver must hear 440 Hz before the metadata reader starts.
3. The reader matches the selected Flatpak instance to a single MPRIS owner. The first file has text only. Switching to 554 Hz must deliver an [MPRIS metadata change](https://specifications.freedesktop.org/mpris/latest/Player_Interface.html) and a 96 × 96 JPEG from the embedded test image. Only the private fixture's local VLC art cache is eligible. No URL goes to the receiver.
4. Closing the reader's D-Bus connection must clear the local metadata. The receiver must still hear 554 Hz. A separate test controller advances VLC to 660 Hz. A worker following [PipeWire port events](https://docs.pipewire.org/page_man_pw-link_1.html) independently reconnects new VLC output ports.
5. After VLC stops, the receiver must be quiet even though both browser tabs are still playing.

For three consecutive samples the expected frequency bin must exceed −60 dB and the other monitored bins must stay below −72 dB. The test allows time for playback to settle after a track change. Gapless playback, live room latency, signaling and metadata delivery to the game UI still need separate tests.

## Findings and design constraints

Tested with PipeWire 1.6.12, WirePlumber 0.5.21, VLC 3.0.24 Flatpak and Chromium 159. The VLC tones measured around −35 to −36 dB at the receiver. Neither browser tone crossed the rejection threshold.

- **Already playing VLC.** A one-time link or moving a PulseAudio stream lost the next song when VLC replaced its audio node. Mirroring the selected instance on port changes worked and kept local playback. A separate trial launching VLC with a dedicated `PULSE_SINK` also survived track changes. That route needs a separate local monitor if the GM wants to hear the music.
- **Identity.** The MPRIS process was a D-Bus proxy. The audio node reported a sandbox PID. The Flatpak application and instance IDs matched across the proxy's `.flatpak-info` and PipeWire portal properties. This is an observation about this setup. Never rely on PID, title or the last active player. Missing or ambiguous metadata should clear the displayed track and leave the chosen audio alone.
- **Chromium tabs.** Two audible tabs yielded one browser MPRIS player. Pair tab metadata with the explicitly captured tab, or share audio alone. Never guess a tab from a browser process.
- **Production boundary.** The test is a controlled fixture. Its command-line graph snapshots and numeric port IDs can race with node replacement. A desktop helper would need to follow the selected object's lifetime, revalidate links, handle ambiguous streams and stop on loss of the selected instance. Never fall back automatically to speakers, microphone or another player.
- **Portability.** Keep an ordinary audio input or a supported browser tab picker available independently of metadata. Keep PipeWire and MPRIS on the GM side. A future macOS adapter can supply another audio input and an optional track observer. A Firefox path can use an exposed input without assuming Chromium tab capture. Verify those combinations separately. No installation should be required for players.
