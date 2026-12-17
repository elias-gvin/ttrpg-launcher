// The GM's page as the hub of the chat, checked with pages wired together in memory
// instead of over the network.

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../rtc/room', () => {
  type Handler = (msg: unknown, uuid: string) => void;
  const rooms = new Map<string, Map<string, FakeRoom>>();
  class FakeRoom {
    peers = new Map<string, { id: string; uuid: string; name: string }>();
    status = 'connecting';
    onChange = () => undefined;
    onMessage: Handler = () => undefined;
    onTick = () => undefined;
    constructor(readonly opts: { room: string; id: string; name: string }) {}
    get uuid() { return 'u-' + this.opts.id; }
    async join() {
      const members = rooms.get(this.opts.room) ?? new Map<string, FakeRoom>();
      rooms.set(this.opts.room, members);
      for (const other of members.values()) {
        other.peers.set(this.opts.id, { id: this.opts.id, uuid: this.uuid, name: this.opts.name });
        this.peers.set(other.opts.id, { id: other.opts.id, uuid: other.uuid, name: other.opts.name });
        other.onChange();
      }
      members.set(this.opts.id, this);
      this.status = 'connected';
      this.onChange();
    }
    async leave() {
      const members = rooms.get(this.opts.room);
      members?.delete(this.opts.id);
      for (const other of members?.values() ?? []) {
        other.peers.delete(this.opts.id);
        other.onChange();
      }
    }
    setProfile(name: string) { this.opts.name = name; }
    send(msg: unknown, uuid?: string) {
      const copy = JSON.parse(JSON.stringify(msg));
      for (const other of rooms.get(this.opts.room)?.values() ?? []) {
        if (other === this || (uuid && other.uuid !== uuid)) continue;
        other.onMessage(copy, this.uuid);
      }
    }
  }
  return { Room: FakeRoom, __reset: () => rooms.clear() };
});

import * as roomModule from '../rtc/room';
import type { ChatItem, LogEvent } from './chat';
import { newGame, newPlayer, type Game } from './game';
import { Session } from './session';

const settle = () => new Promise((r) => setTimeout(r, 30));
const tick = (...all: Session[]) => { for (const s of all) (s.room as unknown as { onTick(): void }).onTick(); };

let game: Game;
let log: LogEvent[];
async function table() {
  game = newGame('Test');
  const ann = newPlayer('Ann');
  const bob = newPlayer('Bob');
  game = { ...game, players: [ann, bob] };
  log = [];
  const base = { room: game.room, password: game.password };
  const gm = new Session({ ...base, id: game.gmId, name: 'Greg', gm: { game: () => game, seen: () => undefined, log: (_t, e) => log.push(e) } });
  const page = (id: string, key: string, name: string, more = {}) => new Session({ ...base, id, name, gmId: game.gmId, key, ...more });
  const a = page(ann.id, ann.key, 'Ann');
  const b = page(bob.id, bob.key, 'Bob');
  const watchLink = game.guestLinks.find((g) => g.role === 'watch')!;
  const w = page('w1', watchLink.key, 'Wendy', { guest: watchLink.id, watch: true });
  const all = [gm, a, b, w];
  for (const s of all) await (s.room as unknown as { join(): Promise<void> }).join();
  tick(...all); tick(...all);
  await settle();
  return { gm, a, b, w, ann, bob };
}
const texts = (s: Session) => s.chatView().map((i: ChatItem) => i.text ?? `roll:${i.roll?.total ?? 'hidden'}`);

beforeEach(() => (roomModule as unknown as { __reset(): void }).__reset());

