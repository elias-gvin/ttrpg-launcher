# Development plan: from nothing to v1.2

Status: **proposed by Claude on 2026-12-16**, at the GM's request ("plan development and create a v1.2"). Nothing here is decided until the GM says so. Scope comes from [V1-SCOPE.md](V1-SCOPE.md); architecture from [PRD.md](PRD.md) §5; screens from the v1, v1.1 and v1.2 rows of the design canvas (`mockups/V1*.dc.html`, `V11*`, `V12*`).

## 1. How the work is cut

Seven milestones. Each one ends with something the GM can open and try, and the next one starts only after that try. *Why:* the same reason as the v1 / v1.1 / v1.2 split itself: a small working thing is easier to judge than a large unfinished one, and the riskiest unknown (does the SDK route work at all) is answered first, before anything is built on top of it (PRD §11 step 1).

| # | Milestone | Ends with | Size |
|---|---|---|---|
| M0 | **Proof that the SDK route works** | A pass/fail list, filled in | small |
| M1 | **Join and call** | Two or more people join by link and talk | large |
| M2 | **GM side: games, links, authority** | The GM creates a game, copies links, players join with them | large |
| M3 | **Chat, dice and the log** | `/r 2d6+1` works, private messages work, a log file exists | medium |
| M4 | **Screen share, layout, settings panel** | The GM shares an Excalidraw tab; players see it in the middle | medium |
| M5 | **OBS link and room video quality** → **v1 done** | A first real session can run and be recorded | medium |
| M6 | **v1.1:** speaking outline, soft mute, Away, bell | Break flow works end to end | small |
| M7 | **v1.2:** music from a browser tab | Players hear the GM's music with their own volume | medium |

Sizes are relative guesses, not time estimates.

## 2. Choices to make before the first line of code

Three choices were open in PRD §12; storage (2.2) has since been decided by the GM. Each has a recommendation; all three sit behind a small module, so changing one later is contained.

### 2.1 Build stack — recommended: Vite + TypeScript + React

- **TypeScript.** *Why:* the app is mostly messages between browsers (chat, rolls, mute, away, music state). Typed messages catch a renamed or missing field at build time instead of during a session. The SDK ships its own type definitions.
- **Vite.** *Why:* one dev command with instant reload, and a build that outputs plain static files (PRD principle 2: no server of our own). The PRD's earlier leaning was plain modules with no build step; that stops being practical once TypeScript and npm packages are in.
- **React.** *Why:* the settings panel, menus, popovers and tiles are a lot of small UI state; writing that by hand is more code and more bugs than a UI library. React rather than a smaller library because Excalidraw is a React component (PRD §7.3), so React arrives with the built-in board anyway; choosing it now means one UI library for the life of the project instead of two.
- *Rejected:* plain DOM code (too much hand-written state handling); Svelte or Preact (smaller, but a second framework or a compatibility layer once Excalidraw comes back).

### 2.2 Where games are stored — decided by the GM on 2026-12-16: a folder on disk

- The GM's settings, the games, the GM-side part of player settings and the logs are saved in a **folder on the GM's machine**, chosen and changeable in Game settings, with a **format version** recorded in it (PRD §5.10, V1-SCOPE item 9).
- *Earlier recommendation, replaced:* Claude had proposed browser storage with Export / Import for v1 as the quicker start. The GM chose the folder: plain files that can be backed up and moved, and safe upgrades through the version number.
- *What it means for the build:* the GM side needs Chromium's folder access (File System Access API), a first-run "choose a folder" step, and an upgrade step keyed on the format version. All of it sits in one storage module. Players' pages are unaffected and work in any modern browser.
- *To verify in M2:* that Chromium on the GM's Linux remembers the folder permission between runs (it does for installed web apps since Chrome 122, PRD §5.6).

### 2.3 Hosting — recommended: local for development, a free static host for the first real test

- M0 to M2 run from `localhost` on the GM's machine (browsers allow camera and microphone there).
- From the first test with a second person on another network, the site needs HTTPS on a public address. Options: GitHub Pages (free for public repositories; a private repository needs a paid plan), Cloudflare Pages or Netlify (free, work with private repositories). *Recommendation:* decide at M1; nothing in the code depends on it. Room passwords and player IDs live in the link fragment (PRD §5.4), so the host never sees them whichever is chosen.

