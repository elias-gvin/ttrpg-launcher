# TTRPG web table: the app

What it should do and why: `../docs/PRD.md`, `../docs/V1-SCOPE.md`. Build order:
`../docs/DEV-PLAN.md`. This folder currently holds milestones **M1: join and call** and **M2: games, links,
storage folder, GM controls**.

## Run it

    npm install
    npm run dev            # http://127.0.0.1:5173

The page without a link is the **GM's side**. It asks for a storage folder once, then
shows Game settings: create a game, add players, copy each player's link, and press
"Table" to open the table. Players open their link in any modern browser.

The GM's side needs Chromium, Chrome or Edge (it saves files into a folder; Firefox and
Safari cannot). Camera and microphone work only on `localhost`/`127.0.0.1` or over HTTPS.

## What is stored where

The storage folder (chosen by the GM, changeable in Game settings):

    table.json                  format version, app version, GM name
    games/<game-id>/game.json   name, room, password, players with link keys, guest links
    removed/<game-id>-<time>/   games removed with "Remove game" (moved, not erased)

The folder holds room passwords and link keys: keep it private. A folder written by a
newer version of the app opens read-only. The browser tells a page only the folder's
name, not its full path, so that is all Game settings can show.

In the browser (per browser, not in the folder): which folder was chosen, device and
volume choices, and the name typed for each link.

## Who is let in

A player's link carries the player's ID and a key. The page shows it to the GM's page
only; the GM's page checks it against the game and sends everyone the list of who is in.
Pages show the GM and the people on that list, nobody else. "Make a new link" changes the
key, "Remove from session" blocks that ID until the table is opened again, "End session"
closes the table for everyone. Nobody new can be let in while the GM's page is away.

This keeps out people with an old or guessed link. It is not encryption against someone
who has the room password and writes their own client: changing the room password is the
hard stop. A removed guest can come back through the same guest link in a new tab, so
revoke the guest link too.

The name a player types on the join screen wins over the name the GM gave them, and is
saved back into the game.

## Checks

    npm test                               # unit tests (links, messages, admission rules)
    npm run build && npm run preview &     # serve the built site on :5173
    node test/call.mjs                     # M1: 3 fake-camera pages: join, mute, leave, reload
    node test/gm.mjs                       # M2: game, links, refusals, remove, end session

## Layout

- `src/rtc/`: the only code that touches the VDO.Ninja SDK (`room.ts`) and the
  camera/microphone handling (`media.ts`).
- `src/protocol/`: the join link and every message pages send each other, versioned.
- `src/state/`: games and the rules for letting people in (`game.ts`), the storage folder
  (`store.ts`), the running session (`session.ts`), this browser's choices (`prefs.ts`).
- `src/ui/`: the screens.
- `spike/`: the M0 test page. Throwaway; kept until M1 has been tried by hand.

## Link flags for testing

Any link plus `fake=1` (moving test picture and a quiet tone
instead of camera and microphone) and `auto=1` (skip the join screen).
On the GM's side, `#store=test` uses a private folder inside the browser instead of a
real one (for the automated check). A link with only `room` and `pass` is a free room
without a GM, which `test/call.mjs` uses.