describe('chat through the GM', () => {
  it('a message to everyone reaches players and spectators, with the name from the GM', async () => {
    const t = await table();
    expect(t.a.phase).toBe('in');
    expect(t.a.say({ kind: 'text', text: 'hello' })).toBe(true);
    await settle();
    for (const s of [t.gm, t.a, t.b, t.w]) expect(texts(s)).toEqual(['hello']);
    expect(t.b.chatView()[0].name).toBe('Ann');
    expect(log.some((e) => e.type === 'chat')).toBe(true);
  });

  it('a private message is seen by its two people; the GM logs it without showing it', async () => {
    const t = await table();
    t.a.say({ kind: 'text', text: 'psst' }, t.bob.id);
    await settle();
    expect(texts(t.a)).toEqual(['psst']);
    expect(texts(t.b)).toEqual(['psst']);
    expect(t.b.chatView()[0].toName).toBe('Bob');
    expect(texts(t.gm)).toEqual([]);
    expect(texts(t.w)).toEqual([]);
    expect(log.filter((e) => e.type === 'chat')).toHaveLength(1);
  });

  it('a spectator cannot write, and nobody can write to a spectator', async () => {
    const t = await table();
    expect(t.w.canSay).toBe(false);
    // Even a page that skips its own check is ignored by the GM.
    (t.w as unknown as { opts: { watch: boolean } }).opts.watch = false;
    t.w.say({ kind: 'text', text: 'boo' });
    t.a.say({ kind: 'text', text: 'to nobody' }, 'w1');
    await settle();
    expect(texts(t.gm)).toEqual([]);
    expect(texts(t.a)).toEqual([]);
  });

  it('an open roll shows the same result to everyone', async () => {
    const t = await table();
    t.b.say({ kind: 'roll', expr: '2d6+1', blind: false });
    await settle();
    const total = t.gm.chatView()[0].roll?.total;
    expect(typeof total).toBe('number');
    for (const s of [t.a, t.b, t.w]) expect(s.chatView()[0].roll?.total).toBe(total);
  });

  it('a blind roll shows its result to the GM only, until the GM reveals it', async () => {
    const t = await table();
    t.a.say({ kind: 'roll', expr: 'd20', blind: true });
    await settle();
    const it0 = t.gm.chatView()[0];
    expect(typeof it0.roll?.total).toBe('number');
    for (const s of [t.a, t.b, t.w]) expect(s.chatView()[0].roll).toEqual({ blind: true, expr: 'd20' });
    t.gm.reveal(it0.id);
    await settle();
    for (const s of [t.a, t.b, t.w]) expect(s.chatView()[0].roll?.total).toBe(it0.roll?.total);
    expect(t.a.chatView()).toHaveLength(1);
    expect(log.some((e) => e.type === 'reveal')).toBe(true);
  });

  it("the GM's secret roll hides even the dice", async () => {
    const t = await table();
    t.gm.say({ kind: 'roll', expr: 'd20+3', blind: true });
    await settle();
    expect(t.gm.chatView()[0].roll?.expr).toBe('d20+3');
    expect(t.a.chatView()[0].roll).toEqual({ blind: true });
  });

  it('dice that cannot be read are told to the sender only', async () => {
    const t = await table();
    t.a.say({ kind: 'roll', expr: '2d6+', blind: false });
    await settle();
    expect(t.a.chatView()[0].error).toBe(true);
    expect(t.b.chatView()).toHaveLength(0);
    expect(t.gm.chatView()).toHaveLength(0);
    expect(log.some((e) => e.type === 'chat')).toBe(false);
  });

  it('someone who joins later gets what they may see of the chat so far', async () => {
    const t = await table();
    t.a.say({ kind: 'text', text: 'one' });
    t.a.say({ kind: 'text', text: 'for the GM' }, game.gmId);
    await settle();
    const guest = game.guestLinks.find((g) => g.role === 'player')!;
    const late = new Session({ room: game.room, password: game.password, id: 'g9', name: 'Lena', gmId: game.gmId, key: guest.key, guest: guest.id });
    await (late.room as unknown as { join(): Promise<void> }).join();
    tick(late);
    await settle();
    expect(late.phase).toBe('in');
    expect(texts(late)).toEqual(['one']);
    expect(texts(t.gm)).toEqual(['one', 'for the GM']);
  });

  it('a new GM name during the session reaches everyone at once and is used for new messages', async () => {
    const t = await table();
    t.gm.setProfile('Morgana', undefined);
    await settle();
    expect(t.a.gmName).toBe('Morgana');
    expect(t.gm.selfName).toBe('Morgana');
    t.gm.say({ kind: 'text', text: 'as the new me' });
    await settle();
    expect(t.b.chatView()[0].name).toBe('Morgana');
  });

  it('a GM page that comes back with the history from the log passes it on', async () => {
    const t = await table();
    t.a.say({ kind: 'text', text: 'before the reload' });
    await settle();
    const history = t.gm.chat;
    await (t.gm.room as unknown as { leave(): Promise<void> }).leave();
    const gm2 = new Session({ room: game.room, password: game.password, id: game.gmId, name: 'Greg', startedAt: 123, history, gm: { game: () => game, seen: () => undefined, log: (_t, e) => log.push(e) } });
    await (gm2.room as unknown as { join(): Promise<void> }).join();
    tick(gm2, t.a, t.b); tick(gm2, t.a, t.b); tick(gm2, t.a, t.b);
    await settle();
    expect(texts(gm2)).toEqual(['before the reload']);
    expect(texts(t.b)).toEqual(['before the reload']);
    expect(log.some((e) => e.type === 'resume')).toBe(true);
  });
});
