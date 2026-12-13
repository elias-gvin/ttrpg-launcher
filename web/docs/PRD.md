# TTRPG Web Table — Product Requirements Document

**Status:** Proposed. Shape agreed in discussion with the GM on 2026-12-13; nothing built yet  
**Version:** 0.1  
**Date:** 2026-12-13  
**Product type:** Browser tool for running online tabletop RPG sessions on top of VDO.Ninja  
**Primary user:** Game Master (GM) running online tabletop RPG sessions; players as viewers and dice rollers

> **Document intent:** Describe **what** the web tool should do and **why**. Items labeled **Decided** were agreed with the GM; **Proposed** items need validation; **Open** items are unknowns. Technical findings that have not been tried yet are marked **To verify**.
>
> **No real links or passwords belong in this document.** Room names and passwords stay in the GM's private configuration, as they do for the launcher.

---

## 1. Summary

The [launcher](../../launcher/docs/PRD.md) starts the applications a session needs. It cannot help *during* the session: showing art, rolling dice, playing music and telling players what is playing all still happen in separate tools (a shared Draw.io or Excalidraw tab, a Discord dice bot, a YouTube tab shared through a second VDO.Ninja link).

The web tool brings those into one place. It is two web pages built on VDO.Ninja:

- a **GM console** the GM opens, and
- a **player page** each player opens in place of their current VDO.Ninja link.

The player page embeds the same VDO.Ninja room the group uses today and adds a board for art, a dice roller with a shared log, and a "now playing" banner. The pages talk to each other over VDO.Ninja's peer-to-peer data channel, so there is **no server to run**.

The launcher is kept. The two can be used together (the launcher opens the GM console and OBS) or separately. Which one the GM ends up relying on is **Open** (§12).

## 2. Problem

Confirmed by the GM:

- **Art.** Art and maps are shown by streaming a Draw.io or Excalidraw tab. Players see a video of the tab, not the images themselves, and often several images are needed at once.
- **Dice.** Rolls happen in Discord, a separate app players must keep open. The GM also needs **hidden rolls** that players do not see.
- **Music.** Music comes from YouTube and reaches players through a second VDO.Ninja link that shares the YouTube tab. Players cannot see what is playing; the GM wants to show the current song.
- **Voice.** The GM would like to change their voice for NPCs.

## 3. Principles

1. **VDO.Ninja is the base.** Calls, video, audio and the room stay in VDO.Ninja. The web tool embeds it and adds to it; it does not replace it. Existing VDO.Ninja URL options keep working.
2. **No server.** Static files only. State travels between browsers over the VDO.Ninja data channel.
3. **Reuse before building, but only when it simplifies.** Don't reinvent the wheel: use an existing project when it is (a) good and mature, (b) fully open, so the GM can fork and tweak it if really needed (an OSI licence such as MIT or Apache, no licence keys, watermarks or closed parts), and (c) a true fit that makes this project *simpler*. If adopting it adds more glue, configuration or moving parts than it saves, write the small thing instead. Excalidraw for the board passes this test; tldraw fails (b) (§7.1). *Stated by the GM on 2026-12-13; applies to every choice of library or tool.* One accepted exception: Obsidian itself is closed source; the GM keeps using it as the notes editor and would accept it as a host application (§5.3). Anything built into this project must still be open.
4. **Simplicity over power.** Same preference as the launcher (launcher PRD §17.1): fewer moving parts, even if a manual step remains.
5. **GM-only stays GM-only.** Director links, room passwords and hidden rolls never reach a player's page.
6. **Each player keeps a fixed personal link.** As today; the link now points to the player page.
7. **Nothing is lost.** Today's tab sharing remains available as a fallback for anything the board cannot do.

Goals stated by the GM on 2026-12-13:

