# Calls and devices

## Test your microphone and speakers

1. At the table, open **My settings → This device → Microphone**. Select your mic, mute it at the table and choose **Check mic**.
2. Watch the meter while speaking. This local test is separate from the mic switch for the call. A moving test meter while muted is expected. Choose **Stop** or close the settings to end the test.
3. Under **Speakers**, choose your headphones or speakers where the browser supports output selection. Use **Test sound** and try **Left** and **Right**. If the picker is absent, use your operating system's default output.
4. To speak at the table, turn on the microphone in the table controls. The person speaking is highlighted, including when you speak. The **Speaker big** layout keeps the last speaker large between turns.

On desktop, the arrows beside mic and camera open device pickers. Use **Start camera** if you joined without acquiring a camera. Browser permissions and HTTPS or a loopback address are needed for access.

## Camera effects

Join the call and open **My settings → This device → Camera → Preview & background**. Select **Camera background** and preview blur, a replacement image or green-screen removal. Choose **Apply to camera** when the preview looks right. A preview is private. If your camera is already on, everyone still sees the previous feed until you apply the change.

Applying an effect sets your camera to **off** for the next join on this browser, including an automatic GM rejoin. The effect and image stay in the current call. After a reload, choose your background again before turning on the camera. Turning the camera on without an effect lets the table see your room.

Processing runs locally. The processed feed is capped at 1280 × 720, and other participants and OBS receive it as ordinary video. For green-screen removal, use an evenly lit backdrop and choose an optional replacement image. The output is opaque. If your device struggles, choose **Off** in the background picker and apply it.

## Change the call quality

The GM controls game-wide **Call quality** in **Game settings**. The default **Auto** profiles choose settings for ordinary calls. At the table, set a target resolution under **My settings → This device → Camera**. Use **Advanced bandwidth limits** for upload and download limits on this device. Restart the camera to apply its capture resolution. **Connection statistics** shows requested caps and measured traffic. The GM can also find these controls in **Game settings → Audio & Video**. A quality profile is a request and actual results depend on the sender and connection.

**Experimental** — deployments with adaptive bitrate can reduce video under a limited budget and prioritize the call or OBS. The optional camera relay requires a configured server and explicit opt-in. The normal call uses peer connections and may need a relay for connectivity. Use [Low bandwidth mode](players.md#play-on-a-phone) to keep playing with voice, chat and the board on a phone.

[Fix call audio](troubleshooting.md) · [Set recording quality](recording.md#choose-a-quality-profile)
