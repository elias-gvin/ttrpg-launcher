# TTRPG Web Table — UI sketches

**Status:** First sketches, 2026-12-15. Low-fidelity wireframes to agree on layout before anything is built. Nothing here is final; every screen lists **why** it is laid out this way and what is still **open**.  
**Requirements:** [PRD.md](PRD.md). Section numbers (§) refer to the PRD.

**Visual mockups** of the same screens (fake content, not a working app): [mockups/](mockups/README.md).

Conventions: `[Button]`, `( ) option`, `[x] checkbox`, `▸` collapsed, `▾` open, `⧉` pop out into its own window, `🔇` muted, `📷✕` camera off.

---

## 1. Join screen (player)

What a player sees after opening their personal link (§7.1, principle 14).

```
┌──────────────────────────────────────────────────────────────┐
│  SAMOSBOR 2 · join the table                                 │
│                                                              │
│   ┌──────────────────────┐   Name   [ Oksana            ]    │
│   │                      │                                   │
│   │    camera preview    │   Avatar [🖼 current]  [Change]   │
│   │    (or avatar if     │                                   │
│   │     camera is off)   │   Camera [ Built-in webcam   ▾]   │
│   │                      │   Mic    [ USB headset       ▾]   │
│   └──────────────────────┘   ▮▮▮▮▮▯▯▯ mic level              │
│    [📷 on]  [🎤 on]                                           │
│                              ▸ More: speakers, quality preset │
│                                                              │
│                       [   Join the table   ]                 │
└──────────────────────────────────────────────────────────────┘
```

- Name, avatar and preset come **pre-filled from the game** on the GM's side (§5.10); the player usually just clicks **Join**.
- **Confirmed by the GM (2026-12-15):** the join data is remembered between sessions, and whatever the player changes here replaces it. Where it is kept is "probably the GM side, as discussed" (name, avatar and preset in the game, §5.10); device choices stay in the player's browser because they only make sense on that machine.
- *Why a preview and a level meter:* "can they see and hear me?" is the most common start-of-session problem; checking it before joining saves the GM time.
- *Why devices are shown but quality is hidden under "More":* devices differ per machine and must be right; quality has a good default (principle 13).
- *Second visit:* if everything was fine last time, the screen still appears (browsers need a click before playing sound), but with one button and nothing to fill in.
- **Open:** whether a returning player can skip straight in with a single click on a "Join" banner over the table.

---

## 2. Player page

### 2a. Board on screen (the usual case)

```
┌──────────────────────────────────────────────────────────────────────────┐
│ SAMOSBOR 2            ♪ Now playing: Dark Ambient — Corridor   [🔊━━━○─] │
├──────────────────────────────────────────────────────────┬───────────────┤
│  [Tavern] [Map*] [Suspects]          follow GM view [x]  │  CHAT · DICE  │
│ ┌──────────────────────────────────────────────────────┐ │ GM: you hear  │
│ │                                                      │ │  a knock      │
│ │                                                      │ │ Oksana: 🎲    │
│ │              BOARD  (Excalidraw, view only           │ │  2d6+1 = 9    │
│ │              or scratch tab if allowed, §7.3)        │ │  (4, 4) +1    │
│ │                                                      │ │ GM rolled in  │
│ │                                                      │ │  secret 🎲    │
│ │                                                      │ │               │
│ └──────────────────────────────────────────────────────┘ │ [2d6+1 ][Roll]│
├──────────────────────────────────────────────────────────┤ ( ) to all    │
│ ┌──────┐ ┌──────┐ ┌──────┐ ┌──────┐ ┌──────┐ ┌───────┐   │ ( ) to GM     │
│ │  GM  │ │ Ivan │ │Oksana│ │ Petro│ │ 🖼   │ │ ♪ cover│  │ [message…   ] │
│ │      │ │      │ │ (me) │ │      │ │Maria │ │  tile  │  │               │
│ └──────┘ └──────┘ └──────┘ └──────┘ └📷✕───┘ └───────┘   │               │
│  ━━○━    ━━━○    🔇me      ━○━━      ━━━○                │               │
├──────────────────────────────────────────────────────────┴───────────────┤
│ [🎤] [📷] [Settings]                                            [Leave]  │
└──────────────────────────────────────────────────────────────────────────┘
```

