# TTRPG web table: the app

What it should do and why: `../docs/PRD.md`, `../docs/V1-SCOPE.md`. Build order:
`../docs/DEV-PLAN.md`. This folder currently holds milestones **M1: join and call**, **M2: games, links,
storage folder, GM controls** and **M3: chat, dice and the session log**.

## Run it

    npm install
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
- "To" sends a message or a roll to one person. The GM is not shown private messages
  between players, but they are in the log.
- Spectators read the chat and cannot write.

The log is JSON Lines, one object per line with `at` and `type`: `start`, `resume`, `end`,
`join`, `leave`, `remove`, `chat` (the whole message, hidden results included) and
`reveal`. The folder therefore holds private messages: one more reason to keep it private.

## Checks

    npm test                               # unit tests (links, messages, admission rules, chat, dice)
    npm run build && npm run preview &     # serve the built site on :5173
    node test/call.mjs                     # M1: 3 fake-camera pages: join, mute, leave, reload
    node test/gm.mjs                       # M2: game, links, refusals, remove, end session
    node test/chat.mjs                     # M3: chat, private messages, rolls, history, log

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
