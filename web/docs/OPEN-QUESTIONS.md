# Open questions — web tool

**Status:** collected 2026-12-16 from PRD.md, UI.md and the design sessions so the GM can go through them one by one. Each entry says what is open, where it comes from, and **Claude's recommendation** (not a decision). When one is answered, record the decision and the **reason** in PRD.md or UI.md, and delete it here.

## A. From today's UI work (most recent first)

1. **Game files used in a session: link or copy?** (PRD §5.10) A board or note taken from the game's files into a session: a *link* (edit once, every session sees it) or a *copy* (the session keeps its own version). *Recommendation:* link by default, with "Make a session copy" for the exceptions (for example the map after the building burned).
2. **Logging on by default?** (PRD §5.10, §7.6a) The GM said everything should be logged for exact replay, then "if specified in settings… dunno". *Recommendation:* on by default in game settings, with a per-session switch (session zero, a test call). A log only helps if it was running before anyone thought to turn it on.
3. **Board and screen side by side: keep or drop?** (PRD §7.13a, UI.md §3b item 1) Decided on 2026-12-15, but the new single "Players see" drop-down shows one thing at a time. *Recommendation:* drop it for the first version; add "Board + Screen" to the drop-down later if it is missed.
4. **Music the app plays itself.** (PRD §7.8, UI.md §3b item 13) Proposed: a "Game music" source with a playlist per session and "When it ends: Loop / Stop / Next" per track, next to the existing browser-tab capture. Is this what the GM meant? Crossfade between tracks?
5. **Preparing a board privately during play.** (UI.md §3b item 1) With one drop-down and no tab bar, the stage always shows what players see. Is preparing on the cockpit screen (3c) enough, or is a "preview" needed on the table screen?
6. **GM table screen: 3b, 3d or 3e?** The GM chose 3e (drop-down on the stage, music in the top bar, same rail as players). Confirm, so 3b and 3d can be marked superseded.
7. **Split panel and pop-out windows for players** (UI.md §2e, board 2e): accept as drawn (split in two, pop out to a window, no free docking)?
8. **Note kinds.** (PRD §5.10) GM note, player note, handout… "or something". What is the full list?
9. **Logging private player-to-player messages.** (PRD §7.6a) They travel directly between players; logging them means the sender's page also sends a copy to the GM page, so their privacy is a promise of the UI, not encryption. Acceptable? Should players be told that everything is logged? *Recommendation:* yes, show a small "This session is logged" note when joining.
10. **What "replay" means.** (PRD §7.6a) Reading the log, or a player that plays the session back in time (board, chat, music)?
11. **Returning player skips the join screen?** (UI.md §1) A single "Join" banner over the table instead of the full form.
12. **Player-page v2 as a whole** (UI.md §2c, boards 2b–2d): accept as the new player page, replacing board 2?

## B. Older open questions (PRD §12)

13. Launcher, web tool, or both in the long run.
14. **Build stack:** plain ES modules or a small bundler (Vite). Excalidraw brings React either way. *Leaning:* plain modules first.
15. Where the site is hosted (local, GitHub Pages, own domain).
16. Where the art lives and how players' browsers reach it (images now also live in game files, §5.10).
17. ~~Whether players may draw on the board~~ — **probably answered** 2026-12-16: a "✎ players" checkbox per board (UI.md §3b item 11). Confirm and close.
18. Whether notes can be edited in the app (§7.11); the player-notes model in UI.md §2c already assumes players edit their own notes.
19. Whether the GM's Obsidian notes panel is in the first version (§5.5).
20. Which Obsidian-syntax renderer, after testing on the real notes (§5.6).
21. Whether Stage stays a separate mode (§7.4); the "Players see" drop-down may replace it.
22. Voice effects: EasyEffects, a local helper, a URL scheme, an in-browser panel, or a mix (§7.9).
23. Which LLM and transcription setup, if any (§7.12).
24. ~~What a session is~~ — **partly answered** 2026-12-16: games have settings, files and sessions; sessions have a title, boards, notes, a playlist and a log (§5.10). Still open: items 1, 2 and 8 above.
25. Where games, sessions and settings are stored: browser, a folder on disk, or the vault (§5.10). *Leaning:* a folder on disk.
26. Best way to get separate per-person recordings in OBS (§7.10).
27. Whether plugins exist from the first slice (§5.9). *Leaning:* yes.
28. Players' own volume levels: browser only, or also saved in the game per player (§5.10)?
29. Simultaneous edits of one sheet: last save wins with a notice? (§7.11a)
30. Handouts to one player (§7.16): now covered by "notes from the GM" (UI.md §2c); confirm and close.

## C. Gaps found in review (PRD §12), not yet designed

31. Revoking one player's link without changing the room for everyone.
32. Reconnect and error experience (GM drops, weak links, blocked camera or mic).
33. Version mismatch between pages during a session (protocol version, warn or reload).
34. Testing plan for six people plus OBS without six people.
35. Backups of the game folder without leaking passwords.
36. Phones and tablets: can players join, and what the page looks like.
37. Acceptance criteria for the first slice.