- **Board large, people in a strip** (§7.1 grid). *Why:* when the GM shows art, the art is the point; faces stay visible but small.
- **Volume slider under each tile, music slider in the top bar** (§7.1, §7.8). *Why:* per-person and per-music volume are the GM's explicit wishes; one place for each.
- **Avatar in a tile** when the camera is off (Maria). **Music tile** shows the music tab's video when the GM turns it on (§7.8); a player can hide it.
- **Chat and dice in one column, one log** (§7.6). *Why:* rolls are part of the conversation; one log is easier to follow than two.
- Roll target "to all / to GM" next to the roll box (§7.7 roll to GM).
- The tab bar is read-only for players: it shows which tab the GM is on (`*`); "follow GM view" keeps their viewport in sync.

### 2b. Nothing on screen, or a shared screen

```
┌──────────────────────────────────────────────────────────┬───────────────┐
│ ┌────────────┐ ┌────────────┐ ┌────────────┐             │  CHAT · DICE  │
│ │     GM     │ │    Ivan    │ │   Oksana   │             │      …        │
│ └────────────┘ └────────────┘ └────────────┘             │               │
│ ┌────────────┐ ┌────────────┐ ┌────────────┐             │               │
│ │   Petro    │ │  🖼 Maria   │ │  ♪ cover   │             │               │
│ └────────────┘ └────────────┘ └────────────┘             │               │
└──────────────────────────────────────────────────────────┴───────────────┘
```

- With no board, people fill the space (a normal call). A **shared screen** (§7.5) takes the board's place in 2a.
- *Why the layout follows the GM:* players never have to arrange anything (principle 14); the GM switches what everyone sees in one action (principle 10).

**Open:** phone and tablet layout (§12 gaps): likely one column with tabs for Table / Chat / People.

---

## 3. GM command center (main window)

```
┌─────────────────────────────────────────────────────────────────────────────────┐
│ SAMOSBOR 2 · session 14   Share: [x] Board [ ] Screen  · nothing shared → Grid ▾│
│                                                   [Share screen] [Music source ▾] │
├──────────────────────────────────────────────────────────────────┬──────────────┤
│ [Tavern] [Map*] [Suspects] [+]   [scratch: players may draw ☐]  ⧉│ PEOPLE      ⧉│
│ ┌──────────────────────────────────────────────────────────────┐ │ ● Ivan   ▂▄▆ │
│ │ ✎ ▭ ◯ ↗ T 🖼 ⌫                                              │ │ ● Oksana ▂▄▆ │
│ │                                                              │ │ ● Petro  ▂▄_ │
│ │               BOARD EDITOR (Excalidraw, full tools)          │ │ ○ Maria  📷✕ │
│ │                                                              │ │ ◌ Taras  —   │
│ │                                                              │ │  [mute][kick]│
│ │                                                              │ ├──────────────┤
│ └──────────────────────────────────────────────────────────────┘ │ CHAT · DICE ⧉│
├──────────────────────────────────────────────────────────────────┤ log …        │
│ ┌────┐┌────┐┌────┐┌────┐┌────┐   (people strip, small)          ⧉│ [d20   ][Roll│
│ │ me ││Ivan││Oks.││Petr││🖼Ma│                                  │ (•) open     │
│ └────┘└────┘└────┘└────┘└────┘                                  │ ( ) secret   │
├──────────────────────────────────────────────────────────────────┤ [Reveal last]│
│ ♪ Corridor — Dark Ambient  [⏯ in tab]  vol ━━━○  [x] show name  ⧉│              │
│   [x] send tab video (cover)   source: YouTube Music tab          │ [message… ]  │
├──────────────────────────────────────────────────────────────────┴──────────────┤
│ [🎤][📷][Settings][Plugins ▾]                 ● live · 5 peers · OBS ● · ↑ 4.1 Mb/s │
└─────────────────────────────────────────────────────────────────────────────────┘
```