8. **Rich for the GM, light for players.** The GM side carries the features (board, art, hidden rolls, music, voice, notes). Players get a simple page with small extras such as dice.
9. **As few moving parts as possible.** Count every app, plugin, server, window and manual step the GM must start or keep alive. Prefer the option with fewer of them, even at some cost in features.
10. **Smooth experience.** No per-session setup prompts once configured; a reload or late join restores the current state; switching what players see is one action.
11. **Multi-monitor GM UI.** The GM side can be split across several windows on several screens (for example board on one screen, dice, music and notes on another), and the layout is remembered between sessions.
12. **Extendable without touching the core** (*soft goal, tentative: "if it fits"*). New capabilities are added as modules; the core does not change. Same idea as the launcher's components (launcher PRD §17.5). See §5.5.

## 4. Users and scenarios

**GM.** Opens the GM console before the session, controls what players see, rolls dice openly or in secret, runs music.

**Players.** Open their personal link, see and hear everyone as today, see the board, roll dice, see what music is playing. They do not edit the board.

**OBS.** Records a dedicated view of the same session (§7.8).

Core scenarios:

- **A. Show art.** The GM drops three images on a board tab and arranges them; every player sees exactly that arrangement, sharp, within a second.
- **B. Explain with a sketch.** The GM draws a quick map with a brush on a tab; players watch it appear.
- **C. Prepare tabs.** The GM has tabs prepared per scene ("Tavern", "Map", "Suspects") and switches between them during the game.
- **D. Roll in the open.** A player rolls 2d6+1; everyone sees the result in the log.
- **E. Roll in secret.** The GM rolls a hidden check. Players see nothing, or only that the GM rolled. The GM may reveal the result later.
- **F. Roll to the GM.** A player rolls something only the GM should see.
- **G. Music.** The GM starts a YouTube track; players hear it and see "Now playing: <title>".

## 5. Architecture — Decided at the level of shape

| Part | What it is |
|---|---|
| Hosting | Static site. Any static host or a local file server. **Open:** where (§12). |
| GM console | A page that embeds the VDO.Ninja room as the GM (director or guest), holds the board editor, dice and music controls. |
| Player page | A page that embeds the VDO.Ninja room as that player and shows the board (view-only), the dice log and the music banner. |
| Recording view | A page for an OBS browser source: video grid, current board and music banner, no controls. |
| Transport | VDO.Ninja peer-to-peer data channel, through the IFRAME API (`sendData`) or the VDO.Ninja SDK. Messages go to everyone or to one peer. |
| Configuration | Room and personal links are given to each page the same way they are given to VDO.Ninja today: in the link. They are never stored in the repository. **Proposed:** the player page takes the player's existing VDO.Ninja parameters and passes them through unchanged. |

VDO.Ninja capabilities this relies on (from its documentation, **to verify** in practice):

- Embedding a room in an iframe and controlling it through the IFRAME API — <https://docs.vdo.ninja/guides/iframe-api-documentation>
- Sending arbitrary data to all peers or one peer — <https://docs.vdo.ninja/guides/iframe-api-documentation/generic-p2p-data-transmission-guide>
- The SDK, which can also publish a media stream built by the page — <https://sdk.vdo.ninja/>
- Tab audio sharing and music-quality audio options, as used today — <https://docs.vdo.ninja/advanced-settings/screen-share-parameters>

All messages are namespaced (for example under a `ttrpg` key) so they do not collide with VDO.Ninja's own traffic.

### 5.1 Shape of the GM side — **Lead option chosen; details open**

The player page is a static web page in every option below: players never need Obsidian or an install. The options differ only in where the GM works.

