# VLC music on Linux

This optional setup runs on the GM’s computer. Players only need the game. Ordinary browser tab sharing and audio devices remain available without any of the tools below.

## Audio only

Use PipeWire with its PulseAudio compatibility server and a session manager. From the repository root, start the dedicated stereo route in a terminal and keep it open.

```sh
web/linux-music/music-input
```

1. In VLC, choose **TTRPG Music Output** as the playback device. For the tested Flatpak setup, you can instead start a separate VLC instance from another terminal with the command below.
2. Keep your normal speakers or headphones as the system default. **Everyone hears everything routed to TTRPG Music Output.** Send only VLC there. Keep the table, browser and voice call on your headphones.
3. Start the session as GM and choose **Music → TTRPG Music**. Allow audio input access if prompted. Check the named device before sharing. Choose **Unmute for me** if VLC is playing only into the dedicated output. **My volume** controls your own playback.
4. Use **Stop** in the game and restore VLC’s output when finished. Ctrl+C in the first terminal removes this temporary route.

```sh
flatpak run --env=PULSE_SINK=ttrpg.music.sink org.videolan.VLC --no-one-instance --aout=pulse
```

The [loopback](https://docs.pipewire.org/page_man_pw-loopback_1.html) is independent of the metadata reader. If an already open VLC recreates its stream on the next song and forgets a manual per-stream move, use the launch command above. The helper never moves other applications.

## Optional title, artist, album and artwork

The version 2 timeline records the available player state and position with **Track details** enabled. MPRIS seek signals include their destination, even when it is zero. If the extension ID and registered path are unchanged, stop sharing details and reconnect to load the updated reader.

The reader needs Python 3.9+, dbus-python, PyGObject, `pw-dump` and `pw-link`. FFmpeg is optional for local covers. The tested combination is desktop Chromium and VLC Flatpak. Native VLC is recognized only when the playback process and MPRIS owner match. Packaging and sandbox differences can prevent detection.

For the [signed Linux preview](https://develop.ttrpg-ninja.pages.dev/guide/music/#linux-automatic-updates), run `python3 web/linux-music/register.py --preview` once and skip to step 3. This switches the allowed ID for this helper only. A different checkout requires manual review. Browser updates leave the helper untouched.

1. Use a GM page with `features.musicExtension` enabled and [load the unpacked extension](../chromium-music/README.md). Copy its 32-letter ID from `chrome://extensions`.
2. Run the following command as the same user, replacing `EXTENSION_ID`. Keep this checkout in place.

```sh
python3 web/linux-music/register.py EXTENSION_ID
```

3. While sharing the named audio input, open the extension **on the GM page**. Select the fields you want the table to see and click **Share details**. Consider spoilers. Use **Stop sharing details** to remove them while keeping the audio.
4. A stopped player, conflicting streams, or a missing provider clear the display. Once a VLC instance is identified the reader stays with that instance. To use a new VLC process, stop sharing details and opt in again. If the helper exits, reopen the extension to reconnect.

The registration writes one [Native Messaging manifest](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging) in the Chromium user data directory. For a custom directory pass `--profile /path/to/user-data` to the command. Use the parent of `Default` or `Profile 1`. The script prints the file path, restricts access to the chosen extension ID and refuses to replace a different registration. To uninstall, stop sharing details and remove only that printed `ninja.ttrpg.music.json` file. No background service or listening port is installed.

## Boundaries and verification

The host follows the dedicated PipeWire route, matches a single [MPRIS player](https://specifications.freedesktop.org/mpris/latest/Player_Interface.html) and reads only requested fields. It never issues player commands. Artwork must be a local PNG or JPEG under VLC’s artwork cache, at most 2 MB. The game receives a small JPEG or no picture. Never send the original URI, player ID or filesystem path.

```sh
python3 web/linux-music/test_host.py
python3 web/app/test/linux-music/run.py --desktop
```

The [isolated tests](../app/test/linux-music/README.md) create their own audio graph and temporary Chromium profile. Only the explicit registration command above writes to your normal profile.

## Automatic preview updates

Follow the [music guide](https://develop.ttrpg-ninja.pages.dev/guide/music/#automatic-vlc-helper-updates) for the signed Chromium preview and the default Chromium user data directory. No root access is needed. The installed route is `~/.local/share/ttrpg-ninja/linux-music/current/music-input`. The timer checks daily for the host and route only. Install a reviewed new bootstrap manually if the updater itself needs a change.

For diagnostics run `journalctl --user -u ttrpg-music-update.service`. A failed signature, host import or shell syntax check leaves the active version in place. The update switches a symlink after staging both files. Existing processes keep running. Rollback selects the previous directory and skips that newer build until a higher release arrives.

To uninstall, stop sharing details and the route. Run `systemctl --user disable --now ttrpg-music-update.timer` and stop any running update with `systemctl --user stop ttrpg-music-update.service`. Remove the two ttrpg-music-update unit files from the user systemd configuration and run `systemctl --user daemon-reload`. Inspect the Chromium NativeMessagingHosts registration for ninja.ttrpg.music. If it still points into this installation, restore the saved original-registration.json from the installation directory under the original name ninja.ttrpg.music.json, or remove that registration if there was no previous one. Remove only the linux-music installation directory. Keep the parent directory and any signing keys.

### Publishing

On the signing machine run `python3 web/linux-music/release.py --sign N` with an increasing integer. Keep a private backup of `~/.local/share/ttrpg-ninja/linux-helper-preview.pem` outside Git. Run `python3 web/linux-music/release.py` to verify the signature and source match. Commit the public release.json with its sources. CI repeats verification. Test locally with `/usr/bin/python3 -B web/linux-music/test_updates.py`.
