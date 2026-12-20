import { expect, it } from 'vitest';
import { make, type TableChatMsg, type RosterEntry } from '../protocol/messages';
import { historyPackets, peerUpdates, recipients, retraction } from './chatRouting';
import type { ChatItem } from './chat';

const line: ChatItem = { from: 'a', name: 'Ann', at: 1, id: 'a:1', text: 'Public' };
const dm: ChatItem = { ...line, id: 'a:2', to: 'b', text: 'Private', peerOnly: true };
const blind: ChatItem = { ...line, id: 'a:3', roll: { blind: true, total: 14 } };
const seats: RosterEntry[] = [
  { id: 'a', name: 'Ann', role: 'player' },
  { id: 'b', name: 'Bob', role: 'player' },
  { id: 's', name: 'Sue', role: 'watch' },
  { id: 'obs', name: 'OBS', role: 'watch', rec: true },
];

it('projects live rows and retractions onto the original audience and excludes recording links', () => {
  const audience = (row: ChatItem) => [...recipients(row, seats, 'gm')].map(([id]) => id);
  expect(audience(line)).toEqual(['a', 'b', 's']);
  expect(audience(dm)).toEqual(['a', 'b']);
  expect(audience(retraction(dm, 'a')!)).toEqual(['a', 'b']);
  expect(retraction(dm, 'b')).toBeUndefined();
  expect(retraction(blind, 'a')).toBeUndefined();
});

it('accepts public history once, even when a peer retries or replays private rows', () => {
  const rows = [dm, blind, line];
  const packets = [...historyPackets('a', 'gm', 'gm', 1, rows)];
  expect(packets.flatMap(p => p.items)).toEqual([line]);
  const packet = make<TableChatMsg>('a', { t: 'tableChat', period: 1, history: true, items: [...rows, line] });
  expect(peerUpdates(packet, [], 'gm', true)).toEqual([line]);
  expect(peerUpdates(packet, [line], 'gm', true)).toEqual([]);
});

it('ignores a late original after deletion and a delete forwarded by a third party', () => {
  const deleted = retraction(dm, 'a')!;
  const packet = make<TableChatMsg>('a', { t: 'tableChat', period: 1, history: true, items: [deleted] });
  expect(peerUpdates({ ...packet, from: 'c' }, [dm], 'b', false)).toEqual([]);
  expect(peerUpdates(packet, [dm], 'b', false)).toEqual([deleted]);
  expect(peerUpdates({ ...packet, items: [dm] }, [deleted], 'b', false)).toEqual([]);
});
