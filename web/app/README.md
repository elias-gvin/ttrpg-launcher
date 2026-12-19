# TTRPG web table: the app

What it should do and why: `../docs/PRD.md`, `../docs/V1-SCOPE.md`. Build order:
`../docs/DEV-PLAN.md`. This folder currently holds milestones **M1: join and call**, **M2: games, links,
storage folder, GM controls**, **M3: chat, dice and the session log** and **M4: screen share,
layout and the settings panel**.

## Run it

See [dependency installation and verification](DEPENDENCIES.md) for the clean install defaults.

    npm ci
    npm run dev            # http://127.0.0.1:5173

The page without a link is the **GM's side**. It asks for a storage folder once, then
shows Game settings: create a game, add players, copy each player's link, and press
"Start session". Until then everyone else sees "The game has not started yet". Players open their link in any modern browser.

The GM's side needs Chromium, Chrome or Edge (it saves files into a folder; Firefox and
Safari cannot). Camera and microphone work only on `localhost`/`127.0.0.1` or over HTTPS.

## What is stored where

The storage folder (chosen by the GM, changeable in Game settings):

    table.json                  format version, app version, GM name
    games/<game-id>/game.json   name, room, room secret, players with link keys, shared links
    games/<game-id>/logs/<start time>.jsonl   one log per session (see below)
    games/<game-id>/board.excalidraw   the game's board (N10), a normal Excalidraw file
    games/<game-id>/files/gm/          the GM's own files and notes (N11)
    games/<game-id>/files/<player-id>/ each listed player's files and notes (N11)
    games/<game-id>/removed-files/<person>/<time> <name>   files deleted in the app (moved, not erased)
    removed/<game-id>-<time>/   games removed with "Remove game" (moved, not erased)

The folder holds room secrets and link keys: keep it private. A folder written by a
newer version of the app opens read-only. The browser tells a page only the folder's
name, not its full path, so that is all Game settings can show.

In the browser (per browser, not in the folder): which folder was chosen, device and
volume choices, and the name typed for each link.

## Who is let in

Ways in, besides the GM's own page:

- **Player link**: one per listed player, carries the player's ID and a key.
- **Guest player link**: one per game, shared. Guests are shown as "Name (Guest)".
- **Spectator link**: one per game, shared. Spectators send nothing; players see how
  many there are, and the spectator's page says that it only watches.
- **Recording links (OBS)**: made in Game settings → "Recording (OBS)" from a few
  choices (what it shows, names on tiles, sound), all with one shared key of their own
  (guest link `rec`). Underneath they are spectator links plus `rec=1` and the choices.
  The page (`src/ui/Recorder.tsx`) has no join screen and no buttons, joins by itself,
  and after "End session" waits for the next one. The GM's page knows it by its key and
  marks it `rec: true` on the roster: nobody shows it or counts it as a spectator, it gets
  no chat, and every sending page gives it the recording quality. It fetches only what
  its choices show or play (`recWant` in `src/protocol/link.ts`, the Room option `want`):
  "sound only" asks nobody for video, "one person" only that person, so a sender sends
  (and caps) video only where it is shown. A failed join is tried again after 5, 10, 20,
  40, then every 60 seconds.
  The Board or shared screen and Faces presets are silent. Use Sound only for the full mix,
  or combine per-person sources with Music only for separate audio. The latter excludes
  shared screen sound. Existing URLs retain their original sound flag. A custom visual
  source with sound enabled includes the full mix. Do not mix it twice.

A page shows its link to the GM's page only; the GM's page checks it against the game and
sends everyone the list of who is in. Pages show the GM and the people on that list,
nobody else. "Replace link" changes one key, "Remove from session" blocks
that ID until the table is opened again, "End session" closes the table for everyone.
Nobody new can be let in while the GM's page is away.

There is no password to type. Every link carries a hidden room secret (`pass`), from
which the room's address on the signalling server is derived. **Reset all links** makes a
new secret and new keys for everyone; during a game it ends the session first. This is
the hard stop, also against someone who writes their own client. Short of that reset, the
checks above are not encryption. A removed guest can come back through the guest link in
a new tab, so replace the guest link too.

The name a player types on the join screen wins over the name the GM gave them, and is
saved back into the game.

## Chat, dice and the log

