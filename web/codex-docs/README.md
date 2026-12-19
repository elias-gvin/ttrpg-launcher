# TTRPG Web Table · GM and Codex design notes

19 December 2026 · Discussion and review · No implementation requested

**How much of the evening can continue if the GM’s computer disappears?** Our working direction is for players to keep their own work, communicate with connected peers and recover the same table when the GM returns. The GM still controls the campaign.

The GM liked the overall direction after reading most of the proposal. Individual choices below remain proposals unless the decision record says otherwise.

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