**Lead (GM's preference, 2026-12-13): the GM's own app that shows the Obsidian notes** (option 1 below, §5.2). Obsidian's window cannot be embedded in another app, so the app reads the vault's Markdown itself and renders it; Obsidian stays the editor.

| Option | What it is | Status |
|---|---|---|
| **1. Own GM app** | One app with board, dice, music, voice and a notes panel, split across windows as the GM likes. Notes are read from the vault and rendered with wikilinks, images and search, with an "open in Obsidian" (`obsidian://`) button for editing. | **Lead.** §5.2 |
| **2. Own app beside Obsidian** | The same app without a notes panel; Obsidian open next to it. | Stepping stone: the notes panel can come after the other features. |
| **3. Inside Obsidian** | Obsidian is the console, extended by a bridge plugin. | Alternative. §5.3 |
| **4. Desktop wrapper** | Option 1 wrapped as a native app. | Only if the browser falls short; see §5.2 on Tauri. |

### 5.2 Lead: the GM's own app

**Where it runs. Proposed: an installed Chromium web app** (Chromium's "Install app", which gives it its own windows with no browser tabs or address bar). Reasons:

- Chromium has the best WebRTC, which VDO.Ninja needs.
- An installed app keeps folder access between sessions: once the GM picks the vault folder, Chromium's File System Access API remembers it with no prompt each time (Chrome 122 and later; <https://developer.chrome.com/blog/persistent-permissions-for-the-file-system-access-api>).
- No install step beyond Chromium, which is already used. Still a static site, no server (principle 2).

**Desktop wrappers.** Tauri uses WebKitGTK on Linux, where WebRTC is off by default and needs a custom build (**to verify**, as of 2026; <https://github.com/tauri-apps/tauri/discussions/8426>), so VDO.Ninja inside a Tauri app is a real risk. If a wrapper is ever needed, Electron (bundles Chromium, MIT) avoids that, at the cost of size. Neither is planned.

**Notes panel.**

- Reads the vault folder (read-only). Builds an index of note names so `[[wikilinks]]` resolve the way Obsidian resolves them (by note name, anywhere in the vault).
- Renders Obsidian-flavoured Markdown: wikilinks, embedded images (`![[image.png]]`), embedded notes, callouts, tables, frontmatter hidden or shown as properties.
- Search across notes in the browser.
- "Open in Obsidian" button per note (`obsidian://open?vault=…&file=…`).
- A note's image can be sent to the board or stage in one action (scenario A).
- Read-only by design: Obsidian stays the only editor, so there is no risk of two programs writing the same files.

**Renderer. Proposed, under principle 3:**

| Piece | Choice | Why |
|---|---|---|
| Markdown core | [unified / remark](https://github.com/remarkjs/remark) with remark-gfm and rehype (MIT) | Mature, widely used, plugin-based; Obsidian syntax is added as plugins rather than a fork. |
| Obsidian syntax | One of [remark-obsidian-md](https://www.pkgstats.com/pkg:remark-obsidian-md) (wikilinks, embeds, callouts, highlights) or [remark-obsidian](https://awesome.ecosyste.ms/projects/github.com%2Fheavycircle%2Fremark-obsidian) (callouts, links, embeds), plus [remark-obsidian-callout](https://www.github.com/escwxyz/remark-obsidian-callout) if callouts need more | Small packages, single maintainers: **to verify** licence, maintenance and output on the GM's real notes before choosing. If none fits, a small own plugin for wikilinks and embeds (link resolution against the vault index is the app's job anyway). |
| Search | [MiniSearch](https://github.com/lucaong/minisearch) (MIT) | Small, in-browser full-text search; no server. |

Rejected: full Obsidian publishing tools such as Quartz (a whole static-site generator; too much for a panel) and Obsidian itself (cannot be embedded).

**Multiple windows.** Own work in this option (§5.4): one hub window holds the VDO.Ninja connection, panel windows talk to it through `BroadcastChannel`, and Chromium's Window Management API places them on screens and restores the layout.

### 5.3 Alternative: inside Obsidian

Was the leading candidate until the GM chose their own app (2026-12-13). Kept as the fallback if the own app proves too much work. Items marked **to verify** are from documentation or forum reports, not tried.

**What is reused.** The GM vault (`remote_notes/`) already holds the campaign notes and art. It does not have the Excalidraw or dice plugins installed yet.

| Need | How it would work | Notes |
|---|---|---|
| Board | The [Obsidian Excalidraw plugin](https://github.com/zsviczian/obsidian-excalidraw-plugin) (MIT). Each prepared board is an Excalidraw file in the campaign folder; **switching files is switching tabs**, so tabs come for free and live with the notes. | Since plugin version 2.25 a script or plugin can subscribe to scene changes in a view through ExcalidrawAutomate (**to verify**: exact API). The bridge forwards changed elements; the player page renders them with plain Excalidraw in view mode. Obsidian-only elements (embedded notes, links to vault files) would not render for players. |
| Images on the board | Images are vault files, so players' browsers cannot load them by link. The bridge must send image files over the data channel in chunks, once per session or on first use. | This moves "images over the data channel" (§7.1, later step) into the first board step. |
| Dice | An open dice plugin with an API for other plugins, for example [Dice+](https://community.obsidian.md/plugins/dice-plus) (MIT, emits an event per roll), or a few lines of own code. | **Hidden GM rolls are the natural default:** a roll in Obsidian stays local unless the GM sends it. The bridge offers "roll for everyone", "roll in secret" (optional notice) and "reveal". Players still roll on the player page; roll-to-GM results show in the bridge's log. |
| VDO.Ninja | The bridge joins the room as a **data-only peer** (VDO.Ninja `&dataonly`, **to verify** inside Obsidian). The GM's camera, microphone and screen sharing stay in Chromium as today. | Avoids media in Obsidian: forum reports say `getDisplayMedia` (screen sharing) fails inside Obsidian, and camera or microphone in embedded pages is unreliable. |
| Music | YouTube can play in an Obsidian pane, but its sound cannot be shared to VDO.Ninja from there. So either music stays in Chromium as today (now-playing then comes from a small Chromium page or a field the GM types), or Obsidian's sound is routed to VDO.Ninja through a PipeWire virtual device (launcher PRD §17.8, untested). | Weakest point of option 3. |
| Voice | A plugin runs with Node access, so the bridge can start EasyEffects and load presets directly (`easyeffects -l <preset>`, **to verify**). | Option A of §7.6 without a separate helper or localhost server. |
| Tab-share fallback | Stays in Chromium. | Unchanged. |

**Work.** The player page is the same as in the other options. The GM side is one TypeScript Obsidian plugin (the bridge) instead of a whole console, plus image transfer. Board editing, tabs, note-taking and dice UI come from Obsidian and its plugins.

**Risks.** Depends on two third-party plugins' APIs staying stable; Excalidraw element compatibility between the plugin's fork and the plain Excalidraw on the player page (**to verify**); music path.

**Suggested next step, not decided:** a spike in a test vault: the bridge joins the room data-only and sends one Excalidraw change and one dice roll to a bare player page.

### 5.4 Multiple windows and screens per option

Requirement: principle 11. Assessment as of 2026-12-13.

| Option | How the GM UI splits across windows | Effort and moving parts |
|---|---|---|
| **1. Own GM app (lead)** | Each panel can be opened as its own browser window. One window (the hub) holds the VDO.Ninja connection; the others talk to it through `BroadcastChannel`, which works between same-origin windows with no server. Chromium's Window Management API can place windows on chosen screens and restore the layout, after a one-time permission. | Own code for the hub, panel windows and layout memory. If the hub window is closed, the others lose the room until it is reopened. Few moving parts: one browser, one site. |
| **2. Own app beside Obsidian** | Obsidian on one screen, the app on another. Splitting the console further needs the same work as option 1. | Covers two screens for free; more needs option 1's work. |
| **3. Inside Obsidian** | Built in: any Obsidian tab can be popped out into its own window and placed on another screen, and the core Workspaces plugin saves and restores layouts. The bridge's own panels (dice log, now playing) are normal Obsidian views and pop out the same way, as long as the plugin is written for pop-out windows. | Multi-window costs almost nothing. Moving parts: Obsidian, the Excalidraw plugin, a dice plugin or own dice code, the bridge, and Chromium for camera, microphone, music and screen sharing. |
| **4. Desktop app (Tauri)** | Native multi-window with full control of placement. | Most work. |

**Effect on the comparison.** Multi-window support is free in option 3 and is real work in option 1. Option 1 has fewer moving parts (one browser and one site); option 3 adds Obsidian plugins but no servers. The GM chose option 1 (2026-12-13) and accepts building the multi-window part.

### 5.5 Features as modules — **Tentative**

A sketch, added 2026-12-13 for principle 12. Kept only if it stays this small.

**Core.** The core does three things and nothing else: holds the VDO.Ninja connection (on the GM side the bridge, on the player side the player page), routes messages, and gives late joiners the current state. It knows no feature by name.

**Module.** Each feature (board, dice, now playing, stage, later voice or a soundboard) is one plain JavaScript module that registers:

- its **message types**, namespaced (`dice.roll`, `dice.reveal`, `board.update`, `music.nowPlaying`), with a handler for each;
- its **UI**: a panel for the GM side and, if players need one, a panel for the player page;
- optionally a **snapshot** function, so the core can hand its current state to a late joiner.

Sketch of the whole interface:

```js
export default {
  id: "dice",
  messages: {
    "dice.roll":   (msg, ctx) => { /* add to the log */ },
    "dice.reveal": (msg, ctx) => { /* show a hidden roll */ },
  },
  gmPanel(el, ctx) { /* build the GM controls */ },
  playerPanel(el, ctx) { /* build the player view */ },
  snapshot(ctx) { return { recentRolls: [] }; },
};
// ctx.send(type, payload, {to}) sends to everyone or one peer;
// ctx.isGM says which side the module runs on.
```

The core loads a fixed list of modules (one line per module), like the launcher's `components/__init__.py`. No framework, no dynamic loading from outside the repository, no versioning scheme until a second author needs one.

**If the GM side moves into Obsidian (§5.3).** Obsidian is already a plugin system, so the GM-side split can be either:

- one bridge plugin that contains the modules above (simplest; one thing to install), or
- the bridge as the core plugin, exposing `register(module)` to other small Obsidian plugins (more moving parts; only worth it if modules are shared or installed separately).

The first is the default. The player page uses the same modules in either case, so a feature is written once for both sides.

**Example of a module, not part of the system: chat with GM notes.** To show that a whole new capability fits without touching the core, a module could let the GM ask questions about their notes ("what does the Samosbor elder know about the cellar?"). It would use the notes panel's index to find relevant notes and send them with the question to an LLM (a cloud API with the GM's own key, or a local model), showing the answer with links to the notes used. It is GM-only and sends nothing to players. Sending notes to a cloud LLM means they leave the machine. **This is only an illustration of the module system: it is not a goal, not in the MVP, and the core does not depend on it.**

**Open:** whether this is worth having in the MVP, or added once there are three or more features.

## 6. Scope

### 6.1 MVP

1. Player page and GM console embedding the room; board with tabs, images and brush, view-only for players.
2. Dice with shared log, hidden GM rolls, reveal, roll-to-GM.
3. Stage layouts for several images (§7.2).
4. YouTube music on the GM console with a "now playing" banner.
5. Recording view for OBS.

The order is the build order (§11).

### 6.2 Later

- Local music files published through the SDK as a clean audio stream (no tab sharing).
- Voice effects controlled from the console (§7.6, open).
- Session log export (rolls, tracks played, board snapshots) for the recording.
- Player-side board pointers or annotations.

### 6.3 Out of scope

- A full virtual tabletop (tokens, fog of war, character sheets, rules automation).
- Running a server or accounts.
- Replacing VDO.Ninja, OBS or EasyEffects.

## 7. Functional requirements

### 7.1 Board — Decided: embedded Excalidraw

The GM draws on an embedded [Excalidraw](https://github.com/excalidraw/excalidraw) (MIT licence, published as a React component).

- **Tools:** images, freehand brush, eraser, select/move/resize, pan and zoom, undo. Other tools hidden by default to keep it simple. **Proposed:** allow text and arrows as an option.
- **Tabs:** several boards per session. Excalidraw has no pages of its own, so the console adds a tab bar; each tab is its own scene. The GM switches tabs; players follow the GM's current tab.
- **Players:** see the same board in Excalidraw's view mode, updated live. They can pan and zoom locally but cannot edit. **Proposed:** a "follow GM view" toggle that keeps their viewport on what the GM sees.
- **Sync:** Excalidraw reports changes and accepts changes from outside; the console sends changed elements over the data channel and the player page applies them. Updates are throttled while drawing. A late joiner receives the full current tab on connect.
- **Images:** large for the data channel. **Proposed first step:** images are referenced by link (a folder of game art the players' browsers can load). **Later:** send image files in chunks once per session. **Open:** where the art lives (§12).
- **Preparation:** tabs can be prepared before the session and saved to a file (Excalidraw's own format), then loaded on the console.

Rejected:

- **tldraw.** Has pages built in, but since SDK 4.0 production use needs a licence key; the free hobby key is granted case by case and keeps a "made with tldraw" watermark (<https://tldraw.dev/sdk-features/license-key>).
- **Own editor.** Brush and images are quick, but pan, zoom, move, resize and undo are where the work is; Excalidraw already has them.

### 7.2 Stage — Proposed

A simpler mode for "show these images now": the GM picks several images and a layout (one large, side by side, grid, one large with small ones). Players see that arrangement full screen. Images can be swapped or hidden one by one.

**Open:** whether Stage is still needed once the board exists, or becomes a "layout" helper inside a board tab.

### 7.3 Tab-share fallback — Decided

The GM can still share any window or tab (Draw.io, a website, a PDF) through VDO.Ninja as today. The player page can show that shared video large, in place of the board. The GM switches between board, stage and shared tab from the console.

### 7.4 Dice — Decided

- **Notation:** standard dice notation (`2d6+1`, `d20`, `4dF`, keep/drop highest **Proposed**).
- **Shared log:** every open roll appears in everyone's log with who rolled, the expression, each die and the total.
- **GM roll (hidden):** stays on the GM console. By default players see "GM rolled in secret" without the result; the GM can turn that notice off. A **Reveal** button later publishes the result to everyone.
- **Roll to GM:** a player's roll sent only to the GM (peer-targeted message). The player sees their own result; the GM sees it in their log.
- **Trust:** rolls are made in each person's browser. Fine for a group of friends; not cheat-proof. **Decided** as acceptable.
- Discord stays available until the roller is trusted in real sessions.

### 7.5 Music and "now playing" — Decided

- The GM console embeds a YouTube player (YouTube is the primary music source, launcher PRD §17.1). Queue or playlist link, play, pause, next, volume.
- The current track title is sent to players and shown as a "now playing" banner. **To verify:** that the title is available reliably from the embedded player.
- **Audio path (MVP):** as today. The GM shares the console tab's audio through VDO.Ninja and mutes it locally. An embedded YouTube player cannot be captured directly into a stream by the page, so YouTube stays on tab sharing.
- **Later:** local files played through Web Audio and published as their own stream through the VDO.Ninja SDK, with the banner showing their titles. Would remove the share-tab step for local music.

### 7.6 Voice — **Open: nothing decided**

**Current default:** EasyEffects keeps handling voice effects outside the web tool, at system level. VDO.Ninja picks up the processed microphone with no changes. This stays the default until the GM chooses otherwise.

Options under consideration. None is chosen; they are not mutually exclusive.

| Option | What it is | For | Against |
|---|---|---|---|
| **A. Local helper** | The launcher gets a `serve` mode on localhost. The GM console calls it to start EasyEffects and switch presets (`easyeffects -l <preset>`, **to verify**). | Keeps EasyEffects quality; NPC presets switchable from the console. | A local process to run; the browser must be allowed to reach localhost; ties the web tool to the launcher. |
| **B. URL scheme handler** | A `ttrpg://` link registered on the desktop that only launches EasyEffects (or a preset). | Very small; no server. | One-way: no status back; each click may show a browser prompt; desktop-specific setup. |
| **C. In-browser voice panel** | Web Audio with [Tone.js](https://github.com/Tonejs/Tone.js) (MIT) on the GM console: presets such as pitch shift, distortion, radio, reverb, plus a soundboard; the processed microphone is sent into VDO.Ninja. | Nothing to install; works on any machine; soundboard in the same panel. | Pitch shifting sounds more robotic than EasyEffects; adds some latency; the processed stream must be published to VDO.Ninja (SDK or similar, **to verify**). |

Suggested approach, **not decided**: keep EasyEffects for now; after the MVP, try option C in a real session and compare it with EasyEffects before choosing.

### 7.7 GM console layout — Proposed

Board editor in the centre with its tab bar; on the side: what players currently see (board, stage or shared tab), dice roller and log, music controls, list of connected players. VDO.Ninja video tiles in a strip.

### 7.8 Recording view — Decided

A page for an OBS browser source showing the video grid with the current board or stage and the music banner, no controls. It replaces the plain VDO.Ninja scene link in the OBS scene. Sound handling stays as today (OBS takes audio from the browser source).

### 7.9 Privacy — Decided

- The player page receives only: board content, stage content, open dice results, "GM rolled in secret" notices, revealed results, now-playing titles.
- Hidden GM rolls are never sent. Roll-to-GM results go only to the GM.
- Director links and room passwords exist only on the GM console and in the recording view, never in a player's link.

## 8. Non-functional requirements

- **Latency:** board and dice updates visible to players within about a second.
- **Browsers:** current Chromium and Firefox for players; Chromium for the GM.
- **No install for players:** a link is enough.
- **Resilience:** a player who reloads or joins late gets the current board, stage, music title and recent rolls.
- **Static:** works from any static host; no build step required to *use* it (a build step to *produce* it is fine).

## 9. Relationship to the launcher

- Same repository, separate folders: `launcher/` and `web/`.
- The launcher can treat the GM console as one of the pages a game opens, and its invitations can carry player-page links in place of plain VDO.Ninja links. No launcher changes are needed for that: links are used exactly as written.
- Game presets stay private and are not shared with the web tool's code.

## 10. Risks and things to verify first

| Item | Why it matters |
|---|---|
| Embedding the room with the current URL options | Camera, microphone and screen sharing inside an iframe need the right permissions; the player page depends on it. |
| Data-channel message size and rate | Board sync while drawing, and images if sent over the channel. |
| YouTube title from the embedded player | The "now playing" banner depends on it. |
| Excalidraw API for applying remote changes | The board sync depends on it; check the current package version's API. |
| Hosting and image links | Players' browsers must be able to load the art. |

## 11. Delivery order

1. **Spike:** player page and GM console embedding the room, one test message each way over the data channel.
2. **Board:** Excalidraw with tabs and a cut-down toolbar on the console; live view-only copy on the player page. Roughly 1–2 days of work.
3. **Images on the board:** by link, then reliably for late joiners. Roughly another day.
4. **Dice:** shared log, hidden GM rolls, reveal, roll-to-GM.
5. **Stage**, if still wanted after the board (§7.2).
6. **Music:** YouTube on the console, now-playing banner.
7. **Recording view** for OBS.

The first real session can use the tool after step 3, with tab sharing as the fallback.

## 12. Open questions

- Launcher, web tool, or both in the long run.
- GM side: own app is the lead (§5.1); open whether the notes panel comes in the MVP or after (option 2 first).
- Which Obsidian-syntax renderer plugin, after testing on the real notes (§5.2).
- Whether features are modules from the start (§5.5).
- Where the site is hosted (local, a static host, the GM's own domain).
- Where the art lives and how players' browsers reach it.
- Whether Stage stays a separate mode.
- Whether the GM joins as VDO.Ninja director inside the console or keeps the director page separate.
- Whether board tabs are prepared per game, per session, or both.
- Voice effects: EasyEffects only, a local helper, a URL scheme, an in-browser panel, or a mix (§7.6).
- Build tooling (plain ES modules with Excalidraw from a CDN, or a small bundler setup).
