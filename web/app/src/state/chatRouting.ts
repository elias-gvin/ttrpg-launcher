import { make, type ChatMsg, type RosterEntry, type TableChatMsg } from '../protocol/messages';
import { historyBatches, viewFor, type ChatItem } from './chat';

// A returning GM can reconstruct public chat. Peer-only DMs, unrevealed
// results and attachment bodies must never be reconstructed from a peer.
function publicHistory(item: ChatItem) {
  return !item.to && !item.roll?.blind && !item.image && !item.file;
}

export function* recipients(item: ChatItem, people: Iterable<RosterEntry>, gm: string) {
  for (const person of people) {
    if (person.rec) continue;
    const view = viewFor(item, person.id, gm);
    if (view) yield [person.id, view] as const;
  }
}

export function retraction(item: ChatItem, author: string): ChatItem | undefined {
  if (item.from !== author || item.deleted || item.roll || item.error) return;
  return {
    id: item.id, from: author, at: item.at, name: item.name, to: item.to, toName: item.toName,
    gmSees: item.gmSees, spectators: item.spectators, peerOnly: item.peerOnly,
    deleted: true, text: 'Message deleted',
  };
}

/** upsert replaces the array, so later live traffic cannot change this snapshot. */
export function* historyPackets(from: string, gm: string, id: string, period: number, snapshot: ChatItem[]) {
  const visible = id === gm ? snapshot.filter(publicHistory) : snapshot;
  for (const items of historyBatches(visible, id, gm)) {
    yield from === gm ? make<ChatMsg>(from, { t: 'chat', items, period })
      : make<TableChatMsg>(from, { t: 'tableChat', items, period, history: true });
  }
}

/** Apply the same audience and authorship checks to live traffic and retries. */
export function peerUpdates(msg: TableChatMsg, chat: ChatItem[], me: string, isGm: boolean) {
  const updates: ChatItem[] = [];
  const ids = new Set<string>();
  for (const item of msg.items) {
    if (item.error || item.boundary || !item.id.startsWith(item.from + ':') || ids.has(item.id)) continue;
    if (!msg.history && (item.from !== msg.from || item.roll?.blind || item.image || item.file)) continue;
    if (isGm && !publicHistory(item)) continue;
    if (item.to && item.to !== me && item.from !== me) continue;
    if (item.roll?.blind && !item.roll.revealed && item.roll.total !== undefined) continue;
    const previous = chat.find(it => it.id === item.id);
    if (item.deleted) {
      // Only a direct copy from the original author can retract an existing row.
      if (msg.from !== item.from || previous?.deleted || previous?.roll || previous?.error
          || (previous && (previous.to !== item.to || previous.from !== item.from))) continue;
    }
    if (!item.deleted && previous && !(previous.roll?.blind && !previous.roll.revealed && item.roll?.revealed)) continue;
    ids.add(item.id);
    updates.push(item);
  }
  return updates;
}