Every message goes to the GM's page, which gives it its time and name, rolls the dice,
writes the log and passes the message on to the people who may see it. So the chat pauses
while the GM's page is away.

- `/r 2d6+1` rolls for everyone (notation of `@dice-roller/rpg-dice-roller`: `4d6kh3`,
  `3d6!`, `4dF`, `(2d6+3)*2`). The library is loaded on the GM's page only, on the first roll.
- `/br d20` is a blind roll: only the GM sees the result, and can reveal it. On the GM's
  page it is a secret roll: the others see only "rolled in secret".
- A roll never follows "To" (GM, 2026-12-17): `/r` is seen by everyone, `/br` in result by the
  GM alone; the input says so while a roll is being typed.
- 📎 (or pasting, or dragging a file onto the chat panel) sends a picture: PNG, JPEG, WebP or GIF. Stills are shrunk to 1600 px in
  the sender's browser; a GIF goes as it is, up to 3.2 MB. The message carries a small
  preview; the full picture is kept by the GM's page as a file in `games/<id>/media/` and
  is fetched in pieces when someone opens it. A picture the GM's page no longer has (a
  reload with the log off) is answered with `gone` ("This picture is no longer available");
  a fetch that hears nothing for 20 s fails and can be tried again.
- Any other file up to 3.2 MB (N4) goes the same way (`sayFile`, `file` on `say` and on the
  chat item: name made safe and at most 120 characters, type, size). It is shown as a chip
  "📄 name · size" with a Download button: the click fetches its pieces, then the page hands
  it to the browser as a download (always as `application/octet-stream`). The page never
  shows or opens it, and holds it only as plain bytes, with no object URL. The GM's page keeps
  it as `media/<id>.<ext>.bin` (`<id>.bin` without a plain extension), only when the log is on.
  A pasted file that is not a picture asks "Send name · size?" first; a pasted picture, the
  paperclip and a drop send at once.
- Memory: with the log on, the GM's page keeps no chat picture or file in memory once it is
  saved, and reads it back from the folder when someone asks for it (or the GM opens it). A
  player's page lets go of what it sent once the message comes back from the GM, and of a
  file once it is handed over as a download.
- Web addresses (http and https) in messages are links that open in a new tab
  (`rel="noopener noreferrer nofollow"`; `src/ui/links.ts`), built as React elements, never
  as HTML. Trailing punctuation stays outside the link. No previews. No link for an address
  with a user name or password, nor in a message with direction-changing characters.
- Direct messages keep their recipient if that person disconnects. Send is blocked until
  they return or the author explicitly changes the recipient. Rolls retain their own audience.
  New games show DMs in the GM’s live chat by default. Existing games keep their setting.
  A message is included in GM chat only when both sides agreed at send time. Changing the
  setting does not expose older messages. The full GM log includes DMs even with live display off.
- The initial chat view renders the latest 300 entries. Earlier messages can be opened above
  them. Reveal and late joins use the full available session history. With logs off the GM
  holds that history and its attachments in memory while the page is open.
  A congested connection pauses catch-up for that one recipient. After five seconds
  the GM sees a warning. A disconnected or removed participant stops receiving batches.
- A failed log write keeps the pending lines in the GM tab and shows a retry action.
  Keep the tab open and restore folder access before switching workspaces or closing it.
- Spectators read the chat and cannot write.

The log is JSON Lines, one object per line with `at` and `type`: `start`, `resume`, `end`,
`join`, `leave`, `rename`, `remove`, `share`, `chat` (the whole message, hidden results
included; for a picture its preview and file name, for a file its name and file name) and `reveal`. The folder therefore holds private messages: one more reason to keep it private.

"Save full game log" in Game settings (N3; `saveLog: false` in `game.json`, absent = on) turns
all of that off: no log file and no picture files for the session. The chat then lives only
in the open pages (the GM's page keeps pictures in memory to serve them), and a reload of the
GM's page comes back with an empty chat. The choice is read when a session starts and kept
for the whole session, also across a reload of the GM's page (`table.gm.live` in
sessionStorage remembers it), so a session never has half a log.

## Screen share, the board, layout, settings

