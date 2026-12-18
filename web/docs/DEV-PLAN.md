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
| ~~A roll with the "To" chip set is a private roll (sender and that person)~~ **Replaced on 2026-12-17, 23:45 by the GM's rule below ("From the GM's try of M4"): a roll never follows "To".** | "Roll to GM" from PRD §7.7 falls out of two things that already exist, with no extra command. |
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

**Started 2026-12-17, 23:06** on the GM's word ("go. And we'll decide later"), after the evening's design decisions (OPEN-QUESTIONS items 60, 61, 64, 73 to 78). Written before the code, as the GM asked. Where the GM has not decided, the choice below is Claude's and is marked so; all of it is open to change after a try.

| What | How, and why |
|---|---|
| **Screen share: who** | Only the GM shares (V1-SCOPE item 4). One button in the GM's bottom bar with the standard share icon; it only starts and stops (OPEN-QUESTIONS 49). The browser's own picker chooses a tab, a window or the whole screen. *Why no "Board" entry yet:* "what players see" is the board or a screen share (item 73), and v1 has no built-in board, so today the slot has one source. The button is built so a second entry can be added without moving it. |
| **Screen share: how it travels** | A second stream from the GM's page, named after the GM's stream with `_screen` at the end, sent through its own SDK object. *Why:* the SDK sends one stream per object (M0, item 3), and a separate stream can later get its own quality and its own OBS link (item 65). Sound of a shared tab travels in the same stream. |
| **Screen share: who shows it** | The GM's roster message says "a screen is being shared"; a page fetches the screen stream only while the roster says so, and only the stream named after the GM. *Why:* everything a page shows is decided by the GM's page (M2), and the roster is repeated every few seconds, so a page that missed the start or the stop heals by itself and a late joiner gets the share at once. Spectators see it too. |
| **Screen share: the GM's own view** | The GM's page shows the share in the middle like everyone else's. *Why:* the GM sees what the players see (the same reason as the "pure player view" in the mockups). Known side effect: sharing the whole screen while this page is visible shows a picture in a picture; sharing a tab or a window does not. |
| **Stopping** | The button, the browser's own "Stop sharing" bar, End session, or a reload of the GM's page (a browser asks for a click before every share, so a reload cannot continue one). Start and stop go into the session log. |
| **Layout without a share** | A grid of faces that always fits: the number of columns is worked out from the free space, so every face is fully visible and as large as possible, whatever the window shape or the chat width. *Why:* the GM's idea of 2026-12-17 (item 74): "stretch the chat: the board shrinks, the tiles move, everyone is always visible". Until now the columns came from the head count alone. |
| **Layout with a share** | The share takes the middle; the faces go into a strip, at the side or on top. "Auto" picks the place that leaves the share larger for this window (a wide window: at the side; a tall one: on top), and the strip's faces are fitted the same way as the grid, so nobody is cut off. *Why:* the share is what people look at; the faces must stay visible (item 74). |
| **Layout setting** *(Claude's choice of options)* | In Settings, per device: **Auto**, **Faces at the side**, **Faces on top**, **Grid** (the share is one tile among the faces). *Why these:* V1-SCOPE item 6 asked for "Auto / Always grid"; the two middle ones are the two places Auto chooses between, named by the GM in item 74 ("faces left of the board, above. Grid"), so they cost nothing extra. "Speaker big, the others small" from the same note needs the speaking detection of v1.1 and is not in. |
| **Settings: where** | A ⚙ at the bottom of the side rail, under 💬. It opens in the same panel as the chat, one at a time; clicking the lit icon closes the panel. The panel keeps one width for both and is dragged at the same edge. *Why:* the rail was decided on 2026-12-15 (UI.md §2c: Chat on top, Settings at the bottom); one panel that behaves one way is the GM's consistency rule (item 61), and the GM disliked settings in two places (item 48). The rail is now shown in every room, also where there is no chat. |
| **Settings: groups** | As decided in item 60. **You in this game:** name and picture. **This device:** microphone, camera, sound, layout, appearance. The GM's two extra groups (the game, the workspace) stay on the Game settings page. Players and the GM get the same panel. |
| **You in this game** | Name and picture can be changed during the game; everyone sees the change at once. A player's change goes to the GM's page, which decides the shown name as it does on joining (a guest keeps "(Guest)"). For the GM the same two fields are the ones in Game settings ("You, the GM"): one value, reachable from both. *Why both for the GM:* the player has the same pair (join screen before the game, the panel during it), so the GM's page and the player's page work alike (item 60: "settings for master and player similar mostly"). |
| **Microphone** | Device; a live level bar; **Voice cleanup** (the browser's noise suppression, echo cancelling and automatic volume) on by default, with a switch to turn it off. **Sensitivity:** "Auto" by default; when set by hand, a marker on the level bar, and sound below it is not sent. *Why:* the GM asked for an adjustable threshold (2026-12-16, "порог звука настраиваемый для микрофона") grouped with everything about the microphone. *Why Auto first:* the browser's cleanup is right for most rooms; a threshold set wrong cuts off quiet speech, so nobody should have to touch it. |
| **Camera** | Device. The person's own tile is the preview. |
| **Sound** | Speakers (where the browser can choose them) and a "Play a test sound" button. Per-person volume stays in each tile's ⋮ menu. |
| **Appearance** | Theme: **System** (default), **Dark**, **Light**, kept per device (item 60). The GM can **set the theme for everyone** in Game settings (Dark or Light); while it is set, the switch in the panel is greyed out with a line saying the GM chose it (item 64, decided 22:12). A custom theme made by the GM is not built yet; the enforcing works the same way once it is. *Why System by default:* it follows what the person already chose for their computer. |
| **Bottom bar** | Mic ▾ and Camera ▾ stay as the quick device switch (V1-SCOPE item 7); the panel and the bar show and change the same choice. |
| **Not in this round** (the big avatar and chat pictures were added later the same night, see below) | The board (item 73), the big avatar, chat pictures, the log on/off switch, a custom game theme, "speaker big" layout, a phone layout. |

**Checked 2026-12-17, 23:55** on archlinux over the real connection: unit tests 63 of 63; `test/share.mjs` 15 of 15; `test/gm.mjs` 22 of 22; `test/chat.mjs` 12 of 12; `test/call.mjs` 7 of 7. The checks share a drawn picture instead of a real screen; a real tab share with its sound and the sensitivity threshold by ear are left for the GM's own try.

#### From the GM's try of M4, 2026-12-17, 23:39 (written before the code)

The GM's note, in Russian, in the project chat: "а, ещё небольшие фичи: когда кто-то говорит, его экранчик должен выделяться синим по границам (стандартная фича); а там где чат, должны быть ещё две кнопки: кнопка «/», которую когда нажимаешь, высвечиваются возможные команды (это для тех, кто не знает, что можно самому напечатать команду), и кнопка пошарить медиа, скрепка, тоже стандарт; и когда ты нажимаешь «/» либо начинаешь печатать команду и появляется подсказка, пусть можно стрелочками по ним понавигироваться, а то получается как-то не интуитивно."

| What the GM asked | What is done, and why |
|---|---|
| Whoever speaks gets a **blue outline** on their tile ("a standard feature"). | Pulled forward from v1.1 (V1-SCOPE v1.1 item 1). Each page listens to the sound it receives and outlines the tile while that person is louder than a quiet-room level, holding the outline for half a second so it does not flicker between words; a muted person is never outlined; your own tile is outlined from your own microphone. *Why measured by the listener and not announced by the speaker:* a browser slows the timers of a tab that is not in front, and the GM often talks from another tab (the shared one), so a "I am speaking" message would arrive up to a second late; the listener's page is in front by definition. *Why blue:* the GM's words, and the colour video-call tools use; the accent amber stays for "selected". |
| A **"/" button** by the chat input that shows the possible commands, "for those who do not know one can type a command". | A "/" button at the left of the input. It puts "/" into the input and opens the same list that typing "/" opens; pressing it again closes the list. *Why the same list:* one way to see the commands, whether reached by the button or by typing (consistency, OPEN-QUESTIONS 61). |
| **Arrow keys** through the suggestions when "/" is pressed or a command is being typed: "it is not intuitive otherwise". | The command list already took ↑ ↓, Tab and Enter; the second list (the dice examples shown after `/r `) could only be read. Now both lists behave the same: ↑ ↓ move, Enter or Tab or a click puts the choice into the input, Esc closes. Choosing a dice example fills in `/r 2d6+1` without sending it, so it can still be edited. The highlighted row is drawn more clearly. *Why:* a list that looks like the first one but cannot be walked through is exactly the inconsistency the GM noticed. |
| A **paperclip button to share media**, "also standard". | A 📎 button next to "/". It sends pictures (PNG, JPEG, WebP, GIF); pasting a picture into the input does the same. This is the "richer chat" of OPEN-QUESTIONS 68 (pictures that open full size on a click, GIFs), without the "maybe small files" part. How it works, and why: |
| | **Like every chat message, through the GM's page**, with the same "To" rules, so a picture can be private. *Why:* one path for everything in the chat (M3). |
| | **Shrunk before sending:** a still picture is scaled in the sender's browser to at most 1600 px on its long side and re-saved (about 100 to 400 KB); a GIF is sent as it is, up to 3 MB, because re-saving would lose the animation; anything bigger is refused with a line saying so. *Why:* everything travels peer to peer in small pieces over the data channel, and every viewer downloads it. |
| | **Kept with the game:** the GM's page saves each picture as a file under the game's folder (`media/` next to `logs/`), and the log line of the message names the file. *Why:* the log stays readable text, the chat comes back with its pictures after a reload of the GM's page, and the pictures are plain files the GM can keep (the same reasoning as the storage folder, PRD §5.10). |
| | **Fetched when shown:** a message carries a small preview; the full picture is asked from the GM's page when someone clicks it, and for the history a late joiner gets the previews only. *Why:* joining late must not mean downloading every picture of the evening. |
| | **Shown** as a preview in the chat; a click opens it full size over the table, Esc or a click closes it. |

| "О, ещё в Appearance пусть будет возможность увеличить или уменьшить размер интерфейса" (23:41: in Appearance, a way to make the interface bigger or smaller). | **Interface size** in Settings → Appearance: "A−", the current size in percent, "A+", from 80% to 150% in steps of 10, and a click on the percent goes back to 100%. Kept per device, like the theme (OPEN-QUESTIONS 60, "this device"), and it applies to every page of the app on that device, the GM's Game settings included. *Why steps and not a slider:* the whole page re-flows on every change, and a few fixed sizes are easy to come back to. *Why in the app when the browser has its own zoom:* the GM asked for it where the other appearance choices are; it is also remembered for this app alone and does not depend on knowing the browser's shortcut. |

| "Как я уже говорил: когда будут броски кубов, пусть их видят все. Только если это не br, тогда видит только мастер (и да, все видят, что ты бросил, но не видят что; только если мастер не покажет). И такое поведение вне зависимости от того, кого ты выбрал в чатике (кому написать). И должно быть предупреждение, кому пойдёт этот бросок. Потому что иначе неочевидно." (23:45) | **Decided by the GM; it replaces two earlier choices of Claude's** (the private roll through "To" of M3, and the marking of 19:41 that covered only `/br`). The rule: **`/r` is always seen by everyone. `/br` is always seen in result by the GM alone; everyone sees that the person rolled, not what, until the GM reveals it. "To" never changes a roll.** While a roll command is in the input, the "To" row is replaced by a line saying where the roll goes: for `/r` "🎲 Everyone sees this roll", for `/br` "🔒 Everyone sees that you rolled; only the GM sees the result" (for the GM: "the others see only that you rolled"). The choice in "To" comes back for the next message. The GM's page enforces it too: a roll that arrives with a "To" is treated as a roll to everyone. *Why (GM):* "otherwise it is not obvious" who sees a roll. *Why it is the better rule:* a roll now has exactly two kinds, named by the command, and nothing else to keep in mind (consistency, OPEN-QUESTIONS 61); dice at a table are public unless the GM rolls behind the screen. *What is lost:* a roll shown to one player only. If it is ever wanted, it should be its own command, not a side effect of "To". |

**More from the same try, 23:49 to 23:56 (written before the code):**

| What the GM said | What follows, and why |
|---|---|
| "Зачем два ползунка?" (23:49, with a picture of the microphone settings: why two sliders?) | **One bar.** The level bar and the sensitivity slider were two controls for one scale, one under the other. Now the level bar itself carries a handle: the bar shows how loud the microphone is, the handle on it is the threshold, and it is dragged along the same bar. *Why:* the GM's own principle (one control per concern, OPEN-QUESTIONS item 61); and the threshold only means something against the level, so they belong on one scale. Shown only with Sensitivity "Set by hand", as before. |
| "Почему я всё ещё не вижу, чтобы мой экранчик выделялся, когда я говорю" (23:49: I still do not see my own tile outlined when I speak) | **Two bugs, both fixed.** (1) The outline was drawn on the tile itself, and the camera picture lies over the tile, so the outline was hidden under the video whenever the camera was on. It is now a layer of its own above the picture. (2) Worse, found while looking: with Sensitivity "Set by hand", **the microphone was cut off entirely**. When the gate's track takes the plain microphone's place in the call, the SDK stops the track that was sent before (`replaceTrack` always does), and the gate was listening to exactly that track. So the person was silent to everyone, the level bar was dead, and no outline could appear. Now the gate listens to its own copy of the microphone track. *Why the earlier check missed it:* it only looked at whether a sound track was still being sent, not whether it carried sound. The browser check now measures the sound at the listener: silent with the threshold above the voice, heard with it below. |
| "Там где Layout, думаю, можно иконками сделать. Но не уверен, как лучше быть" (23:51: the Layout choice could be icons, but not sure what is best) | **Icons, as a try; the GM is not sure, so open to change.** Four small drawings in one row, each a miniature of the screen: a big rectangle (the shared screen) and small ones (the faces) where that layout puts them; "Auto" shows the letter A over the drawing. A short label under each, the chosen one highlighted, the one-line explanation stays below. *Why drawings:* the options differ only in where things sit, which a picture says faster than "Faces at the side". *Why labels stay:* icons alone must be guessed (same reason as the "/" button). |
| "Когда я пытаюсь перетащить изображение в чат, у меня это не получается. Только через иконку" (23:54: dragging a picture into the chat does not work, only the paperclip) | **Drag and drop onto the chat panel.** The whole chat panel takes a dropped picture, and shows "Drop the picture to send it" while one is dragged over it. *Why the whole panel:* a small target is easy to miss, and a file dropped beside it makes the browser open the file and leave the table. For the same reason a file dropped anywhere else on the page no longer navigates away. Now three ways in, all ending in the same send: paperclip, paste, drop. |
| "И то что я не могу выбрать ничего кроме изображений, хоть и ок, но это неочевидно" (23:54: that nothing but pictures can be chosen is fine, but not obvious) | **Say it where it happens.** The paperclip's hint reads "Send a picture: PNG, JPEG, WebP or GIF. Other files are not supported yet"; a dropped or pasted file of another kind gets a note under the input: "Only pictures can be sent for now (PNG, JPEG, WebP, GIF)", with the file's name. The file dialog keeps offering only pictures. (The wording of the note was the coordinator's suggestion.) Other small files stay on the list (OPEN-QUESTIONS item 68), not built. |
| "Мы вроде договаривались, чтобы были большие иконки, когда игрок вырубает камеру... Но конкретно это я ещё не решил. Пусть будет под каким-то фичер-флагом в настройках гейм-мастера" (23:55: big pictures when a player turns the camera off; not decided yet; put it behind a feature flag in the GM's settings) | **Built behind a switch, off by default.** Game settings gets a section "Being tried" with a checkbox "Big pictures when the camera is off". It is a setting of the game (it travels to every page with the list of people, like the theme), so the whole table looks the same. With it on, a tile whose camera is off shows the person's picture large (most of the tile's height, rounded corners) over a blurred, darkened copy of the same picture that fills the tile; without a picture, a large initial. With it off, the small circle as today. *Why a game setting and not per device:* the GM asked for it in the GM's settings, and the table then looks the same for everyone. *Why "Being tried" as a section:* it is the first of the per-game on/off switches agreed in item 78 (features as internal modules the GM switches per game), and the name says honestly that it may change or go. *Picture size:* newly chosen pictures are stored at 256 px instead of 128 px so they stay sharp when large; it still fits one message (limit 60 000 characters, quality is lowered if needed). Pictures chosen earlier stay 128 px and look soft when large until chosen again. **Not decided by the GM:** whether to keep it, and the look. |
| "И в список фичей добавь форму обратной связи. Чтоб если кто-то хочет багу зарепортить, пусть письмо напишет" (23:57: add a feedback form to the feature list; whoever wants to report a bug writes a letter) | **Added to the feature list (V1-SCOPE, "Noted for later"); not built, not scheduled.** A "Report a problem" entry that ends in an email. To settle when it is built: the address the letters go to; who sees the entry (everyone, or the GM only); a plain mail link that opens the person's mail program with the app version and browser filled in (no server, fits the serverless rule, but needs a mail program set up) or a form that posts to a service (works for everyone, but is a server and a third party). *Claude's leaning, not decided:* the mail link first, because it adds no moving part. |
| "И надо будет сделать темки более настраиваемые. А то пока дефолтная светлая не очень" (23:58: themes will need to be more configurable; the default light one is not great for now) | **Noted for later; nothing changed now.** Two things in it: (1) the light theme as built does not look good to the GM; (2) themes should be adjustable. It joins the custom game theme already decided (OPEN-QUESTIONS item 64: the GM can make a custom theme per game and enforce it). To settle when it is taken up: what can be adjusted (an accent colour only, or background, panels and text too), whether a person can adjust their own device theme or only the GM the game's, and what exactly is wrong with the light theme (to ask the GM: contrast, the warm grey, the tiles?). *Claude's note, not decided:* all colours already sit in about fifteen CSS variables, so a theme is a small set of values and a custom theme is cheap to store and send. |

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
