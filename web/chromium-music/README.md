# TTRPG.Ninja Music

A GM can share a Chromium tab’s audio with one active table. The GM chooses whether to include track details and cover art. Players use the existing music bar and need no extension.

## Signed Linux preview

Follow the [Linux installation guide](https://develop.ttrpg-ninja.pages.dev/guide/music/#linux-automatic-updates). Only the signed preview receives automatic updates from develop. Disable the unpacked copy first. Run `python3 web/linux-music/register.py --preview` once if using VLC metadata.

### Publishing a preview

Increase the version in manifest.json. From the repository root run `python3 web/package-music.py` on Linux with Chromium and OpenSSL. The signing key is stored locally at `~/.local/share/ttrpg-ninja/music-develop.pem`. Keep a secure backup outside Git. Losing the key requires a new extension ID and reinstall.

Run `python3 web/package-music.py --check` and commit both files under web/app/public/extensions along with the source. CI compares the feed and packaged files to source. Pages serves them on the next develop deployment. Keep a separate key and feed for any future stable release.

## Updating an unpacked copy

Stop sharing before updating the unpacked folder in place. In `chrome://extensions` click **Reload** for TTRPG.Ninja Music, check the version, then reload the table and player tabs. Keep the extension ID and path if you have a VLC registration. Use the updated Linux helper from the same checkout.

## Try it

1. Open `chrome://extensions` in Chromium 116 or later. Enable **Developer mode**, choose **Load unpacked** and select the directory containing this manifest. Unzip the download first if needed.
2. Start a session as GM on a version of TTRPG.Ninja with `features.musicExtension` enabled. The packaged extension recognizes `ttrpg-ninja.pages.dev` and `develop.ttrpg-ninja.pages.dev`. Both require the matching app update.
3. For a local build on `http://127.0.0.1`, click the extension once **on the GM page** to allow temporary access to that tab. Repeat after closing the tab. No permanent localhost access is requested.
4. Play a song in a dedicated music tab. Click the extension **on that tab**, check the table name and choose **Share audio**. This replaces the previous music source. Leave playback controls in the player.
5. Use **Stop** on the table or **Stop sharing** in the extension. Closing the popup alone keeps music playing. Loading another document in the source tab ends the share. Stop before opening anything private.

The GM hears the outgoing mix because [Chromium silences a captured tab](https://developer.chrome.com/docs/extensions/reference/api/tabCapture#preserve_system_audio). **My volume** and **Mute for me** affect local playback. **Table volume** affects everyone. Ordinary device and browser sharing still work without this extension.

## What reaches the table

Only audio comes from [tabCapture](https://developer.chrome.com/docs/extensions/reference/api/tabCapture). On playback transitions and every two seconds the extension checks the same document’s [Media Session metadata](https://developer.mozilla.org/en-US/docs/Web/API/MediaMetadata). A page may omit these fields or supply stale values. The extension does not guess from the page title.

- **Track details** sends title, artist, album and available player state, positions and seeks. Turn it off to avoid revealing spoilers.
- **Cover art** sends a cropped 96 × 96 JPEG if the source page can read the image anonymously and the result fits the size limit. A blocked or missing cover leaves the music playing.
- The GM page sends the selected fields over the existing data channel to admitted participants, including spectators and recording connections. With session logging on, the GM and permanent seats can save shared details and timing observations in the version 2 music timeline. Covers, URLs and player identifiers stay out of those records. A position jump is not proof of replay. Neither the extension nor the site needs an extra service.

## Linux desktop players

[Set up VLC and PipeWire](../linux-music/README.md). Start sharing the named input from the usual music menu. Open the extension **on the GM page** to add optional details via Native Messaging. Stopping details or losing the helper leaves this audio source running. A song can play indefinitely without metadata events.

## Failure behavior

The extension checks the original tab and GM document independently of the metadata reader. An unavailable Media Session or failed read clears the label. An unreadable image leaves the text. A tab capture ends on navigation, explicit stop, or loss of the capture guard. If the extension disappears, the GM page expires the guard after 20 seconds. For a desktop input this clears only the metadata. The page never chooses another device automatically.