What the players see in the middle is the GM's choice in one menu (the button with the
screen-and-arrow icon in the bottom bar, `data-act=show-menu`, menu `data-menu=show`):
**Board**, **Share screen** or **Nothing** (item 73: the board or a screen share, never
both; pictures go onto the board). Only the GM shares. The screen share goes out as a second stream named after the GM's stream with `_screen` at the end,
through its own SDK object (the SDK sends one stream per object). The GM's roster message
says whether a share is on; a page fetches the screen stream only while it says so, so a
late joiner gets it at once and a missed "stop" heals by itself. The log gets a `share`
line for start and stop (and a `rename` line when a player changes their name).

**The board (N10)** is Excalidraw (`@excalidraw/excalidraw`, MIT), in `src/ui/Board.tsx`,
loaded only when a board is shown (`BoardSlot.tsx` imports it lazily: about 1.1 MB of
script, 370 kB compressed, plus its CSS and fonts; the table itself does not grow by
it). Its fonts are served from this site (`excalidraw-assets/`, copied by `vite.config.ts`),
not from Excalidraw's CDN; only the Chinese, Japanese and Korean font is left out. The
roster says `board: true` while it is shown. The GM's page draws; everyone else (players,
spectators, the recording link) sees it in view mode. Pages that show it send `bget` to the
GM's page, which answers with the whole scene and from then on sends only the elements
whose version changed (150 ms after the GM stops for a moment), and each picture on the
board once per page; everything as JSON text cut into `board` pieces like chat pictures,
made only when its turn in one queue comes, waiting while the data channel holds over 1 MB
(`Room.buffered`), at most one whole copy per page every 5 s
(`src/state/board.ts`: `BoardHost` on the GM's page, `BoardClient` elsewhere, pure and
unit-tested). The GM's view goes out as `bview` (the centre and the visible width and height
in board units, 200 ms after it stops moving); each page fits that part into its own space.
A person who moves the view themselves stops following and gets "Follow the GM"
(`data-act=board-follow`); the recording link always follows. The GM's page saves the board
as `games/<id>/board.excalidraw` a second after the last change and when it is closed,
**whatever "Save full game log" says** (the board is game content, not the session log),
and opens it from there; a saved board that cannot be read is copied aside as
`board.unreadable-<time>.excalidraw` and never written over. `Stage` draws the board through
a portal into one element that only moves between layouts, so Excalidraw is not made anew
when the layout changes. A board that was shown stays shown after a reload of the GM's page
(`table.gm.live` remembers it). Pictures dropped or pasted onto the board work as in
Excalidraw; one over 3.2 MB, or not PNG/JPEG/WebP/GIF, is not sent, nor are web embeds,
and a board too large to send is not counted as sent (the GM's board says each of these).
Elements are checked one by one: one that is not taken is dropped alone. The log gets `board` lines for on and off.

`src/ui/layout.ts` works out the layout from the free space: a grid of faces that always
fits, and with a share the share in the middle and the faces in a strip at the side or
on top, whichever leaves the share larger. Settings can force "side", "top" or "grid".
"Speaker big" (N6) shows one person big and the others in the strip while nothing is shared
(with a share it is Auto): `src/ui/speaker.ts` (`nextSpeaker`, a pure function, and the hook
`useSpeaker`) picks the person from `Voices` (only after 1.5 s of speaking without a break,
never this page's own person, the GM first), and `Stage` places every tile in one parent by
boxes from `place()` in `layout.ts`, so a tile that moves keeps its video and sound going.

The ⚙ in the side rail opens the settings in the same panel as the chat. Groups: "you in
this game" (name and picture; the GM's are the same two as in Game settings) and "this
device" (microphone with level, sensitivity and voice cleanup; camera; speakers; layout;
theme, own accent colour). The theme belongs to the device; the GM can set one for everyone
in Game settings, which travels in the roster and greys out each person's own switch.
"Custom" (N7) is a base (dark or light, sent as the plain `theme`, so an older page still
gets the base) plus `custom: { accent, tint }` in the roster (`themeCustom` in the game
file), each exactly `#rrggbb` or dropped by `parse()`. `src/ui/colors.ts` works the colours
out against the base's values (`BASES`, kept equal to `styles.css` by a unit test): text
colours always come from the base; the tint is mixed into the surfaces only as far as text
and dim text keep 4.5:1 and faint text 3:1 on every surface with words; an accent that would
not read as words at 4.5:1 on the page, panels, raised parts, tiles, hover and the warning
and error banners is moved towards the base's text colour; words on accent-coloured
buttons are black or white. A person's own accent goes through the same check, and the
GM's theme (any of the three) overrides it while it is set. `ui/theme.ts` sets the results
as inline CSS variables on `<html>` (`data-theme-custom` = `custom` or `accent`).

At the bottom of Settings and of Game settings, "✉ Report a problem" (N8) opens a mail
letter already filled in: app version (`APP_VERSION` in `store.ts`) and protocol, role,
browser, time, and an empty "What happened:". The address is `FEEDBACK_EMAIL` in
`src/ui/feedback.ts`; while it is empty the line opens a box with the same text and a Copy
button instead.

Game settings has a section "Being tried": switches of the game for things not decided yet.
The first is "Big pictures when the camera is off" (it travels in the roster, like the theme).

**Room video quality** (Game settings, Auto / Low / Balanced / High) travels in the roster
too. Every sending page caps what it sends **per viewer** (`src/rtc/quality.ts` has the
numbers): the SDK's own bitrate option applies one value to every viewer, so `room.ts`
sets `maxBitrate` and `maxFramerate` on each connection's video sender itself, found
through `sdk.connections`, every two seconds (so new connections get theirs) and only
where the value differs. Auto shares about 2500 kbps by the number of viewers. The shared
screen has its own caps. Connections to recording pages always get 2500 kbps.

Microphone sensitivity "set by hand" runs the microphone through a small audio worklet
(`src/rtc/gate-worklet.js`) that passes sound only above the threshold; on "Auto" the
plain microphone track is sent and nothing is in between.

## Away, the bell, the GM's Mute (N5)

**☕ Away** (the ☕ in the bottom bar; the GM's is ☕ ▾): mic and camera off, the faces dimmed
under a card, every incoming sound muted (tiles and the shared screen) except the bell, the
chat as usual. "I'm back" turns the mic and camera back to what they were. The state travels
as `away: true` on the `media` message, so every page shows "☕ Away" on that tile and in the
chat's "To" list. Players and the GM have it; spectators and free rooms do not.

**The bell** (`src/rtc/bell.ts`): two sine notes made with WebAudio, no sound file, in its
own `AudioContext` (so the muted tiles do not silence it), on the speakers chosen in Settings
where the browser allows (`AudioContext.setSinkId`). Only the GM's page rings: a `ring`
message to everyone or to one page. The GM's ☕ ▾ has "🔔 Break's over: call everyone back"
(a chat line from the GM through the chat as usual, plus a ring for everyone); an away
person's tile shows "🔔 Ring" on the GM's page; coming back from Away the GM gets the offer
"Call everyone back?". **Mute** in the GM's tile menu sends `mute` to that page only; it
turns its own mic off and says "The GM muted you"; the person can turn it on again. A page
acts on `ring` and `mute` only when they come over the connection the GM's roster came
over (`Session.rosterUuid`), and only once let in. The session counts them (`rang`,
`mutedByGm`); the table plays or acts when the count goes up. Every ring also shows a banner
("🔔 The GM is calling everyone back" / "🔔 The GM is calling you", from the optional `all`
on `ring`) until it is clicked or the person comes back from Away: a page reloaded and not
clicked since may not be allowed to make sound (the bell waits at most 300 ms for the sound
engine to start, then stays quiet), and the click lets it start for the next ring. While the
GM is away, the GM's screen share keeps its picture but its sound track is disabled.

## Files and notes (N11)

The 📁 button in the rail opens the Files panel (in the chat's and settings' place, one panel
at a time). Everyone has their own list of files, kept on the GM's side in the game's folder
as plain files (see "What is stored where"), which the GM can also open and change outside
the app. **In the app everyone changes only their own** (OPEN-QUESTIONS 77):

- **Players** (with their own link): Markdown notes (＋ Note, edit, rename, delete) and
  pictures (＋ Add picture, a drop on the panel, or "📁 Save to my files" on a chat picture),
  PNG, JPEG, WebP or GIF; a still over 3.2 MB is made smaller (long side 3000 px) first. A
  character sheet is just a note. **Guests, spectators and recording pages have no files**
  (a guest link is shared, so its files would be nobody's). The panel tells players their
  files are kept on the GM's computer and that the GM can read them.
- **The GM**: the same, plus `.excalidraw` files ("Open on the board": it replaces what is
  on the board, which is then saved as the game's board as usual; the file itself stays as
  it is; one undo takes it back) and music (`.mp3 .ogg .oga .opus .wav .flac .m4a .aac`),
  which is listed but not played: playing needs the helper app, which comes later. The GM's
  panel has a tab per listed player that shows that player's list and opens their notes
  (formatted, or as text) and pictures **read only**; the GM changes them in the folder.

Limits: a note 200 kB, a picture 3.2 MB, 100 files per person; names at most 100 characters.
Names are made safe (`cleanName` in `src/state/files.ts`): one plain name with no folders,
no control or direction-changing characters, nothing Windows refuses, a known extension.

Notes are edited as text with a Preview switch, and saved one second after the last key
("Saved" / "Saving…" / "Not saved"); closing the note saves what is waiting, and leaving
the page with unsaved text asks first. Last write wins, except that a note changed in the
game's folder since it was opened here is not written over without asking ("Keep mine" or
"Load theirs"): each save carries the time the writer last read or saved the file, and the
GM's page compares it with the file's time on disk. A save that fails because the GM's page
is away keeps the text and is tried again every 5 s; so does a note closed with text not
saved (`src/state/unsaved.ts` keeps it for as long as the page is open, the list marks it
"Not saved", and the editor takes it back when the note is opened again). A note renamed or
deleted in the folder meanwhile offers "Keep mine" (make it again) or "Drop mine". The preview is our own small Markdown
reader (`src/ui/markdown.ts`): headings, paragraphs, lists and task boxes, quotes, code,
emphasis, links (plain http(s) only), drawn as React elements, so no HTML is ever made from
a note. Link text that looks like another address gets the real host next to it. The reader
uses no pattern that can backtrack on a note's text: a line over 2000 characters is shown
as plain text, and a note over 50,000 characters is shown as plain text until "Show
formatted" is pressed.

A player's page reaches its files through the GM's page (`freq` requests: list, read, write,
rename, delete; `fres` answers; the bytes in `fpart` pieces, like chat pictures), so files
can be reached only while the GM's page is open. The GM's page decides whose files by the
connection the request came on: only a listed player, let in, on that connection, and only
their own folder; the request names no person. `src/state/files.ts` (`FilesHost`) holds the
rules (kinds, sizes, count, names, "changed since you opened it") for the GM's own files and
every player request alike. Pictures are checked to start like a PNG, JPEG, GIF or WebP, and
notes to be UTF-8 text. The GM's page serves each person's folder **in turn**, one request at a time
(`Session.fileTurn`), the GM's own requests included: list, checks and write of one request
happen with nothing in between, so the limits and the "changed" check hold however many
requests come at once, and only one read's bytes per person are in memory. A player's page
may have 20 requests waiting and 2 files being sent; more are answered "busy". A player's
page also sends its writes one at a time. A list carries at most 1000 files ("…and N more").
Deleted files go to `removed-files/<person>/`; a player's keeps the newest 50 files and 50 MB.

## Music (N12)

The app does not play music itself (OPEN-QUESTIONS 75). The GM plays music in any player
program routed to a virtual sound device, "TTRPG Music", and the GM's 🎵 menu in the bottom
bar (`data-act=music-menu`, menu `data-menu=music`) takes one **input** as the music source:
the browser lists the device's monitor as "Monitor of TTRPG Music", which is offered first
(the input used last wins over it). **"Music from a browser tab…"** is the fallback that
needs nothing installed: the browser's share picker, of which only the sound is kept (Chrome
needs a picture for tab capture; it is stopped at once). Setting up the device on Linux
(PipeWire or PulseAudio), once per login:

    pactl load-module module-null-sink sink_name=ttrpg_music sink_properties=device.description="TTRPG Music"

then send the player program to "TTRPG Music" (pavucontrol, the desktop's sound settings, or
`pactl move-sink-input`). A null sink is silent on its own; the GM hears the music through
the table page (see below), or adds a loopback to their speakers.

The music goes out as a third stream of the GM's page, `<gmId>_music` (one SDK object per
stream, M0), sound only. The input is opened with echo cancelling, noise suppression and
automatic volume off and two channels, goes through a gain (the **level sent to everyone**,
`MusicMix` in `src/rtc/music.ts`), and is sent as stereo Opus aimed at 128 kbps: the SDK's
`audioBitrate` puts a 128 kbps cap on the sender, and the music SDK object edits every answer
it receives to say `stereo=1; sprop-stereo=1; maxaveragebitrate=128000` (`musicSdp`;
without it Chrome sends mono at about 32 kbps). Every page that receives the music makes the
same edit to its own answer before using it (`stereoMusicViews` on the main SDK object, for
connections viewing a `_music` stream), because Chrome's Opus decoder takes its channel
count from the receiver's own description. The roster says `music: true` while it plays,
and pages fetch the stream only then (like the screen). Recording pages play it wherever
their sound is on, except a one-person link.

