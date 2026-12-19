# What would convince us?

[Contents](README.md) · Proposed rehearsal, 19 December 2026

These are scenarios for evaluating the [design](decentralization.md), not claims about passing tests. Use a disposable campaign with a GM, two named players on separate devices and an OBS output. Keep the existing setup available as a fallback.

## One minute without the GM

| Time | Action | What to observe |
| --- | --- | --- |
| 20:00 | Start the session. Show a map and play music under speech. Alice opens a sheet. | Can Bob read a map label with chat open? Can he adjust his music without affecting Alice? |
| 20:30 | Interrupt the GM’s actual network connection for a minute. | Can Alice and Bob hear each other repeat a phrase? Does the board show its last received state? Are unavailable functions clear? |
| 20:30:10 | Alice edits her sheet and switches to chat. | Is the edit saved on this device? Does returning to Files restore the document and cursor? |
| 20:30:20 | Alice sends a public message. Bob rolls publicly. | Did both see one copy and the same result? Does a blind roll explain why it needs the GM? |
| 20:31 | Restore the GM connection. | Does the timer continue? Does Alice’s sheet synchronize? With logging enabled, are the missing public events archived exactly once or visibly marked missing? |
| After play | End deliberately. Reopen the game folder, log and recording. | Check actual file contents, speech and music balance, missing or duplicate events, and the audience of private material. |

Repeat with a GM reload and a closed tab. Those are different failures. The earlier browser offline simulation left peer connections running and did not establish the behavior of a real network outage.

## Cases that distinguish the design choices

- **Recipient leaves.** Draft a secret to Bob, disconnect Bob and press Enter. Repeat with an attachment. Nobody else should receive it.
- **Two devices.** Alice edits offline while the GM changes her Markdown file externally. Reconnect. Can both copies be recovered? What does a second laptop show before synchronization?
- **Storage trouble.** Fail a local save, a GM write and a board read separately. Can the user tell them apart, export unsaved work and avoid overwriting the original?
- **Lost acknowledgement.** Interrupt delivery after the GM calculates a blind roll. Recover the result without rolling again. Deliberately roll again and verify it is a separate event.
- **Removal and return.** Remove a named player and resume the same session with logging off. Verify the removal survives. Separately test a fresh session and a replaced invitation.
- **Missed End.** Disconnect a player before End and bring them back during a new evening. Check for old chat, pending sends, stale attachment previews and lost personal notes.
- **Before and after play.** Ask whether players would actually use a gathering space without the GM. Decide what admission, recording and history would mean there before building it.

## Record what happened

For each run, note the build, devices, browser versions, participant count, logging policy, failure introduced, interruption duration, what people thought was saved or visible, and what the files and recording actually contained.

Run the same short scene with the GM’s old setup. Compare time to first conversation, GM interventions, lost work and moments when someone stopped roleplaying to operate the software. Use the results to decide which change is worth making next.
