import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { make, parse, type AccessMsg } from '../protocol/messages';
import { prepareAccess } from './access';
import { newGame, newPlayer, type Game } from './game';
import { SeatPeers } from './seatPeers';

const cache = new Map<string, string>();
beforeEach(() => {
  cache.clear();
  vi.stubGlobal('localStorage', {
    get length() { return cache.size; },
    key: (i: number) => [...cache.keys()][i],
    setItem: (k: string, v: string) => cache.set(k, v),
    getItem: (k: string) => cache.get(k) ?? null,
  });
});
afterEach(() => vi.unstubAllGlobals());

async function table() {
  const first = await prepareAccess({ ...newGame('Table'), players: [newPlayer('Ann')] });
  const second = await prepareAccess({ ...first, players: [...first.players, newPlayer('Bob')] });
  return { first, second };
}

async function setup(game: Game, index: number, wrongKey = false) {
  const { room, gmId, players } = game;
  const { pin, rules, secrets } = game.access!;
  const { id, key, name } = players[index];
  const uuid = new Map([gmId, ...rules.map(r => r.id)].map(k => [k, 'u-' + k]));
  const sent: AccessMsg[] = [];
  const denied = vi.fn();
  const opts = { room, gmId, id, password: game.password, key: wrongKey ? 'wrong' : key, pin, proof: rules.find(r => r.id === id)!, seatSecret: secrets[id] };
  const peers = new SeatPeers(opts, {
    uuid: k => uuid.get(k), name: () => name, changed: vi.fn(), denied,
    send(msg) {
      expect(parse(msg).ok).toBe(true);
      sent.push(msg);
    },
  });
  await peers.start();
  return { id, peers, sent, denied, uuid };
}

type Client = Awaited<ReturnType<typeof setup>>;
async function ask(a: Client, b: Client) {
  a.uuid.set(b.id, 'u-' + b.id);
  a.peers.tick([b.id]);
  const request = [...a.sent].reverse().find(m => m.t === 'challenge')!;
  await b.peers.receive(request, 'u-' + a.id);
  return [...b.sent].reverse().find(m => m.t === 'proof')!;
}

it('admits a newly invited player without a GM and keeps secrets off the wire and out of the cache', async () => {
  const { first, second } = await table();
  const a = await setup(first, 0);
  const b = await setup(second, 1);
  const proof = await ask(a, b);
  await a.peers.receive(proof, 'u-' + b.id);
  expect(a.peers.peers.get(b.id)?.name).toBe('Bob');
  const publicData = JSON.stringify([a.sent, b.sent, [...cache]]);
  for (const p of second.players) {
    expect(publicData).not.toContain(p.key);
    expect(publicData).not.toContain(second.access!.secrets[p.id]);
  }
  expect(publicData).not.toContain(second.access!.privateKey);
  a.uuid.set(b.id, 'new');
  a.peers.tick([b.id]);
  await a.peers.receive(proof, 'new');
  expect(a.peers.peers.size).toBe(0);
});

it('relays a removal, forgets the retired connection, and never revives a stale grant on reload', async () => {
  const { second } = await table();
  const a = await setup(second, 0);
  const b = await setup(second, 1);
  await a.peers.receive(await ask(a, b), 'u-' + b.id);
  const removal = await prepareAccess({ ...second, players: [second.players[0]] });
  const send = (g: Game) => a.peers.receive(make<AccessMsg>(g.gmId, { t: 'rules', rules: g.access!.rules }), 'u-' + g.gmId);
  await send(removal);
  await send(second);
  expect(a.peers.revoked(b.id)).toBe(true);
  expect(a.peers.peers.has(b.id)).toBe(false);
  await b.peers.receive(a.sent.at(-1)!, 'u-' + a.id);
  expect(b.denied).toHaveBeenCalledOnce();
  const later = await setup(second, 1);
  expect(later.denied).toHaveBeenCalledOnce();
  expect(later.peers.ready).toBe(false);
});

it('applies signed replacements even from a relay and rejects invalid self keys', async () => {
  const { second } = await table();
  const a = await setup(second, 0);
  const b = await setup(second, 1);
  const replacement = await prepareAccess({ ...second, players: [second.players[0], { ...second.players[1], key: 'other' }] });
  await b.peers.receive(make<AccessMsg>(a.id, { t: 'rules', rules: replacement.access!.rules }), 'u-' + a.id);
  expect(b.denied).toHaveBeenCalledOnce();
  expect((await setup(replacement, 1)).peers.ready).toBe(true);
  expect((await setup(replacement, 1, true)).peers.ready).toBe(false);
});

it('checks cached signatures and rejects a proof answering a different nonce', async () => {
  const { second } = await table();
  await setup(second, 0);
  for (const [k,v] of cache) cache.set(k, JSON.stringify({ ...JSON.parse(v), revision: 50 }));
  const a = await setup(second, 0);
  expect(a.peers.ready).toBe(true);
  const b = await setup(second, 1);
  const proof = await ask(a, b);
  if (proof.t !== 'proof') throw new Error('No response');
  await a.peers.receive({ ...proof, nonce: '0'.repeat(24) }, 'u-' + b.id);
  expect(a.peers.peers.size).toBe(0);
  a.peers.stop();
  await a.peers.receive(proof, 'u-' + b.id);
  expect(a.peers.peers.size).toBe(0);
});

it('checks the room password even on a first visit with no GM', async () => {
  const { first } = await table();
  const wrong = await setup({ ...first, password: 'wrong' }, 0);
  expect(wrong.peers.ready).toBe(false);
  expect(wrong.denied).toHaveBeenCalledOnce();
});