**The music bar** in the top bar, while music plays, for everyone at the table: "🎵 Music",
their own volume and **Mute for me** (kept on this device, `musicVolume`/`musicMuted` in the
prefs; the volume starts at 70 %). Players cannot stop it. The GM's bar also has the level
sent to everyone and ⏹ Stop. The GM's page plays what is sent (after the level) only when the
input is "TTRPG Music" or the GM ticks **Hear it here** (`data-music-hear`): any other input
already reaches the GM, and an input named "Monitor of …" (a real output) would loop the
voices back, so the menu marks those with ⚠ and the bar warns. A tab plays itself; the picker
asks for a tab only (`systemAudio: 'exclude'`, a window or screen is refused). ☕ Away silences the music for the person away; the
GM away sends silence until back. Title, cover and play/pause come later with an optional
helper on the GM's machine (MPRIS over a localhost WebSocket).

## On a phone (N13)

Players' and spectators' pages switch to a phone layout under 700 px wide or 480 px high
(`PHONE_QUERY` in `src/ui/Table.tsx`, class `.table.phone`; never the GM's page): panels
cover the screen with a ✕, the rail moves into the bottom bar, the bottom bar shows icons
only, the faces fill the screen in one or two columns (`phonePlan` in `src/ui/layout.ts`),
and a share or the board sits on top of them (at the left when the phone is sideways).

## Checks

    node test/isolated.mjs                 # Chromium, disposable storage, synthetic peers, local Vite on :5426
    npm test                               # unit tests (links, messages, admission rules, chat, dice, layout, speaker, video caps, bell, theme colours, board sync, files and notes, Markdown, music)
    npm run build && npm run preview &     # serve the built site on :5173
    node test/call.mjs                     # M1: 3 fake-camera pages: join, mute, leave, reload
    node test/gm.mjs                       # M2: game, links, refusals, remove, end session
    node test/chat.mjs                     # M3: chat, private messages, rolls, history, log
    node test/share.mjs                    # M4: screen share, layout, settings panel, theme; N1/N2: video caps, recording link; N5: away, bell, mute; N7: custom theme, own accent; N10: the board; N13: phone layout
    node test/files.mjs                    # N11: files and notes
    node test/music.mjs                    # N12: music from an input or a tab, the music bar

## Layout

- `src/rtc/`: the only code that touches the VDO.Ninja SDK (`room.ts`) and the
  camera/microphone handling (`media.ts`), the music source and its level (`music.ts`).
- `src/protocol/`: the join link and every message pages send each other, versioned.
- `src/state/`: games and the rules for letting people in (`game.ts`), the storage folder
  (`store.ts`), the running session (`session.ts`), this browser's choices (`prefs.ts`),
  the rules for everyone's files (`files.ts`).
- `src/ui/`: the screens.
- `spike/`: the M0 test page. Throwaway; kept until M1 has been tried by hand.

## Link flags for testing

Any link plus `fake=1` (moving test picture and a quiet tone
instead of camera and microphone; on the GM's page also a drawn picture instead of a real
screen share, and a stereo tone instead of a browser tab's music) and `auto=1` (skip the join screen).
On the GM's side, `#store=test` uses a private folder inside the browser instead of a
real one (for the automated check). A link with only `room` and `pass` is a free room
without a GM, which `test/call.mjs` uses.
