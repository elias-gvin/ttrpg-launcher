# UX mockups

Static UX sketches with fake content, made 2026-12-15 to see the layout before anything is built. **Not a working app.** The reasons behind each layout are in [../UI.md](../UI.md); the requirements are in [../PRD.md](../PRD.md).

- **View them:** open the design canvas in Claude (private to the GM): https://claude.ai/artifact/CoPahCnXBgPRuqiPKDNQz2
- **Quick look without Claude:** [screenshots/player-obs-layouts.png](screenshots/player-obs-layouts.png) (join screen, player page, OBS view, table layouts) and [screenshots/gm-and-games.png](screenshots/gm-and-games.png) (GM command center, games with player and guest links) and [screenshots/layouts-and-sheet.png](screenshots/layouts-and-sheet.png) (player page, table layouts, character sheets) and [screenshots/plugins-settings.png](screenshots/plugins-settings.png) (GM settings: plugins). No screenshots yet for boards 2b–2e and 3b–3g: open the canvas.
- **Source:** the `.dc.html` files and `canvas.json` are the canvas's own files (Claude Design canvas format). They need the canvas runtime to render; they are kept here so the sketches are versioned with the docs.

| File | Screen |
|---|---|
| **Player views** | |
| `Join.dc.html` | 1 · Join screen |
| `Main.dc.html` | 2 · Player page |
| `PlayerV2.dc.html` | 2b · Player page v2 (proposal, UI.md §2c) |
| `PlayerCollapsed.dc.html` | 2d · Player page v2, panel collapsed; the GM made the Map editable |
| `PlayerChat.dc.html` | 2c · Chat tab: who to send to, slash commands |
| `PlayerSplit.dc.html` | 2e · Split panel and pop-out window (proposal) |
| `PlayerSheet.dc.html` | 9 · My character sheet |
| **GM views** | |
| `GM.dc.html` | 3 · GM command center |
| `GMV2.dc.html` | 3b · GM command center v2 (proposal, UI.md §3b) |
| `GMSessions.dc.html` | 3c · GM cockpit: games, files and sessions |
| `GMV2Stage.dc.html` | 3d · Variant: "Players see" picker on the stage, music in the top bar |
| `GMV2Trim.dc.html` | 3e · Variant 3d with the same rail as players (Chat, Notes, Settings), current favourite |
| `GMSettings.dc.html` | 3f · Settings in one place: gear only in the rail, device ▾ on Mic and Camera (option, OPEN-QUESTIONS.md item 48) |
| `GMShare.dc.html` | 3g · Share mode button in the bottom bar (Board / Share screen / Nothing), board picker on the stage (option, OPEN-QUESTIONS.md item 49) |
| `Games.dc.html` | 4 · Games, player and guest links |
| `Sheet.dc.html` | 7 · Character sheets (GM view) |
| `Plugins.dc.html` | 8 · GM settings: plugins |
| **Common views** (both sides) | |
| `Layouts.dc.html` | 6 · Table layouts |
| `OBS.dc.html` | 5 · Watch-only page: OBS, spectators, the GM's player view |

Board numbers are kept as they were so that references in UI.md and PRD.md still match; the canvas groups them in three rows.
