# TTRPG Web Table · GM and Codex design notes

**[Second review at 0aabb43](review-0aabb43.md)** · Reproduced board data loss, OBS audio routing, direct messages, long sessions and a delivery order for the revised design.

19 December 2026 · Working guide for the GM, Claude and Codex

## Current handoff

The GM wants implementation and technical verification first. The GM will play afterwards using the [Russian checklist](playtest.ru.md). The earlier proposal to play a real game before continuing development is superseded. No game is required to proceed. Preserve the existing board concept.

| Question | Read first |
| --- | --- |
| What does a term mean, who owns it and how long does it live? | [Glossary, categories and access matrix](glossary.md) |
| What did the GM want and why did it change? | [Wish register including Q01–Q78](wishes.md) and [decision details](decisions.md) |
| What should guide a new choice? | [First principles](principles.md) |
| Which tools and technical choices are in use? | [Technical decisions and frameworks](technology.md) and [running the app](../app/README.md) |
| What should be tested? | [GM checklist](playtest.ru.md) and [developer scenarios](rehearsal.md) |

## Working across agents

1. Read the latest explicit GM instructions, then look up the relevant wish IDs and decisions. Check current code and tests for actual behavior. A mockup, a historical milestone, a proposal or a passing test by itself cannot establish current intent.
2. Keep the two histories separate. Follow links into [Claude’s PRD](../docs/PRD.md), [question log](../docs/OPEN-QUESTIONS.md) and [development diary](../docs/DEV-PLAN.md) for original wording. Use the most recent explicit GM decision for that subject. If the evidence is ambiguous, mark the issue Open and keep unaffected work moving.
3. When a decision changes, retain the old wish ID, mark its replacement, link the dated rationale and update affected tests. Add an ID for new wishes. Record whose proposal it is. Avoid treating an agent recommendation as GM approval.
4. For a build handoff, record the revision, affected IDs, changed behavior, checks actually run, remaining risks and next step. Keep product status separate from implementation evidence. Do not copy real credentials, session logs or private presets into these notes.

**Example.** Q77 allowed the GM to read player files. F04 supersedes that permission. The old file picker still exists at the reviewed revision. A future implementation should follow F04 and include migration checks for existing data.

**What has to work for a real game?** [The GM’s minimum](decisions.md#minimum-for-the-gms-games) includes conversation, chat, dice, music, showing visuals and recording the game through OBS. The goal is to make these work together with minimal intervention during play.

**Future recording idea.** [Record on each participant’s device](decisions.md#future-idea-for-distributed-recording-and-automatic-editing), collect the original tracks over P2P and use the session log to automate a first edit.

**How much of the evening can continue if the GM’s computer disappears?** Our working direction is for players to keep their own work, communicate with connected peers and recover the same table when the GM returns. The GM still controls the campaign.

**Latest decisions.** Players can [gather at the table](decentralization.md#session-lifecycle) without the GM, even between games. Only an explicit GM action starts a session. Files work locally by default. Peer replication is optional. Nobody, including the GM, must host other people’s files. See [the decision record](decisions.md) for accepted choices and [the design](decentralization.md) for examples and remaining proposals.

| Start here | What it answers |
| --- | --- |
| [The GM’s goals and first principles](principles.md) | What experience are we trying to preserve? Which wishes pull in different directions? |
| [Decisions and open questions](decisions.md) | What did the GM already choose? What did Codex recommend? What still needs discussion? |
| [Decentralization proposal](decentralization.md) | Who owns each resource, who keeps a copy, and what works during a disconnect? |
| [Recovery scenarios](rehearsal.md) | How would we know the design works in a game? |
| [Original review at 98c8f9c](archive/2026-12-19-review.md) | Product critique, seven findings, UI, launcher, tests and documentation. Historical snapshot. |

## How to read these notes

This directory records the GM’s conversations with Codex independently of [Claude’s documents](../docs/). It does not replace the project specification. The canvases record alternatives explored over time. Use the running application and the relevant revision for questions about what exists.

The original review suggested pausing chat and dice during a GM outage. Further discussion separated public actions from GM-only actions. The [later proposal](decentralization.md) favors direct chat and locally rolled public dice. Neither recommendation was a GM decision.

## What changed after the review

The review describes `98c8f9c`. When these notes were saved, the local branch was at `96e8524` with additional work in progress. These are updates from committed history, not a second test run.

- `a13ad99` records tests on `3f8a049` with two players remaining. Audio and video continued after the GM closed the tab. Chat, rolls and opening files depended on the GM. Browser offline emulation left peer connections alive, so a real network interruption remains a separate test.
- `1897281` added a persistent GM session record, a browser lock with takeover and a six-hour freshness limit. Fresh records can resume in the same browser after closing the tab. The proposal to ask before resuming in a fresh tab is a UX alternative.
- `96e8524` added retry after a failed dice library load. That is distinct from deciding who rolls public dice.

For future entries, record the date, speaker, choice, reason, tradeoff and any decision it replaces. Separately record the commit where behavior changed and what was verified. Keep dated reviews intact.

## Implementation checkpoint

19 December 2026 · first implementation pass after `cd64150`. The two reviews describe the earlier code. The GM asked to prioritize dependency hygiene, weak networks, readability and ease of use. Keep the existing UI concept and use separate tests for each change.

- Board imports are consumed once. Read errors block overwrites and failed saves can be retried while the board is open.
- T10–T12. Direct drafts stay addressed, new games enable live GM visibility, and history preserves revealed rolls. Full available history is sent in paced batches while the initial view renders 300 items. The GM sees sustained delays. Transport acceptance still does not guarantee receipt.
- Q65. The new Music only link isolates music. Separate visual presets default to silent. Existing links retain their settings.
- Q69. Failed log lines stay in the tab for retry. Closing a tab can still lose pending events. The GM is still the only archive writer.
- E03–E05. [Project installation defaults](../app/DEPENDENCIES.md) and [repeatable browser checks](../app/test/isolated.mjs). Linux checks included 328 Vitest tests, a production build and isolated Chromium scenarios with simulated media and storage failures. No live OBS recording, field network test or mobile verification yet.
- Next architectural work remains F01–F05 and T05–T09. Preserve access to existing GM-hosted files throughout migration. Do not equate transport retries with independent operation without the GM.
