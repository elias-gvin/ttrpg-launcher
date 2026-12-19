# Decisions and open questions

[Contents](README.md) · 19 December 2026

**Reading rule.** A past GM decision is a constraint to carry forward until the GM changes it. A design suggestion can be popular and still need a decision. A behavior observed in code tells us what happens today, not what the GM wants forever.

## Prior GM decisions carried into this discussion

| Choice | Reason and consequence |
| --- | --- |
| Keep games, personal invitation links and a versioned GM folder. | Different groups have different people and materials. A folder can move between machines. Changing a link should not require recreating the person. |
| A session has no separate settings or materials. | Avoid managing copies of campaign files. A technical session identifier can still distinguish two evenings. |
| Device, person in this game, game and workspace are separate scopes. | Microphone, theme preference and layout follow the device. Character identity follows the game. The GM workspace spans games. |
| The GM can enforce a game theme. | Atmosphere matters. Codex would preserve personal contrast and text size. This proposed exception needs discussion. |
| One central visual source, board or screen. | The GM already puts illustrations on a board. Sending a chat handout serves a separate purpose. |
| Prefer a routed music input with optional MPRIS metadata and a browser tab fallback. | Keep the external player the GM knows. Avoid building a full music player. Metadata and audio must refer to the same source. |
| In the app, people edit their own files. The GM can inspect player files and add material. | Make permissions clear. The GM’s ability to edit the folder externally introduces a conflict case. |
| Public and blind rolls have explicit audiences independent of the chat recipient. | A roll should have predictable visibility. The location where it is calculated is a separate choice. |
| Defer community plugins. Prefer internal modules and game-level switches. | Avoid installation, distribution and compatibility work until concrete use cases justify it. Codex would add switches selectively. |

Sources include [v1 choices](../docs/V1-SCOPE.md), [settings and themes](../docs/OPEN-QUESTIONS.md#L110), [visuals, music, sessions, files and modules](../docs/OPEN-QUESTIONS.md#L160) and [later file rules](../docs/DEV-PLAN.md#L832). These choices were recorded at different times. Their implementation status varies.

## What prompted this discussion

The GM saw a message that the call continued after the GM left, but the useful actions had stopped working. The GM suggested keeping player files exclusively local and having everyone write a log. The goal was to remove dependence on a single machine. See [the original question](../docs/DEV-PLAN.md#L1218).

**Discussion outcome.** The GM responded positively to a hybrid approach. No detailed decentralization policy or implementation was approved. The conversation remains at the design stage.

## Alternatives considered by Codex

| Approach | What it buys | What it costs | Recommendation |
| --- | --- | --- | --- |
| Route every shared action through the GM | Simple ordering and one archive | Ordinary actions stop during GM outages | Baseline for comparison |
| Local-only files and separate full logs | Strong independence for existing devices | New devices lack a source of truth. Full logs can expose private content and disagree. | Preserve local work and limit replicas to authorized content |
| Local files backed up by GM, with GM-mediated chat | Independent editing with less protocol change | Chat and public rolls still pause | Useful intermediate step |
| Direct interaction, local work and GM campaign authority | Reachable players keep playing through interruptions | Reconciliation, privacy and membership need explicit rules | Preferred target |
| Replicate all state and transfer authority between peers | Potentially allows play without the original host | More coordination, retention and trust decisions | Revisit if actual games need a substitute GM |

## Questions to settle before changing behavior

1. **Identity.** Should replacing a personal invitation keep the same files and profile? Codex favors a stable person ID independent of link credentials. Decide how an old device loses future access, whether two devices can participate at once, and what guests can retain.
2. **Files.** Does the GM’s folder hold a backup of a player-owned original or the authoritative original with local edits? Codex favors player authorship and a synchronized campaign copy. Decide how an external edit, rename or deletion is resolved. Is a genuinely private local notebook useful?
3. **Privacy.** Who can see a direct message live, who can read it later and who receives its attachments? Codex favors excluding player DMs from the archive by default. This changes existing behavior. Decide whether messages may proceed when a required archive recipient is absent.
4. **Synchronization.** How much history can survive a reload with logging off? How long may local drafts, attachments and received scenes remain on a shared device? What is the visible recovery path when storage fills up?
5. **Session boundaries.** Should players gather before the GM arrives or stay after End? An existing admitted group surviving an interruption is the narrower proposal. A pre-game lounge or after-game room needs its own admission, revocation and logging rules. Should a fresh GM tab resume automatically or ask first?
6. **Architecture and trust.** Are participant-calculated public rolls acceptable for this group? What happens when two groups of peers can no longer reach one another and only one hears a removal or End? How much temporary disagreement is acceptable?

The most useful first decision is what two already admitted players should be able to do during a one-minute GM outage. [Run through that scene](rehearsal.md) before choosing a synchronization technology.
