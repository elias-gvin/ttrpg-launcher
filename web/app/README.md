# TTRPG web table: the app

What it should do and why: `../docs/PRD.md`, `../docs/V1-SCOPE.md`. Build order:
`../docs/DEV-PLAN.md`. This folder currently holds milestone **M1: join and call**.

## Run it

    npm install
    npm run dev            # http://127.0.0.1:5173

Open the page, press "Create a test room", join, then use "Copy invite link" at the top
right and open that link in a second tab or on another machine. (The test-room button
and the invite link are temporary; the GM's Game settings page replaces them in M2.)

Camera and microphone work only on `localhost`/`127.0.0.1` or over HTTPS.

## Checks

    npm test                               # unit tests (link and message formats)
    npm run build && npm run preview &     # serve the built site on :5173
    node test/call.mjs                     # 3 fake-camera pages: join, mute, leave, reload

## Layout

- `src/rtc/`: the only code that touches the VDO.Ninja SDK (`room.ts`) and the
  camera/microphone handling (`media.ts`).
- `src/protocol/`: the join link and every message pages send each other, versioned.
- `src/state/`: what is stored; for now only this browser's device and volume choices.
- `src/ui/`: the screens.
- `spike/`: the M0 test page. Throwaway; kept until M1 has been tried by hand.

## Link flags for testing

`#room=…&pass=…&game=…&name=…` plus `fake=1` (moving test picture and a quiet tone
instead of camera and microphone) and `auto=1` (skip the join screen).
