import { describe, expect, it } from 'vitest';
import { parseLink } from '../protocol/link';
import { parse } from '../protocol/messages';
import { admit, afterSession, guestLink, newGame, newGuestLink, newPlayer, playerLink, slug } from './game';

function game() {
  const g = newGame('Samosbor 2');
  const ivan = newPlayer('Ivan');
  const guest = newGuestLink();
  return { g: { ...g, players: [ivan], guestLinks: [guest] }, ivan, guest };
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
    const { g, guest } = game();
    const link = parseLink(new URL(guestLink('https://t.example/', g, { ...guest, role: 'watch' })).hash)!;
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
  it('a guest with a valid guest link, in the role the GM chose', () => {
    const { g, guest } = game();
    const watch = { ...g, guestLinks: [{ ...guest, role: 'watch' as const }] };
    expect(admit(watch, none, { from: 'g_x1', key: guest.key, name: '', guest: guest.id }))
      .toEqual({ ok: true, name: 'Guest', role: 'watch' });
  });
  it('not a guest after the link was revoked', () => {
    const { g, guest } = game();
    expect(admit({ ...g, guestLinks: [] }, none, { from: 'g_x1', key: guest.key, name: 'A', guest: guest.id }))
      .toEqual({ ok: false, reason: 'link' });
  });
  it('a guest link cannot be used to pose as a player or the GM', () => {
    const { g, ivan, guest } = game();
    expect(admit(g, none, { from: ivan.id, key: guest.key, name: 'A', guest: guest.id }).ok).toBe(false);
    expect(admit(g, none, { from: g.gmId, key: guest.key, name: 'A', guest: guest.id }).ok).toBe(false);
  });
  it('session-only guest links end with the session; the others stay', () => {
    const { g, guest } = game();
    const kept = { ...newGuestLink(), valid: 'revoked' as const };
    expect(afterSession({ ...g, guestLinks: [guest, kept] }).guestLinks).toEqual([kept]);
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
