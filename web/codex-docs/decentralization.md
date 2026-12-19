# A table that survives a GM disconnect

[Contents](README.md) · Codex proposal, 19 December 2026 · Open for discussion

**Target experience.** Alice and Bob can still talk, read their sheets, take notes, exchange messages and roll publicly while the GM reconnects. A blind roll waits for the GM. When the GM returns, the same evening continues.

The proposed scope is an existing group of trusted friends with surviving connections. Hosting a game from scratch without the GM, electing a substitute GM and admitting new arrivals during an outage remain outside this proposal.

## Who keeps what?

Ownership means who can authorize a change. Storage means who has a copy. Availability depends on which copies and peers are reachable.

| Resource | GM side | Player side | During GM absence |
| --- | --- | --- | --- |
| Game, invitations, moderation | Authoritative settings, admission and removals | Own invitation and relevant settings | Last known rules for existing participants. New admission waits. |
| Profile | Synchronized copy per game | Author name and avatar | Edit locally, synchronize later |
| Device preferences | Own browser only | Own browser only | Unchanged |
| Campaign preparation | Original notes, art, boards and secrets | Only intentionally published material | No new reveals |
| Character sheets and notes | Readable campaign copy | Local working files, revision and pending edits | Continue editing available files |
| Handouts | Deliver a file to a person | Read or save a personal copy | Already delivered material remains available under its retention policy |
| Voice and video | Own outgoing streams | Own outgoing streams | Surviving peers can communicate |
| Music and screen | Live source and controls | Local viewing and volume | Source stops when broadcaster disappears |
| Board | Editable original and published scene | Received scene and personal viewport | Read, pan and zoom the last published scene |
| Public chat and rolls | Participant and optional archivist | Send and receive directly | Continue among reachable admitted peers |
| Direct messages | Only as recipient or under an explicit policy | Intended participants only | Subject to agreed visibility and retention rules |
| Blind and GM secret rolls | Calculate and optionally reveal | Public placeholder and any later reveal | New blind requests wait or are disabled |
| Session history | Optional official archive | Authorized local history and pending actions | Recover missing events from available copies where policy allows |

## The two workspaces

**GM.** Preserve ordinary campaign files in a portable, versioned folder. Keep game configuration, private preparation, copies of player materials and optional session archives separate. The folder should still be useful in a file manager or Obsidian. Backups must account for invitations and private material. A session does not get its own copy of the campaign.

**Player.** Open a local workspace automatically from a personal invitation. Organize by stable game and person identity. Store device choices separately. A browser workspace avoids requiring a folder picker, account or installation. Offer export and a way to clear local copies, especially on shared computers. Browser storage can be lost. Tell the user when a local copy is the only one.

### Editing and synchronization

1. Alice edits an existing note. Persist her text locally along with the revision she started from.
2. Keep her working while sending the update to the GM. Show the difference between local success and confirmed synchronization.
3. The GM checks the base revision, writes the campaign copy and acknowledges the resulting revision. Retrying the same operation must not create another edit.
4. On another device, Alice retrieves the latest confirmed copy from the GM. If her desktop holds newer unsent work, a laptop cannot retrieve it from the GM.
5. If the GM edited the file externally or a second device changed it, preserve both versions. Offer comparison for text and a way to keep both files. A deleted file should prompt a recovery choice before being recreated.

| State | Suggested player-facing text |
| --- | --- |
| Local write pending | Saving… |
| Local write and GM copy confirmed | Saved |
| GM unavailable | Saved on this device · Waiting for GM |
| Remote write failed | Saved on this device · Couldn’t synchronize · Retry |
| Local write failed | Changes aren’t saved · Download a copy |
| Both copies changed | This file changed elsewhere · Compare · Keep both |

Keep the current sheet, caret, scroll position and draft through a switch to chat. A GM-delivered handout can be read-only with a “Save my own copy” action. The existing GM-readable notes policy would remain unless the GM chooses to introduce private local notebooks.

## Conversation, dice and history

**Public chat.** Each sender distributes a message to reachable authorized participants. Give each action a stable ID, sender sequence and time. A duplicate delivery produces one visible entry. Sender order matters. Simultaneous messages may temporarily appear in different orders. Use a consistent tie-break for the archive without claiming exact real-world ordering.

**Direct messages.** Bind the audience to the draft, including attachments. If the recipient leaves, pause sending. Show live GM visibility and later archival visibility separately. Reconciliation must never turn a DM into a public event. Recorder outputs stay distinct from spectators and should receive only the content their view calls for.

**Rolls.** Under the trusted-friends assumption, the player calculates a public roll once and sends the result. A blind request goes to the GM for calculation so the requester cannot see the outcome. A secret GM roll originates there. A reveal references the original result. If confirmation is lost, show “Result unknown” and reconcile the same request before allowing a retry. A deliberate new roll gets a new identity.

**History.** A participant holds the portion of the evening they were allowed to witness. The GM can assemble an official archive when logging is enabled. On return, reconcile missing public events by ID and mark unrecoverable gaps. Never assume every player can supply a complete transcript. An enabled log and a successful disk write are separate facts.

With logging off, the proposal keeps transient live history and avoids a persistent chat archive. Persistent player documents are independent of that setting. The exact lifetime of local recovery data and the treatment of private messages need a decision.

## Visuals and sound

- Keep private preparation entirely on the GM side. Publish a scene deliberately. A player can explore the published copy and return to Follow GM. When the source disappears, label the last received scene as stale. A live screen share cannot provide the same guarantee.
- Keep one active music source and individual listening levels. A routed device and browser tab are two ways to feed it. Optional MPRIS information should come from a player the GM has verified. Missing metadata should not prevent playback.
- Reacquire screen or tab capture with the GM’s participation when necessary. Show which sources stopped. A future delegated DJ is an idea, not a requirement.

## Session lifecycle

A campaign is persistent. A session identifies one occurrence of play. A network connection is temporary. Replacing a connection should not silently replace a session.

| Event | Proposed behavior |
| --- | --- |
| GM starts | Establish the evening’s identity, start time, log policy and admissions. |
| GM briefly unreachable | Show reconnecting status. Keep available interactions working. |
| GM still absent | Identify unavailable actions individually. Keep the table usable. |
| Same session resumes | Restore timer, removals, policy and published state. Reconcile eligible history and outstanding document changes. |
| GM reopens a closed tab | Codex suggests offering Resume or Start fresh. Committed behavior as of the [snapshot update](README.md) already supports automatic same-browser recovery. |
| GM explicitly ends | Close that session, finalize pending archive writes where possible and preserve unsynchronized personal work. |
| New session begins | Clear the previous live history, pending session actions and attachment references. Keep campaign files and personal drafts scoped to their owners. |

Peers may miss a removal or End while disconnected. A last-known roster is not proof of current admission. Revalidate on return before accepting new actions or replaying history. Rules for partitions, stale membership and new devices remain [open questions](decisions.md).

## Suggested order of work

1. Confirm reliable resume, explicit End and separation between sessions. Build on existing recovery work.
2. Protect personal drafts locally and reconcile files with the GM folder.
3. Introduce direct chat and public rolls once delivery, privacy and membership rules are settled.
4. Recover allowed history and make archive gaps visible.

Each step should be useful on its own. Reconsider collaborative editing, replicated authority or a generic synchronization system only when a real play scenario requires them.
