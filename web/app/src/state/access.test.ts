import { describe, expect, it } from 'vitest';
import { parseLink } from '../protocol/link';
import { guestLink, newGame, newPlayer, playerLink, recordingLink, resetLinks } from './game';
import { matchesKey, prepareAccess, signChallenge, validRule, verifyChallenge, verifyRule } from './access';
import { Store } from './store';

const base = 'https://table.example/';
const game = () => ({ ...newGame('Table'), players: [newPlayer('Ann'), newPlayer('Bob')] });
const parse = (url: string) => parseLink(new URL(url).hash)!;

describe('GM-issued access rules', () => {
  it('upgrades a workspace without changing existing keys and exposes only the intended seat', async () => {
    const legacy = game();
    const [ann, bob] = legacy.players;
    expect(parse(playerLink(base, legacy, ann)).proof).toBeUndefined();
    const g = await prepareAccess(legacy);
    const url = playerLink(base, g, ann);
    const link = parse(url);
    expect(link.key).toBe(ann.key);
    expect(link.pin).toBe(g.access!.pin);
    expect(url).not.toContain(g.access!.privateKey);
    expect(url).not.toContain(g.access!.secrets[bob.id]);
    expect(url).not.toContain(bob.key);
    expect(JSON.stringify(g.access!.rules)).not.toContain(ann.key);
    expect(await matchesKey(link.proof!, ann.key, g.password)).toBe(true);
    expect(await verifyRule(link.pin!, g.room, g.gmId, link.proof!)).toBe(true);
    for (const other of [guestLink(base, g, g.guestLinks[0]), recordingLink(base, g, { show: 'all', sound: true, names: true })]) {
      expect(parse(other).seatSecret).toBeUndefined();
      expect(parse(other).proof).toBeUndefined();
    }
    const restored = await prepareAccess(JSON.parse(JSON.stringify(g)));
    expect(playerLink(base, restored, ann)).toBe(url);
  });

  it('binds signed policy to the game and challenge responses to the active seat', async () => {
    const g = await prepareAccess(game());
    const { pin, rules: [ann, bob], secrets } = g.access!;
    expect(validRule(ann)).toBe(true);
    expect(validRule({ ...ann, privateKey: 'unexpected' })).toBe(false);
    expect(await verifyRule(pin, g.room, g.gmId, { ...ann, revision: 2 })).toBe(false);
    expect(await verifyRule(pin, 'another', g.gmId, ann)).toBe(false);
    expect(await verifyRule(pin, g.room, 'otherGM', ann)).toBe(false);
    const sig = await signChallenge(secrets[ann.id], 'first');
    expect(await verifyChallenge(ann, 'first', sig)).toBe(true);
    expect(await verifyChallenge(bob, 'first', sig)).toBe(false);
    expect(await verifyChallenge(ann, 'second', sig)).toBe(false);
  });

  it('keeps stable rules across edits, rotates replaced credentials and retains signed removals', async () => {
    const g = await prepareAccess(game());
    const [ann, bob] = g.players;
    const before = g.access!;
    const edit = await prepareAccess({ ...g, name: 'Updated' });
    expect(edit.access).toBe(before);
    const next = await prepareAccess({ ...edit, players: [{ ...ann, key: 'replacement' }, bob] });
    expect(next.access!.rules[1]).toEqual(before.rules[1]);
    expect(next.access!.rules[0].revision).toBe(2);
    expect(await matchesKey(next.access!.rules[0], ann.key, next.password)).toBe(false);
    const old = await signChallenge(before.secrets[ann.id], 'proof');
    expect(await verifyChallenge(next.access!.rules[0], 'proof', old)).toBe(false);
    const removed = await prepareAccess({ ...next, players: [bob] });
    const tombstone = removed.access!.rules[0];
    expect(tombstone).toMatchObject({ id: ann.id, revision: 3, keyHash: null, publicKey: '' });
    expect(removed.access!.secrets[ann.id]).toBeUndefined();
    expect(await verifyRule(before.pin, g.room, g.gmId, tombstone)).toBe(true);
    const reset = await prepareAccess(resetLinks(removed));
    expect(reset.access!.rules[0]).toEqual(tombstone);
    expect(reset.access!.rules[1].revision).toBe(2);
  });

  it('serializes queued saves against the last committed authority', async () => {
    const dir = {
      getDirectoryHandle: async () => dir,
      getFileHandle: async () => ({
        createWritable: async () => ({ write: async () => {}, close: async () => {} }),
      }),
    };
    const store: Store = Reflect.construct(Store, [dir, { formatVersion: 1 }, false]);
    const g = game();
    const [a, b] = await Promise.all([store.saveGame(g), store.saveGame(resetLinks(g))]);
    expect(a.access!.pin).toBe(b.access!.pin);
    expect(b.access!.rules.map(r => r.revision)).toEqual([2, 2]);
  });
});