- **"Share" toggles at the top** (§7.5, §7.13a), revised 2026-12-15: Board and Screen can each be on, or both (side by side in the centre); when both are off the table switches to the fallback layout picked next to them (Grid or Spotlight). *Why:* deciding what players look at is the GM's most frequent action; it must be one click and always visible, and an empty board should never take the middle of the screen.
- **What the GM sees ≠ what players see**: the GM can prepare the next tab while players still look at the current one (`*` marks the live tab). *Why:* scenario C, prepared tabs; no awkward "watch me set this up".
- **Board editor in the centre** with full tools; players get view-only or the scratch tab (§7.3, open).
- **People panel** with connection quality bars and host controls (mute, kick) (§5.10 GM global settings, §7.13). `○` = camera off, `◌` = invited but not connected.
- **Dice: open or secret** right next to the roll box, plus **Reveal last** (§7.7).
- **Music strip** shows source, title, the "show name" and "send tab video" switches (§7.8). Play and pause happen in the music tab itself (source-agnostic), so the strip only reports.
- **Status bar**: live, peer count, OBS view connected, current upload. *Why:* the GM is the one who notices when "something is off"; upload is the first suspect in a full mesh (§5.2).
- **Every panel has ⧉** to pop it into its own window (§5.8).

---

## 4. GM on several monitors

Example layout for two screens. Each box is a separate window; the layout is remembered per game (§5.8, principle 11).

```
 Monitor 1 (main)                                  Monitor 2
┌──────────────────────────────────────────┐    ┌──────────────────────────┐
│ COMMAND CENTER                           │    │ NOTES (Obsidian vault) ⧉ │
│  players-see switch · board editor       │    │  [search…            ]   │
│  people strip                            │    │  # Elder of block 7      │
│                                          │    │  knows about the cellar… │
│                                          │    │  ![[elder.png]] [→board] │
│                                          │    │  [open in Obsidian]      │
│                                          │    ├──────────────────────────┤
│                                          │    │ CHAT · DICE ⧉            │
│                                          │    │  log … [d20][Roll]       │
└──────────────────────────────────────────┘    ├──────────────────────────┤
                                                │ MUSIC TAB (YouTube Music)│
                                                │ (an ordinary browser tab,│
                                                │  captured as music)      │
                                                └──────────────────────────┘
```

- *Why notes and dice on the second screen:* the main screen stays what the GM shows; reference material sits beside it, like a physical GM screen.
- The **music tab is an ordinary browser tab**, not part of the app (§7.8). It must be a different tab from the command center, so players' voices are never captured as music.
- **[→board]** sends a note's image to the current board tab in one click (§5.6).
- Closing the command center (the hub window) disconnects the session; the other windows show "reconnect" (§5.8).

---

## 5. Games and player links (GM)

```
┌────────────────────────────────────────────────────────────────────────┐
│ GAMES                                              [+ New game]        │
│  ▸ Frostpunk                                                           │
│  ▾ Samosbor 2                                       [Start session ▶]  │
│     Room: ●●●●●●●● (stored in the game folder)                         │
│     Plugins: [x] Dice [x] Chat [x] Board [x] Music [ ] Notes [ ] LLM   │
│     Defaults: players = Talk · GM = GM · music = Music                 │
│     Character sheet template: [Edit template]  (Markdown, per game)    │
│     Nothing shared → [Grid ▾]                                          │
│                                                                        │
│     PLAYERS                       link                                 │
│     Ivan     🖼  Talk             [Copy link] [New link]               │
│     Oksana   🖼  Talk             [Copy link] [New link]               │
│     Petro    🖼  Low bandwidth    [Copy link] [New link]               │
│     Maria    —   Audio only       [Copy link] [New link]               │
│     [+ Add player]                                                     │
│                                                                        │
│     Watch-only links:  [Copy OBS combined] [Copy per-person ▾]         │
│                        [Copy spectator link]                           │
│     ▸ Sessions (open question, §5.10)                                  │
└────────────────────────────────────────────────────────────────────────┘
```

