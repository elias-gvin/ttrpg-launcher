# Recording & OBS

## Record the full table

1. Tell participants that you plan to record and who will see the recording or log. In **Game settings → Recording & Logs**, choose **Full table → Copy OBS link**.
2. In OBS, add a **Browser** source. Paste the link, set its dimensions to your intended recording size and enable **Control audio via OBS** to mix it there.
3. Start the session. The source waits while the table is idle and then follows the GM's board view. Record a short test with each voice, the music and a board or screen change.
4. Stop the test and play the actual file. Check voices, music level, sync, map edges and names. The OBS source receives media. OBS's recording control writes the video file.

A recording link is sensitive. Use **Reset recording links** if one leaks. The automated source has no chat, own microphone or camera, and no effect on the session's expiry timer.

## Build a scene from separate feeds

Open **Separate streams** for **Board or shared screen**, **Faces**, **Sound only**, **Music only** and individual voices and cameras. The custom source builder controls tiles, names and audio. Individual links for a particular person are available for the GM and permanent seats.

Select one **Sound only** for voices, music and shared audio, and keep the visual inputs silent. If you mix individual voices, use **Music only** for music and set shared audio deliberately. Keep duplicate sources out of your mix. **Music only** carries no voice. [Diagnose music without voices](troubleshooting.md#obs-has-music-but-no-voices).

## Choose a quality profile

The default OBS video quality is **Best**. **Call** follows the call's quality while **Balanced** and **Low** trade detail or motion for bandwidth. **Options…** can put a specific video profile on a link. The regular copy button follows the game's OBS default. Audio-only links have no video profile.

**Experimental** — when live stream reconfiguration is available, the GM can change quality for an active video source in the **Live** section. **Restore link settings** hands control back to the link. Requested limits and observed throughput can differ. Compare **Connection statistics** and play back a short recording after changing quality.

## Game log and music timeline

**Save full game log** is on by default and changes apply from the next session. The log timestamps session events, speech intervals including overlap, scene loads, media transitions, rolls and reveals.

- As GM, open `games/<game-id>/logs/` in your workspace folder and choose the `.jsonl` file named for the session start. Each line is a separate JSON event. The `offsetMs` field counts milliseconds from the start of the session. Use a known roll or scene change to align that timeline with the recording.
- As a permanent player, expand the session log status in **Chat** and choose **Export logs** to download the logs saved in your browser.

For the music timeline, read the `music-track` entries for any shared title, artist and album. A `repeat: true` entry indicates an observed replay of the same track. Some players do not report a replay, and polling can miss brief changes. A `track: null` entry marks a gap in details. If it also has `stopped: true`, the provider reported a stop. A `music` event with `on: false` marks the actual end of the table's share. Check the recording when the provider gives no title or timing is uncertain.

[Restore track details](music.md#check-audio-title-and-cover) · [Who can read logs](privacy.md#chat-and-logs)

## Record on each device

**Experimental** — browser recording is off by default. When enabled on the deployment, the GM can open **Record → Request recording** during play. Participants choose **Decline**, **Record on this device** or **Record and send to GM**. Low bandwidth mode allows local recording only. The GM can choose **Also record my board, screen share and music separately**.

1. At the end, choose **Finish recordings and collect last clips**. Let transfers finish before choosing **End request for everyone**.
2. Open **Recordings**, expand the session and choose **Export to folder** where supported. You can also download the manifest and clips individually.
3. After a disconnect, completed clips remain on the device. Recording again requires consent. The interface can send saved clips during the same session if the connection returns.

Browser recording saves separate clips and timestamps. Use an editor to assemble them. OBS is available independently of this experiment.
