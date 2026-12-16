import { describe, expect, it } from 'vitest';
import { parseLink } from '../protocol/link';
import { parse } from '../protocol/messages';
import { admit, guestLink, newGame, newGuestKey, newPlayer, normalize, playerLink, resetLinks, slug } from './game';

function game() {
  const g = newGame('Samosbor 2');
  const ivan = newPlayer('Ivan');
  const guest = g.guestLinks.find((x) => x.id === 'guest')!;
  const watch = g.guestLinks.find((x) => x.id === 'watch')!;
  return { g: { ...g, players: [ivan] }, ivan, guest, watch };
}

describe('game', () => {
  it('makes folder-safe names in any alphabet', () => {
    expect(slug('Samosbor 2!')).toBe('samosbor-2');
    expect(slug('  Самосбор / 2 ')).toBe('самосбор-2');
    expect(slug('???')).toBe('game');
  });

  it('a player link carries everything a page needs and survives a round trip', () => {
    const { g, ivan } = game();
    const link = parseLink(new URL(playerLink('https://t.example/app/', g, ivan)).hash)!;
    expect(link).toEqual({
      room: g.room, password: g.password, game: 'Samosbor 2', gm: g.gmId,
      id: ivan.id, key: ivan.key, name: 'Ivan',
    });
  });

  it('a watch-only guest link says so', () => {
    const { g, watch: guest } = game();
    const link = parseLink(new URL(guestLink('https://t.example/', g, guest)).hash)!;
    expect(link.role).toBe('watch');
    expect(link.guest).toBe(guest.id);
    expect(link.id).toBeUndefined();
  });
});

describe('who is let in', () => {
  const none = new Set<string>();

  it('a player with the current link', () => {
    const { g, ivan } = game();
    expect(admit(g, none, { from: ivan.id, key: ivan.key, name: 'Vanya' }))
      .toEqual({ ok: true, name: 'Vanya', role: 'player', playerId: ivan.id });
  });
  it('keeps the saved name when the page sends none', () => {
    const { g, ivan } = game();
    expect(admit(g, none, { from: ivan.id, key: ivan.key, name: '  ' })).toMatchObject({ ok: true, name: 'Ivan' });
  });
  it('not with an old key (the GM made a new link)', () => {
    const { g, ivan } = game();
    const renewed = { ...g, players: [{ ...ivan, key: 'newkey' }] };
    expect(admit(renewed, none, { from: ivan.id, key: ivan.key, name: 'Ivan' })).toEqual({ ok: false, reason: 'link' });
  });
  it('not a stranger, and not with someone else\'s key', () => {
    const { g, ivan } = game();
    expect(admit(g, none, { from: 'p_unknown', key: ivan.key, name: 'X' })).toEqual({ ok: false, reason: 'link' });
  });
  it('not someone the GM removed from this session', () => {
    const { g, ivan } = game();
    expect(admit(g, new Set([ivan.id]), { from: ivan.id, key: ivan.key, name: 'Ivan' }))
      .toEqual({ ok: false, reason: 'removed' });
  });
  it('a guest player is let in and marked as a guest in the name', () => {
    const { g, guest } = game();
    expect(admit(g, none, { from: 'g_x1', key: guest.key, name: 'Gus', guest: guest.id }))
      .toEqual({ ok: true, name: 'Gus (Guest)', role: 'player' });
    expect(admit(g, none, { from: 'g_x1', key: guest.key, name: '', guest: guest.id }))
      .toEqual({ ok: true, name: 'Guest (Guest)', role: 'player' });
    expect(admit(g, none, { from: 'g_x1', key: guest.key, name: 'Gus (Guest)', guest: guest.id }))
      .toMatchObject({ name: 'Gus (Guest)' });
  });
  it('a spectator is let in as watch-only, whatever the page claims', () => {
    const { g, watch } = game();
    expect(admit(g, none, { from: 'g_x2', key: watch.key, name: '', guest: watch.id }))
      .toEqual({ ok: true, name: 'Spectator', role: 'watch' });
  });
  it('not a guest after the GM made a new guest link', () => {
    const { g, guest } = game();
    expect(admit(newGuestKey(g, 'guest'), none, { from: 'g_x1', key: guest.key, name: 'A', guest: guest.id }))
      .toEqual({ ok: false, reason: 'link' });
  });
  it('a guest link cannot be used to pose as a player or the GM', () => {
    const { g, ivan, guest } = game();
    expect(admit(g, none, { from: ivan.id, key: guest.key, name: 'A', guest: guest.id }).ok).toBe(false);
    expect(admit(g, none, { from: g.gmId, key: guest.key, name: 'A', guest: guest.id }).ok).toBe(false);
  });
  it('every game has exactly one guest link and one spectator link, also when read from an older file', () => {
    const { g, guest } = game();
    expect(g.guestLinks.map((x) => x.id)).toEqual(['guest', 'watch']);
    const old = { ...g, guestLinks: [{ id: 'abc123', key: 'k', role: 'player' as const }, guest] };
    const n = normalize(old);
    expect(n.guestLinks.map((x) => x.id)).toEqual(['guest', 'watch']);
    expect(n.guestLinks[0].key).toBe(guest.key);
  });
  it('Reset all links changes the room secret and every key, and keeps the people', () => {
    const { g, ivan, guest, watch } = game();
    const r = resetLinks(g);
    expect(r.password).not.toBe(g.password);
    expect(r.room).toBe(g.room);
    expect(r.players.map((p) => [p.id, p.name])).toEqual([[ivan.id, ivan.name]]);
    expect(r.players[0].key).not.toBe(ivan.key);
    expect(r.guestLinks.map((x) => x.key)).not.toContain(guest.key);
    expect(r.guestLinks.map((x) => x.key)).not.toContain(watch.key);
    expect(admit(r, none, { from: ivan.id, key: ivan.key, name: '' }).ok).toBe(false);
  });

});

describe('GM messages', () => {
  it('accepts a roster and rejects a broken one', () => {
    const base = { app: 'table', v: 2, from: 'gm_1', t: 'roster', startedAt: 1, gmName: 'GM' };
    expect(parse({ ...base, people: [{ id: 'p_1', name: 'Ivan', role: 'player' }] }).ok).toBe(true);
    expect(parse({ ...base, people: [{ id: 'p_1', name: 'Ivan', role: 'boss' }] }).ok).toBe(false);
    expect(parse({ ...base, people: 'everyone' }).ok).toBe(false);
  });
  it('accepts hello and denied', () => {
    expect(parse({ app: 'table', v: 2, from: 'p_1', t: 'hello', key: 'k', name: 'Ivan' }).ok).toBe(true);
    expect(parse({ app: 'table', v: 2, from: 'p_1', t: 'hello', name: 'Ivan' }).ok).toBe(false);
    expect(parse({ app: 'table', v: 2, from: 'gm_1', t: 'denied', reason: 'removed' }).ok).toBe(true);
    expect(parse({ app: 'table', v: 2, from: 'gm_1', t: 'denied', reason: 'because' }).ok).toBe(false);
  });
});