- *Why "Copy link" per player:* each player keeps one link for the whole campaign (principle 6); the GM sends it once.
- **Guests** (added 2026-12-15): *Create guest link* with "joins as" (player or watch only) and "valid" (this session or until revoked); each guest link can be copied or revoked. Guests are approved by the GM at the door.
- **[New link]** replaces one player's link without changing anyone else's (§12 gap: revoking one link).
- Player records (name, avatar, preset) are **edited here or by the player**, and stored with the game (§5.10).
- **Character sheet template** per game (§7.11a): new sheets start from it. *Why:* each game tracks different things.
- **Plugins switched per game** (§5.9). *Why per game:* a campaign without LLM use never loads it.
- Watch-only links for OBS and spectators come from the same place (§7.10).

---

## 6. Watch-only views (OBS and spectators)

### 6a. Combined view (one OBS browser source, 1920×1080)

```
┌──────────────────────────────────────────────────────────────────┐
│ ♪ Corridor — Dark Ambient                                        │
│ ┌──────────────────────────────────────────────┐ ┌─────┐┌─────┐  │
│ │                                              │ │ GM  ││Ivan │  │
│ │          what players see right now          │ └─────┘└─────┘  │
│ │          (board / stage / shared screen)     │ ┌─────┐┌─────┐  │
│ │                                              │ │Oks. ││Petro│  │
│ │                                              │ └─────┘└─────┘  │
│ │                                              │ ┌─────┐         │
│ └──────────────────────────────────────────────┘ │🖼Mar│         │
│  🎲 Oksana 2d6+1 = 9                             └─────┘         │
└──────────────────────────────────────────────────────────────────┘
```

- No controls, no chat input; recent open rolls fade in at the bottom. Hidden rolls never appear (§7.14).
- *Why our own page and not a VDO.Ninja scene link:* only our page knows about the board, the banner and the rolls (§7.10).

### 6b. Single stream (one OBS source per person, for editing)

```
┌──────────────────────────┐
│                          │   just one person's video and audio,
│          Ivan            │   full frame, no overlays;
│                          │   or a plain VDO.Ninja view link (§7.10)
└──────────────────────────┘
```

- *Why no overlays:* these are raw material for editing later; overlays would get in the way.

---

## 6c. Table layouts (added 2026-12-15)

Four built-in layouts: **Board + strip** (default), **Spotlight**, **Grid**, **Side by side**. The GM picks one for the table (Layout menu next to "Players see"); each player can override it for themselves (Layout menu in their top bar, "Follow GM" by default); the GM can lock it for a scene. See mockup board 6. Why: different moments (art, monologue, table talk) and different screens need different layouts.

**Automatic (2026-12-15):** whatever the GM shares (board, screen or both) takes the centre; when nothing is shared the table moves to Grid or Spotlight, as set in the cockpit, and moves back when the GM shares again. Why: no empty board during talk, and nothing to switch by hand.

## 6d. Character sheets (added 2026-12-15)

A player presses **My character** in the footer and gets their own sheet: Markdown with tables, in Read, Split or Edit view. The GM gets the same screen with a list of all characters on the left and a **GM notes** box under each sheet that the player never receives. It can be popped out to another monitor. New sheets start from the game's template (set on the Games screen). See mockup board 7. **Player side (board 9):** the sheet opens as a "My character" tab in the right-hand panel beside "Chat · Dice" (new-message badge, small dice box kept), Read by default, so the board and faces stay visible. Why: the GM plays without a fixed game system, so the sheet is free-form text; tables cover stats and inventory; the list and hidden notes are what the GM needs during play.

## 6e. GM settings: plugins (added 2026-12-15)

A Plugins page in GM settings lists every plugin: an installed switch, name (built in or mine), runs on (table or GM only), what it does, on by default for new games, and a Settings link. The selected plugin's settings open below (for the LLM: model and API key). Tiers (decided 2026-12-15, PRD §5.11): call, screen share, chat and music are core and not listed; dice, board, sheets and notes are core plugins; LLM, voice effects and others are community plugins. See mockup board 8. Why: one place to see and manage plugins; the per-game switch stays on the Games screen and the live switch in the cockpit.

## 7. Open UI questions

- Visual style (dark theme by default? Game-specific accent colour?).
- Phone and tablet layout for players.
- What "reconnecting" and "GM is away" look like on the player page (§12 gaps).
- Where the stage mode (§7.4) fits in the "Players see" switch if it stays.
