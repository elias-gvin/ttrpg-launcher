# Share music

## Start with audio

1. Start a session as GM and open **Music**. Choose **Browser tab…** for web playback or select **TTRPG Music** if you have a dedicated input. Additional devices are under **Other audio inputs**.
2. In the browser picker, select the playing tab and enable tab audio. Desktop Chromium browsers usually offer this choice. If the picker has no tab audio option, use a supported browser or a dedicated input.
3. Ask a player to confirm what they hear. Set **Table volume** for everyone. **My volume** and **Mute for me** affect only your own listening. A participant can mute the music locally without interrupting the table or OBS.
4. Choose **Stop music** in the music menu when finished. Closing the source stops its capture. The table does not switch inputs automatically.

![GM music source menu with Browser tab, TTRPG Music and Other audio inputs](music-menu.png)

With ordinary tab or device capture, local monitoring starts muted. If you already hear the source through your headphones, leave it muted to avoid duplicate playback. An input marked as a system output monitor can transmit all desktop sounds including the call. Use a dedicated source to avoid echo.

## Linux automatic updates

1. Stop sharing and disable any unpacked TTRPG.Ninja Music copy. [Download the signed Linux preview](https://develop.ttrpg-ninja.pages.dev/extensions/music.crx) from the test site. This channel receives test releases.
2. In desktop Chromium on Linux, open `chrome://extensions`, enable **Developer mode** if needed, drag the downloaded `music.crx` onto the page and confirm. Check the ID `pdjbdkcgcbjmekapkbncnladpdjlaajb`. Chromium periodically checks for updates. Use **Update** to check manually.
3. Reload the GM and music tabs. Start a session and use **Share audio** on the playing tab. For VLC, also [install the Linux helper](#automatic-vlc-helper-updates).

If your browser blocks external extensions, use the unpacked option below. Players need no extension.

### Automatic VLC helper updates

Skip this step for tab audio. For the signed Chromium preview and the default Chromium profile, install the helper once as your desktop user. It needs a systemd user session, OpenSSL, PipeWire with PulseAudio compatibility, `pw-loopback`, `pw-dump`, `pw-link` and system Python 3.9+ with dbus-python and PyGObject. FFmpeg enables local covers.

1. [Download the Linux installer](https://develop.ttrpg-ninja.pages.dev/linux/music-helper.py) and review it. Open a terminal in the download folder.
2. Run `/usr/bin/python3 -I music-helper.py install`. If it reports an existing registration, inspect the path it prints. To move from the old helper, stop sharing details and run `/usr/bin/python3 -I music-helper.py install --replace-registration`. This backs up the old registration and authorizes only the signed preview.
3. Check `systemctl --user status ttrpg-music-update.timer`. It checks daily for signed test releases. The next helper launch uses the update. Current audio keeps running.
4. Follow [VLC on Linux](#vlc-on-linux). Skip manual registration.

To check now, run `systemctl --user start ttrpg-music-update.service`. To restore the previous release, run `/usr/bin/python3 -I ~/.local/share/ttrpg-ninja/linux-music/updater.py rollback`. This skips the rejected version until a newer release arrives. Restart the music route and reconnect details when convenient.

## Get the optional helpers

Download the development branch as a ZIP from the [project on GitHub](https://github.com/elias-gvin/ttrpg-ninja/tree/develop) with **Code → Download ZIP**, then extract it. You can also clone it with Git.

```sh
git clone --branch develop https://github.com/elias-gvin/ttrpg-ninja.git
cd ttrpg-ninja
```

The Chromium extension is in `web/chromium-music`. To update, stop sharing, update that folder in place, open `chrome://extensions` and click **Reload** on TTRPG.Ninja Music. Reload the table and music tabs before sharing again. Run the Linux helper commands from the extracted or cloned repository root.

## YouTube and YouTube Music in Chromium

Optional track details and cover art require the GM extension and the site's music extension integration. Players need only the ordinary table.

1. Use the [signed Linux preview](#linux-automatic-updates) or [get the optional helpers](#get-the-optional-helpers). For an unpacked installation in desktop Chromium 116 or later, open `chrome://extensions`, turn on **Developer mode**, choose **Load unpacked**, and select the `web/chromium-music` folder containing the manifest.
2. Start a GM session. For a local game at `http://127.0.0.1`, click the extension on the GM tab once to grant temporary access. Repeat after closing that tab.
3. Play music in a dedicated YouTube or YouTube Music tab. Open the extension **on the playing tab**, check the target table, optionally select **Track details** and **Cover art**, then choose **Share audio**. This capture replaces the current source.
4. Check the mix in the game. Chromium silences the captured tab's usual playback for this extension, so the game monitors it for the GM. Close the popup to return to the game. Use **Stop** on the table or **Stop sharing** in the extension to finish.

The [Chromium extension README](https://github.com/elias-gvin/ttrpg-ninja/tree/develop/web/chromium-music) lists the supported hosts and capture limits. Opening the extension on the table shows table controls and can show **Share details** for a supported Linux input. Use the playing tab for **Share audio**. Stop before navigating that tab to anything private. Navigation to another document ends the capture.

## VLC on Linux

This optional setup needs PipeWire with PulseAudio compatibility and its session manager. After [automatic setup](#automatic-vlc-helper-updates), run the music route and leave that terminal open. For a manual checkout, run `web/linux-music/music-input` from the repository root instead.

```sh
~/.local/share/ttrpg-ninja/linux-music/current/music-input
```

1. In VLC, select **TTRPG Music Output**. Route only VLC there and keep your system output, browser and call on headphones.
2. In the active GM session, open **Music → TTRPG Music**. Allow audio input access if asked. Use **Unmute for me** if VLC plays only into the dedicated output. Check that the call stays on your headphones.
3. If VLC forgets the route on the next song, start a separate VLC Flatpak instance with the command below. When finished, choose **Stop**, restore VLC's output and press Ctrl+C in the terminal running the route.

```sh
flatpak run --env=PULSE_SINK=ttrpg.music.sink org.videolan.VLC --no-one-instance --aout=pulse
```

### Add VLC track details

With automatic setup, go straight to step 3. Steps 1 and 2 are for manual installations.

1. Load the Chromium extension and copy its 32-letter ID from `chrome://extensions`. The reader needs Python 3.9+, dbus-python, PyGObject, `pw-dump` and `pw-link`. FFmpeg is optional for local covers. Desktop Chromium with VLC Flatpak is the tested combination.
2. As the same user, run `python3 web/linux-music/register.py EXTENSION_ID` in the checkout. For a custom Chromium user-data directory, pass `--profile /path/to/user-data` and use the parent of `Default` or `Profile 1`. Keep the checkout in place.
3. While sharing **TTRPG Music**, open the extension **on the GM tab**, select the fields and choose **Share details**. **Stop sharing details** clears the text and cover while audio continues.

The [Linux helper README](https://github.com/elias-gvin/ttrpg-ninja/tree/develop/web/linux-music) lists the dependencies and supported player configurations. Registration prints the Native Messaging manifest path and allows only the selected extension ID. For automatic setup, disable checks with `systemctl --user disable --now ttrpg-music-update.timer` before uninstalling. Follow the README to restore a previous registration. For manual setup, stop sharing details and remove only the printed manifest. Native VLC is recognized only when the process playing on the dedicated route matches its media controls.

## Check audio, title and cover

After a track change, ask a player which track they hear and which title or cover appears. Metadata can lag a few seconds. A missing or stale title can come from the playback page. When VLC stops, several apps use the same route, or the Linux helper loses its player, the details can disappear. Reopen the extension and opt in again after switching to a new VLC process. A blocked or unsupported image leaves available text and audio playing. A title that does not fit scrolls in the music bar unless reduced motion is enabled.

Track details can spoil the story. You can turn off details or cover art and keep the music playing. The app sends shared fields to the admitted table, including spectators and recording connections. With session logging enabled, session archives save available titles, artists, albums and player activity when **Track details** is on. The audio share itself is logged even without details. See [Game log and music timeline](recording.md#game-log-and-music-timeline).

[Check the recording mix](recording.md#build-a-scene-from-separate-feeds) · [Fix silent audio](troubleshooting.md#music-plays-but-no-one-hears-it)
