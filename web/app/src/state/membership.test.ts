import { expect, it, vi } from 'vitest';
import { make, type HelloMsg } from '../protocol/messages';
import { newGame, newPlayer } from './game';
import { Membership } from './membership';

function table() {
  const seat = newPlayer('Ann');
  const game = { ...newGame('Hello'), players: [seat] };
  const peers = new Map([[seat.id, 'first']]);
  const release = vi.fn();
  const members = new Membership(id => peers.get(id), release);
  const hello = make<HelloMsg>(seat.id, { t: 'hello', name: seat.name, key: seat.key });
  function join(uuid: string, msg = hello) {
    const status = members.check(game, msg, uuid);
    return status?.ok ? members.join(msg, uuid, status) : status?.reason;
  }
  return { members, peers, game, release, seat, join, hello };
}

it('does not transfer grants to a new connection and ignores a delayed hello after a kick', () => {
  const { members, peers, seat, join, release, hello } = table();
  expect(join('first')).toBe('join');
  expect(join('first')).toBe('present');
  expect(join('first', { ...hello, name: 'Ana' })).toBe('rename');
  expect([...members.roster.values()]).toEqual([{ id: seat.id, name: 'Ana', role: 'player' }]);
  members.remove(seat.id, true);
  expect(members.connection(seat.id)).toBeUndefined();
  expect(join('first')).toBe('removed');
  peers.set(seat.id, 'second');
  expect(join('second')).toBe('join');
  expect(join('first')).toBeUndefined();
  expect(members.permanent(seat.id)).toBe('second');
  expect(release).toHaveBeenCalledOnce();
  peers.set(seat.id, 'third');
  expect(members.connection(seat.id)).toBeUndefined();
  expect(members.prune()).toHaveLength(1);
  expect(release).toHaveBeenLastCalledWith(seat.id, 'second');
});

it('keeps only permanent seats between games and revalidates the original invitation', () => {
  const { members, game, peers, seat, join } = table();
  join('first');
  for (const link of game.guestLinks) {
    const id = 'guest_' + link.id;
    peers.set(id, id);
    expect(join(id, make<HelloMsg>(id, { t: 'hello', guest: link.id, key: link.key, name: 'Guest' }))).toBe('join');
    expect(members.permanent(id)).toBeUndefined();
    expect(members.stillInvited(id, game)).toBe(true);
  }
  members.endPlay();
  expect([...members.roster.keys()]).toEqual([seat.id]);
  expect(members.stillInvited(seat.id, game)).toBe(true);
  seat.key = 'new';
  expect(members.stillInvited(seat.id, game)).toBe(false);
});
