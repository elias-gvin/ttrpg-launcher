import { afterEach, describe, expect, it, vi } from 'vitest';
import { make, parse, type CopyMsg } from '../protocol/messages';
import { PART_CHARS } from './chat';
import type { PendingCopy } from './copyQueue';
import { Copies } from './copies';

function queue() {
  const rows = new Map<string, PendingCopy>();
  const receipts = new Set<string>();
  let seq = 0;
  return {
    async enqueue(name: string, blob: Blob, people: string[]) {
      for (const to of people) {
        const id = String(++seq).padStart(20, 'a');
        rows.set(id, { id, name, blob, to, created: Date.now() });
      }
    },
    pending: async () => [...rows.values()],
    remove: async (id: string) => { rows.delete(id); },
    received: async (from: string, id: string) => receipts.has(from + id),
    confirm: async (from: string, id: string) => { receipts.add(from + id); },
  };
}

function pair() {
  const a = queue(), b = queue();
  const link = { online: true, ready: true, drop: (_: CopyMsg) => false };
  const packets: CopyMsg[] = [];
  const save = vi.fn(async (_name: string, _blob: Blob) => {});
  const io = {
    online: () => link.online,
    ready: () => link.ready,
    send(to: string, m: CopyMsg) {
      packets.push(m);
      if (link.drop(m)) return false;
      const parsed = parse(m);
      if (!parsed.ok || parsed.msg.t !== 'copy') throw new Error('Rejected packet');
      (to === 'p_a' ? alice : bob).receive(parsed.msg);
      return true;
    },
    changed: () => {},
    save,
  };
  const alice = new Copies('p_a', a, io);
  const bob = new Copies('p_b', b, io);
  return { alice, bob, a, b, io, link, packets, save };
}

const settle = () => new Promise(resolve => setTimeout(resolve, 10));
afterEach(() => vi.restoreAllMocks());

describe('direct copies', () => {
  it('lets a recipient approve a single download before requesting any bytes in Save data', async () => {
    const { alice, bob, io, packets, save } = pair();
    Object.assign(io, { saveData: () => true });
    await alice.enqueue('travel.md', new Blob(['one']), ['p_b']);
    await settle();
    expect(packets.map(m => m.op)).toEqual(['offer']);
    const [offer] = bob.paused;
    expect(offer.bytes).toBe(3);
    bob.approve(offer.from, offer.id);
    await settle();
    expect(save).toHaveBeenCalledOnce();
    expect(alice.pending).toHaveLength(0);
  });

  it('only resumes at the missing chunk after congestion', async () => {
    const { alice, link, save, packets } = pair();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(100);
    const text = 'λ'.repeat(16_000);
    link.drop = m => m.op === 'part' && m.i === 1;
    await alice.enqueue('rules.md', new Blob([text]), ['p_b']);
    await settle();
    expect(save).not.toHaveBeenCalled();
    alice.tick();
    expect(packets).toHaveLength(5);
    link.drop = () => false;
    clock.mockReturnValue(9000);
    alice.tick();
    await settle();
    expect(packets.flatMap(m => m.op === 'part' ? [m.i] : [])).toEqual([0, 1, 1, 2]);
    expect(await save.mock.calls[0][1].text()).toBe(text);
    expect(alice.pending).toEqual([]);
  });

  it('survives sender reload, offline time and a lost acknowledgement', async () => {
    const { alice, a, link, io, save, packets } = pair();
    link.online = false;
    await alice.enqueue('letter.md', new Blob(['hello']), ['p_b']);
    expect(packets).toEqual([]);
    alice.stop();
    link.online = true;
    link.drop = m => m.op === 'ack';
    const restarted = new Copies('p_a', a, io);
    const previous = io.send;
    io.send = (to, m) => {
      if (to !== 'p_a' || link.drop(m)) return previous(to, m);
      restarted.receive(m);
      return true;
    };
    await restarted.start();
    await settle();
    expect(restarted.pending).toHaveLength(1);
    expect(save).toHaveBeenCalledOnce();
    link.drop = () => false;
    link.online = false;
    restarted.tick();
    link.online = true;
    restarted.tick();
    await settle();
    expect(save).toHaveBeenCalledOnce();
    expect(restarted.pending).toEqual([]);
    expect(packets.filter(m => m.op === 'part')).toHaveLength(1);
  });

  it('acks only after saving and confirming, and retries a failed receipt without saving twice', async () => {
    const { alice, bob, b, save } = pair();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(100);
    vi.spyOn(b, 'confirm').mockRejectedValueOnce(new Error('disk full'));
    await alice.enqueue('blank.md', new Blob(), ['p_b']);
    await settle();
    expect(alice.pending).toHaveLength(1);
    expect(bob.error).toBe('disk full');
    expect(alice.waiting.get(alice.pending[0].id)).toBe('save');
    clock.mockReturnValue(9000);
    alice.tick();
    await settle();
    expect(save).toHaveBeenCalledOnce();
    expect(alice.pending).toEqual([]);
    expect(bob.error).toBe('');
  });

  it('ignores requests and acknowledgements from a different seat and honours cancellation', async () => {
    const { alice, packets, link } = pair();
    link.ready = false;
    await alice.enqueue('secret.md', new Blob(['hello']), ['p_b']);
    const { id } = alice.pending[0];
    expect(alice.waiting.get(id)).toBe('setup');
    const get = make<CopyMsg>('p_c', { t: 'copy', op: 'get', id, i: 0 });
    alice.receive(get);
    alice.receive(make<CopyMsg>('p_c', { t: 'copy', op: 'ack', id }));
    await settle();
    expect(alice.pending).toHaveLength(1);
    await alice.cancel(id);
    expect(alice.waiting.size).toBe(0);
    alice.receive({ ...get, from: 'p_b' });
    await settle();
    expect(packets.map(m => m.op)).toEqual(['offer', 'wait']);
    expect(alice.pending).toEqual([]);
  });

  it('rejects invalid names, lengths and packet shapes', () => {
    const base = make<CopyMsg>('p_b', { t: 'copy', id: 'a'.repeat(20), op: 'ack' });
    for (const fields of [
      { id: '' }, { op: 'offer', bytes: 3, name: '../map.pdf' },
      { op: 'offer', bytes: 200_001, name: 'note.md' }, { op: 'get', i: -1 },
      { op: 'part', i: 0, data: '!!!!' }, { op: 'part', i: 0, data: 'a'.repeat(PART_CHARS + 4) },
    ]) expect(parse({ ...base, ...fields }).ok).toBe(false);
  });
});