## 3. Where the code lives and how it is built

- **Folder:** `web/app/` in this repository, next to `web/docs/`. *Why:* the docs and mockups it implements stay beside it.
- **Branch:** a new branch `web-app-v1` off `restructure-launcher-and-web`. Never `main`, never a force-push (the GM's standing rule). One or more commits per milestone, pushed only when the GM asks.
- **Structure (four parts, so that each risk has one home):**
  - `rtc/`: the only code that touches the VDO.Ninja SDK. *Why:* the SDK is young and may change (PRD §5.1); a change is then fixed in one place. It also keeps the rule "never use the signalling connection as a message bus" in one file.
  - `protocol/`: every message type, with a protocol version number. *Why:* PRD §12 "version mismatch": if the site is updated mid-session, pages can warn instead of failing silently.
  - `state/`: the GM's page as authority, snapshots for late joiners, the storage module (2.2), the log.
  - `ui/`: screens and components, following the mockups.
- **Pinned SDK version:** `@vdoninja/sdk` 1.6.2 (latest on npm on 2026-12-16, published 2026-10-04, MPL-2.0).

## 4. Milestones in detail

### M0 · Proof that the SDK route works

A throwaway page, not the app. It answers the questions everything else rests on. Pass/fail list:

1. Two browser pages on different networks join one room and see and hear each other.
2. A data message goes to everyone, and to one peer only.
3. One page publishes **three separate streams** at once (camera, a shared tab, tab audio). The SDK's `publish()` is documented for one stream per SDK object; the likely shape is one SDK object per stream. *This is the largest unknown for v1 (screen share) and v1.2 (music).*
4. A stream published by the SDK opens in an ordinary VDO.Ninja view link (needed for the OBS link, PRD §7.10).
5. Bitrate can be changed while publishing (`updatePublisherMedia`), for Room video quality.
6. A page reload rejoins on its own; a pulled network cable recovers.
7. Six pages in one room stay up for 30 minutes (fake cameras are fine).

*Why a spike when the GM declined one on 2026-12-15:* that was a spike to *compare* the SDK with the iframe route. This one does not compare anything; it is PRD §11 step 1, the first slice, kept small. *If items 1, 2 or 6 fail:* stop and rethink (PRD §10, fallback: the iframe plan). *If 3, 4 or 5 fail:* the plan changes shape for that feature only (for example our own watch page for OBS).

**Results so far (2026-12-16, automated run on the GM's machine: Chromium 159, six headless pages with fake cameras, hosted VDO.Ninja signalling):**

| # | Check | Result |
|---|---|---|
| 1 | Pages join and see and hear each other | **Pass** with 6 pages on one machine. Two different networks: still to try by hand. |
| 2 | Data to everyone and to one peer | **Pass.** The broadcast arrived exactly once; the private message reached only its target. |
| 3 | Three separate streams from one page | **Pass,** with one SDK object per stream. The SDK's source confirms one publish per object ("Already publishing on this connection"). Real tab capture: still to try by hand. |
| 4 | Stream opens in a VDO.Ninja view link | **Pass** (`salt: "vdo.ninja"`, room and password in the link). In OBS itself: still to try by hand. |
| 5 | Bitrate change while publishing | **Not proven.** The call succeeds, but the fake camera needs so little bitrate (about 100 kbps per person) that a cap makes no visible difference. Needs a real camera. |
| 6 | Reload rejoins | **Pass,** same stream ID, everyone sees the page again within about 40 seconds. Network drop: still to try by hand. |
| 7 | Six pages for 30 minutes | Not run yet (`node test/auto.mjs --soak 30`). |

*What this settles:* the SDK route works for the basics, and the "one SDK object per stream" shape is the design for screen share (v1) and music (v1.2). *Learned on the way:* hidden browser tabs are throttled, so the app must not depend on timers in a background tab; the test script starts Chromium with throttling off.

### M1 · Join and call (V1-SCOPE items 1, 2, 3, part of 7)

Join screen (name, devices, password); video tiles in a grid; avatar when the camera is off; mic and camera buttons with the ▾ device switch; per-person volume in the tile ⋮ menu; Leave; top bar with the game name; reconnect states ("reconnecting…", "waiting for the GM"). No GM features yet: the room comes from a hand-written link.

*Why this first:* it is the part VDO.Ninja's own app did for us and we now own (PRD §5.1 accepted cost); every later feature sits on it.

**Result (2026-12-16):** built in `web/app/` (commit 2141527). Unit tests 8 of 8; the automated call check (`test/call.mjs`, three fake-camera pages) 7 of 7: join with picture and sound, mute and camera-off shown on the others, a late joiner learns who is muted, Leave removes the tile in milliseconds, a closed tab in about 0.1 s, a reloaded page is back in 0 to 2 s. **Not yet confirmed by hand** with real devices and a second person (the GM could not test properly on one machine: two windows share one microphone and one pair of headphones, so the two directions cannot be told apart by ear).

*Added during M1, from the GM's first try of the M0 page:* a page that leaves or closes sends "bye", and every page pings the others every 2 seconds. *Why:* the SDK alone notices a vanished peer only after about 25 seconds (it tries to recover the connection first), which showed as frozen tiles and red errors on the test page. With "bye" the tile goes at once; a peer silent for 6 seconds shows "reconnecting…".

*Known gaps in M1:* the avatar is the name's first letter (picture upload comes with the settings panel, M4); "Camera off" stops sending video but keeps the camera light on; nothing shows who is talking (the speaking outline is v1.1, and the one-machine test above suggests pulling a simple version forward).

### M2 · GM side: games, links, storage, authority (items 7, 8, 9)

Table / Game settings switch; game picker and "+ New game"; room password; player list with one fixed link each; guest links (joins as, valid for, revoke); the storage folder (choose, change, format version); Remove game with its confirmation; the GM's page as authority with a snapshot for late joiners; Remove from session; End session; the session timer.

*Why before chat:* chat, rolls and everything after need to know who is the GM and who is who; that identity comes from the links.

**M2 as built (2026-12-16).** Code in `web/app/` (`src/state/game.ts`, `store.ts`, `session.ts`; `src/ui/GmApp.tsx`, `GameSettings.tsx`). Choices made while building, with reasons:

| Choice | Why |
|---|---|
| The page without a link is the GM's side; there is no separate GM address or login | The GM is whoever holds the storage folder. One address to remember, nothing to sign in to. |
| Folder layout: `table.json` (format version, GM name), `games/<id>/game.json`, `removed/` | One file per game is easy to back up, copy to another machine or read by hand. |
| The format version is written into `table.json` and every `game.json`; a folder from a newer app opens read-only | Guards against an old page damaging newer data after a breaking change (the GM's reason for wanting a version). |
| Remove game: type the game's name, then the folder is moved to `removed/<id>-<time>/`, not erased | A lost campaign costs far more than disk space; a slip can be undone by hand. |
| Game settings shows only the folder's name, not the full path as on the mockup | Browsers do not tell a page the full path of a folder. |
| The GM's side needs Chromium, Chrome or Edge | Only those can write into a real folder. Players can use any browser. |
| Letting people in: a link carries the player's ID and a key; the page shows it to the GM's page only; the GM's page sends everyone the list of who is in; pages show the GM and that list | The key never reaches other players. One place decides, so "new link" and "remove" take effect for everyone at once. |
| Nobody new is let in while the GM's page is away; the call between those already in goes on | Simple and predictable; the alternative (players vouching for each other) would let a removed player back in. |
| Remove from session lasts until the table is opened again; it is kept in memory only | Matches the board text; a permanent ban is "Make a new link" or "Remove player". |
| (Replaced, see "Ways to join, simplified" below) "This session" guest links are deleted when the GM ends the session | That is the only moment the app knows the session is over. Closing the tab without End session keeps them. |
| The name a player types wins over the name the GM gave, and is saved back into the game | Player settings live on the GM's side (PRD §5.10); the player knows how they want to be called. Settled the open point from M1. |
| The table stays connected while the GM looks at Game settings | The GM must be able to copy a link or add a guest mid-session without dropping the call. |
| Writes to the folder run one after another | Two writes to one file at the same moment lost data in testing. |

Limits known and accepted for now: this is not encryption (someone with the room password and their own client could still connect; changing the password is the hard stop); a removed guest can return through the same guest link in a new tab, so the link must be revoked too; the OBS link and room video quality on the Game settings board come in M5.

Checks: unit tests 22 of 22; `test/gm.mjs` has 14 browser checks (create game, links, refusal of a wrong key, settings during a call, new link, guest and watch-only links, remove from session, end session, data after reload, remove game).

**Result (2026-12-16):** run against the built site (`npm run preview` on 127.0.0.1:5173) with Chromium 159.0.8154.58 on Arch Linux, over the real signalling server (wss.vdo.ninja). Unit tests 22 of 22, build clean. `test/gm.mjs` 14 of 14: the old link was out 2 to 4 ms after "Make a new link", a removed player was out in about 0.2 s, End session closed the table for everyone in 12 ms. The M1 check `test/call.mjs` still passes 7 of 7 (mute shown in 2 ms, Leave in 4 ms, a closed tab in about 0.1 s, a reload back in 0 s). One fix to the test, none to the app: `gm.mjs` counted 13 checks while it runs 14, so it reported "14 of 13" and failed; the count is now 14. Also tried by hand the same evening: two machines in the same home network (Arch Linux and a Mac) joined one game and the call worked (the Mac needed Chromium started with `--unsafely-treat-insecure-origin-as-secure` for the plain-http LAN address, since camera and microphone need a secure origin). Later that evening (2026-12-16) the user found that deleting `pass` from a player link while the join screen was showing still let them in: the join screen kept its state, the old password included, when only the hash changed. Fix: the join screen and the table are rebuilt whenever the link changes (`key={location.hash}`), the waiting hint now says the link or its password may be out of date, and the password's Change button is disabled while the table is open. `test/gm.mjs` gained a check for this case and runs 15 of 15.

**Ways to join, simplified after the GM's first try (2026-12-16, same evening).** The GM found the password row pointless, the guest links overlapping with the player list, and the "valid" choice unnecessary. Alternatives discussed and dropped: a single invite link where people pick themselves from a "Who are you?" list (GM: people being able to choose someone else's name is an inconvenience even among friends), and a single invite link that creates player rows by itself. Decided by the GM:

| Decision | Why |
|---|---|
| Three ways in besides the GM: listed players (own link each), one **guest player link**, one **spectator link** | Listed players keep an identity; the two shared links cover "someone extra tonight" and "someone who only watches" without any setup. |
| Exactly one guest link and one spectator link per game, always there; no create, no revoke, no "valid" choice. Each has "New link" | GM: "I don't need a valid button." A list of guest links with options was more machinery than the case needs. |
| A guest player is shown to everyone as "Name (Guest)"; the GM's page adds it, the guest cannot remove it | So nobody takes a guest for a listed player. |
| Spectators: everyone sees how many there are (top bar), not who; the spectator's own page says on the join screen and at the table that they only watch | The players should know they are watched; the spectator should not wonder why there is no microphone button. |
| No visible room password. The app generates a room secret per game and puts it in the links | GM: wants games without passwords. Nobody ever typed it, since it travels in every link. It stays under the hood because the room's address is derived from it. |
| "Reset all links" replaces "Change password": new room secret and new keys for every player, guest and spectator link, after a confirmation. During a game it ends the session first | GM asked for a reset button that works during a game. Everyone at the table holds an old link anyway, so ending the session is the honest effect. |
| The GM's name is set per game, in Game settings ("You, the GM"), next to the GM's picture | GM: name and avatar belong where the game is set up; a GM may go by a different name in each game. |
| "Start session" button in Game settings goes straight to the table with the camera and microphone used last time; the preview screen appears only if a device cannot be opened | GM: should not have to go through several windows before a game. Devices can still be changed at the table. |
| Until the GM starts, players, guests and spectators see a centred "The game has not started yet" and join by themselves afterwards | GM asked for a clear text; the small grey hint looked like a successful join of an empty room. |
| The storage folder is shown as the **workspace** in the top bar of Game settings, above the game picker, not as a row of one game | GM: it is a level higher than any game, a workspace for all of them. |
| The player list shows only "in the session" or nothing; no "never joined yet", no last-seen date (the date is still saved) | GM: excessive information. |
| Avatar pictures pulled forward from M4: the GM chooses theirs in the "You, the GM" row (saved in the game file), a player on the join screen (saved in their browser). Cropped to 128 px, sent to the others with the mic/camera state, shown when the camera is off | GM expected to set name and picture in the same place. Kept small because it is stored as text and sent to every page. Storing players' pictures on the GM's side (PRD §5.10) is left for the settings milestone. |
| "The game has not started yet" is a contrast block at the top centre, above the tiles | GM: drawn over the tiles it was hard to read when the person's own camera was on. |
| The GM's picture is chosen with the same "Choose… / Remove" buttons and wording as on a player's join screen | GM: a bare round picture did not look like a control; both sides should look alike. |
| The "Table" tab is greyed out until Start session was pressed | GM: one way to start, and the tab should not look like a second one. |
| "New link" is called "Replace link", is a normal button, explains itself and confirms with "Replaced ✓" | GM: as grey text that changed nothing visible it looked not clickable and its meaning was unclear. |
| A shared link remembers nothing in the browser beyond the tab: each guest and spectator starts with a blank name and picture; the same tab keeps them across a reload | GM: several people use the link, each must be themselves. |
| Reloading the GM's page continues the running session (same timer; people at the table are let back in by themselves) | GM: a refresh on Game settings reset the game. The tab remembers which session runs and since when. People removed earlier in that session are not remembered across the reload (accepted for now). |
| Start session shows only "Starting…" while the camera opens; the preview form appears only if a device cannot be opened | GM saw the old preview flash for a second and took it for a leftover. |
| While a new game is being named, the heading says "New game" and the current game's picker and "Remove game" are hidden | GM thought they were still acting on the old game and could delete it. |
| A chat of their own for spectators: not built; spectators read the table's chat (see M3) | Raised by the GM ("maybe, not sure"). Settled for now in M3, open to change after a real session. |

Also fixed the same evening: the join screen kept the old password when the link was edited in the address bar (see the Result above).

Checks after this change: unit tests 24 of 24; `test/gm.mjs` has 17 browser checks (adds: the not-started screen and Start session in one click, "Name (Guest)", the spectator notice and count, Reset all links).

**Result (2026-12-16, same evening):** unit tests 24 of 24, build clean; against the built site on 127.0.0.1:5174, `test/gm.mjs` 17 of 17 and `test/call.mjs` 7 of 7; a separate one-off check of "Reset all links" while the table was open put the joined player and guest out at once (both saw the session ended), returned the GM to Game settings, kept the old player and guest links on the not-started screen and never let them in, and let the new player link in after Start session.

**Workspace, player status and avatar pictures (2026-12-16, later):** `test/gm.mjs` now has 18 checks (adds: with the camera off, the others see the picture that person chose; the status checks follow the shorter wording). Result: unit tests 24 of 24, build clean; against the built site on 127.0.0.1:5174, `test/gm.mjs` 18 of 18 and `test/call.mjs` 7 of 7. A one-off browser check covered what `gm.mjs` does not: the GM chose a real PNG through the "You, the GM" picture button, started the session, and a joined player saw that picture in the GM's tile once the GM turned the camera off (and the video again when it came back on); on a player's join screen a real PNG given to the file dialog showed in the preview row as a 128 px picture and was still chosen after a reload.

**Fixes from the GM's try (2026-12-17):** `test/gm.mjs` now has 20 checks (adds: a second guest on the same link starts with a blank name and picture; reloading the GM page keeps the session, same timer, everyone back by themselves; the not-started check also requires the Table tab to be greyed out). Result: unit tests 24 of 24, build clean; against the built site on 127.0.0.1:5174, `test/gm.mjs` 20 of 20 and `test/call.mjs` 7 of 7. One fix to the test, none to the app: the guest's picture was seeded through the browser's saved preferences, which a shared link now deliberately ignores, so the camera-off picture check timed out; the test now seeds it in that tab's sessionStorage, where a guest's own choice is kept. A one-off check covered reloading the GM page while it showed Game settings during a session: the page came back on Game settings with the Table tab enabled, the player was shown "in the session" and still saw the GM, the timer kept counting, and the Table tab then opened the running table.

**No preview flash, New game on its own (2026-12-17):** no new checks. Unit tests 24 of 24, build clean; against the built site on 127.0.0.1:5174, `test/gm.mjs` 20 of 20 and `test/call.mjs` 7 of 7.

### M3 · Chat, dice and the log (items 5, 10)

Chat with the "To" chip (everyone or one person); `/r` and `/br` with the dice notation from PRD §7.7; the log of every message and roll, one file in the storage folder per time the table is opened.

*Why the log now and not later:* the GM wants a game reproducible from its log (PRD §7.6a); that only works if it records from the first real session.

**As built (2026-12-17).** What was chosen and why:

| Choice | Why |
|---|---|
| Every message and roll goes **through the GM's page**: a page sends "say" to the GM only; the GM's page stamps it with time and name, logs it and passes it on to the people who may see it | One order of messages for everyone; names cannot be faked by an edited page; a page that was not let in gets nothing; late joiners get the history from one place; the log is complete without extra copies. The GM's page already has to be there for a session to run, so this adds no new point of failure. Cost: while the GM's page is away the chat is paused (the input says so). |
| **All dice are rolled on the GM's page**, with [`@dice-roller/rpg-dice-roller`](https://github.com/dice-roller/rpg-dice-roller) 5.5.4 (MIT) | This changes PRD §7.7 ("rolls are made in each person's browser"). Blind rolls had to be made on the GM's page anyway; making all of them there leaves one code path, and the result does not depend on the sender's page. The library covers keep/drop, exploding dice, Fudge dice and arithmetic, and reports each die (principle: do not reinvent). It is 720 kB (209 kB gzipped), so it is loaded only on the first roll and only on the GM's page; players never download it. |
| `/r 2d6+1` is an open roll; `/br d20` is a **blind roll**: only the GM sees the result. The same command on the GM's page is the GM's **secret roll** | One mechanism for two PRD features (blind roll, hidden GM roll): "the result stays on the GM's page". The numbers are not sent to the other pages at all, so they cannot be read out of the page. Others see "made a blind roll · d20"; for the GM's own secret roll not even the dice are shown, because the modifier can give the scene away. |
| **Reveal to everyone** on a blind or secret roll (GM only) | PRD §7.7. It re-sends the same message with its numbers; pages replace it in place, so the order of the chat does not change. |
| A roll with the "To" chip set is a private roll (sender and that person) | "Roll to GM" from PRD §7.7 falls out of two things that already exist, with no extra command. |
| **"To" chip**: Everyone, or one person (the GM, a player, a guest). No `/w` or `/gm` commands yet | The chip is visible and cannot be mistyped; commands can be added later without changing anything else. |
| **Private messages between players are not shown to the GM**, but they pass through the GM's page and are written to the log | PRD §7.6: players should be able to talk privately as at a real table. PRD §7.6a: everything is logged so a session can be reconstructed. That makes privacy a promise of the screen, not encryption, so the chat's header says "saved in the GM's session log". The GM setting "show me private messages" (off by default) is not built yet. |
| **Spectators read the chat and cannot write**; nobody can write to a spectator. No separate spectator chat | The GM was unsure ("maybe they can have their own chat"). Reading costs nothing and is what a recording or a watching friend needs; writing would put people nobody can see or hear into the conversation. A spectators' own chat can be added later if it is missed. The GM's page refuses a spectator's message even if the page is edited to send one. |
| Late joiners (and everyone after a GM reload) get the last 300 messages they may see | Scenario J in the PRD: someone who joins late should not have to ask what was said. 300 keeps the transfer small. |
| The **log** is `games/<game>/logs/<start time>.jsonl` in the workspace folder: one JSON object per line, with a time: session start/resume/end, who joined, left or was removed, every message and roll (private and blind ones in full), every reveal | PRD §7.6a. JSON Lines because adding a line cannot damage what is already written and a crash loses at most the last moment; one file per session matches "each time the table is opened". The file is named after the local start time so the GM can find an evening by its date. No UI for it yet (V1-SCOPE item 10). |
| After a reload of the GM's page the chat is **read back from the log** | A reload must not reset the game (GM, 2026-12-17). The log already holds everything, so no second copy is needed. |
| Log lines are collected for 0.3 s and written together | Each write to a folder file rewrites the file; batching keeps that cheap. A crash can lose the last 0.3 s. |
| The chat sits in a panel on the right with an **icon rail** beside it; clicking 💬 hides or shows the panel; a hidden chat shows a count of new messages | UI.md §2c (rail decided 2026-12-15). Settings joins the rail in M4. The panel is open by default so nobody has to find it; whether it is open is remembered per browser. |
| Web addresses in messages are clickable; nothing else in a message is interpreted | Sharing a link is the common case; rendering anything more (HTML, Markdown) would let one page change what another shows. |
| Dice that cannot be read give a note to the sender only, not stored | Nobody else needs to see a typo. |
| Typing `/` opens a small list of the commands above the input (arrows, Tab or Enter to take one); after `/r ` it shows the dice notation with examples | GM, 2026-12-17: "I don't see any suggestions when I type /". A slash that offers nothing looks broken, and nobody remembers `4d6kh3`. The list goes away once the first die is typed, so it does not cover the chat. |
| The chat's left edge can be dragged (260 px up to 60% of the window; double-click for the usual width); the width is remembered per browser | GM, 2026-12-17: "I can't increase the size of the chat". UI.md §2c already said the panel is resizable. Per browser because screens differ between the GM's and each player's machine. |
| In Game settings, while the session runs, the button in the "You, the GM" row is **"■ End session…"** (asks first), not "Back to the table" | GM, 2026-12-17: the button where "Back to the table" stood "probably should be End game". The Table tab already goes back, so the big button repeated it; ending the session was only possible from the table. Start and End now sit in the same place. |
| The GM's name and picture, changed in Game settings **during** a session, show to everyone at once | GM, 2026-12-17: "when I am updating my image or name, it's not updated right away during the game". Until then it applied from the next session, which looked like the change was lost. Messages already in the chat keep the name they were sent under, like any chat. |
| Messages changed the protocol number to 3 | Pages still on the old version show "someone uses a newer version, reload" instead of silently missing the chat. |

**From the GM's try on 2026-12-17 (evening), written down before any change:**

| What the GM said | What follows, and why |
|---|---|
| "In Game settings when I started the game, I have a button to end the game, but not the button to jump there. I'd prefer having 2." | While the session runs, the "You, the GM" row gets **both**: "🎲 Go to the table" and "■ End session…". *Why:* the afternoon's change swapped one for the other on the grounds that the Table tab at the top already goes back; in use the GM looks for the way back where Start was pressed, not in the top corner. The Table tab stays too. Going to the table is the main button; ending is the quieter, red one beside it, and still asks first. |
| "When I am doing the roll, it goes to the person that I chose. But when I do /br it goes only to the GM, independent of whom you chose. I think it's not obvious and should either behave differently, or have some explicit marking (don't know which)." | **Decided for now by Claude, open to change: explicit marking.** As soon as `/br` is typed, the "To" chip is replaced by a fixed label: for a player "Blind roll: only the GM sees the result", for the GM "Secret roll: only you see the result"; the choice made in "To" comes back when the command is gone. *Why marking and not different behaviour:* a blind roll is defined by who sees the result (the GM alone), so "To" has nothing to choose there. The other behaviour would be "`/br` with To = Ann means Ann and the GM see it", which is the same as a private `/r` to Ann plus the GM looking over her shoulder, a new kind of roll with nobody asking for it. If the GM later wants "show this roll only to Ann", a private `/r` already does it. |
| "Make the chosen images big, so even if a person prefers not to use the camera during the game, we clearly see their avatar when the camera is turned off." (19:44; "to the notes and maybe change, not sure about this one; need to change how it looks") | **Noted, not built; the look is not decided.** *Why it matters (GM):* someone who plays without a camera should still be clearly present at the table, not a small circle in a grey tile. *Facts for the design:* pictures are stored at 128 px today and shown as a circle about a third of the tile (at most 120 px); to fill a tile sharply they need to be stored larger (about 512 px), which raises the size limit of the picture message, and pictures chosen before the change stay soft until chosen again. *Claude's proposal, to be shown before building:* the picture fills the whole tile like a camera image, with the name plate on it as now and a small "camera off" mark; people without a picture keep the initials circle. |

Not in M3, on purpose: the GM's "show me private messages" setting, turning the log off, `/w` and `/gm` commands, 3D dice, roll buttons.

### M4 · Screen share, layout, settings panel (items 4, 6)

GM share button (start and stop); the shared tab in the middle with tiles around it; grid when nothing is shared; "Always grid" option; the grouped settings panel (you, microphone with level meter and sensitivity, camera, sound, layout and appearance); dark / light / system theme.

### M5 · OBS link and room video quality → v1 done (rest of item 8)

Watch-only link with resolution, frame rate and audio options; Room video quality (Auto / Low / Balanced / High) set by the GM and sent to everyone. Then a **dress rehearsal**: the GM and at least two other people on real home connections for an hour.

*Why last in v1:* both depend on M0's answers (items 4 and 5 of the list), and on the layout from M4. *Reminder:* the reading list in OPEN-QUESTIONS item 52 is best read before this milestone.

### M6 · v1.1 (V1-SCOPE v1.1)

Speaking outline (from audio level); GM soft mute; ☕ Away with the dimmed screen and "I'm back"; "Break's over: call everyone back", per-tile "Ring", and the "Call everyone back?" prompt.

### M7 · v1.2 (V1-SCOPE v1.2)

Music as its own stream from a browser tab's audio; the music bar; GM levels ("sent to everyone", "what you hear yourself"), Switch tab, Stop music; player volume and "Mute for me".

Two points to settle inside this milestone:

- **Cover and title "read from the tab".** A web page cannot read another tab's title or artwork directly. Options, in order of effort: a low-frame-rate video of the tab shown as the cover with no text title; the GM types a title; a small browser extension that reads the tab's media information (PRD §7.8). *Recommendation:* start with the tab picture and an editable title; add the extension only if the GM misses automatic titles.
- **What the GM hears.** The tab keeps playing on the GM's speakers at its own volume unless the capture asks the browser to silence it (`suppressLocalAudioPlayback`), after which the app plays it back at the GM's chosen level. To verify on the GM's Chromium on Linux.

## 5. Testing

- **Automated, on every change:** unit tests for the dice notation, the message protocol and the GM-authority logic (no browser needed).
- **Automated, several fake people:** a browser-automation run (Playwright) that opens several pages with Chromium's fake camera and microphone, joins one room and checks tiles, chat and a roll. *Why:* PRD §12 "testing plan": six people cannot be gathered for every change.
- **By hand, per milestone:** the GM tries the milestone; the result and anything surprising is written into this file.
- **Limit to know about:** Claude's own cloud workspace is not allowed to reach VDO.Ninja's servers today (checked 2026-12-16). Either the GM allows `vdo.ninja` and `wss.vdo.ninja` for it (one approval card), or anything that needs a real connection (M0, the multi-page run) runs on the GM's machine through Remote Control, the same way commits are made today. Real cameras, microphones and tab capture can only be tried on the GM's machine either way.

## 6. Risks specific to this plan

| Risk | What happens then |
|---|---|
| Three streams from one page do not work (M0 item 3) | Screen share replaces the camera while sharing; music waits for an SDK fix or goes through a virtual audio device (launcher PRD §17.8). |
| SDK streams do not open in VDO.Ninja links (M0 item 4) | Our own watch-only page for OBS; more work in M5. |
| Tab audio capture is unreliable on the GM's Linux Chromium | Capture from an input device instead (PRD §7.8 already allows it). |
| The rebuilt call is worse than VDO.Ninja's (echo, device switching) | Found in the M5 dress rehearsal, before a real game depends on it; fallback for a session is plain VDO.Ninja as today. |
| Hosted signalling throttles reconnects | Back-off in `rtc/`; no tight reconnect loops (PRD §5.2). |

## 7. What this plan changes about earlier rules

Until now the standing rule was documentation only, no code (GM, 2026-12-15). Building starts **only when the GM confirms**, and starts with M0. Decisions made during the build are written back into the PRD or V1-SCOPE with their reasons, as before (PRD principle 15).
