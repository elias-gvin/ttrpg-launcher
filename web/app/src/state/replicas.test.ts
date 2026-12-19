import { expect, it, vi } from 'vitest';
import { Replicas, validSync, type SyncBody } from './replicas';
import { digest, Transfers, type Block } from './transfer';

vi.mock('./localData', () => ({
  LocalData: class extends Map {
    constructor() { super(); }
    put(key: string, value: string) { this.set(key, value); }
  },
}));

const file = { name: 'Notes.md', at: 1, bytes: 3, hash: '0'.repeat(64) };
it('rejects invalid inventories, non-personal files and oversized metadata', () => {
  for (const f of [{ ...file, name: '../Notes.md' }, { ...file, name: 'settings.json' },
    { ...file, bytes: 20_000_000 }, { ...file, prop: 'extra' }, { ...file, hash: 'invalid' }]) {
    expect(validSync({ op: 'index', files: [f] })).toBe(false);
  }
  expect(validSync({ op: 'index', files: Array(101).fill(file) })).toBe(false);
});

it('a new device pauses for Save data and never overwrites a different replica', async () => {
  const sent: SyncBody[] = [];
  const sync = new Replicas('new', true, {
    peers: () => ['bob'], ready: () => true, savingData: () => true,
    send: (_, msg) => !!sent.push(msg), changed() {},
    list: async () => [file], read: async () => new Blob(['new']), save: async () => 'copy.md',
  });
  sync.set('host', true);
  sync.set('mine', true);
  expect(sync.flags.host).toBe(false);
  expect(sent).toEqual([]);
  sync.retry();
  await vi.waitFor(() => expect(sent).toHaveLength(1));
  sync.receive('bob', { op: 'index', files: [file] });
  await vi.waitFor(() => expect(sync.status).toContain('Different copies'));
  expect(sync.available[0].conflict).toBe(true);
  expect(sent).toEqual([{ op: 'probe' }]);
  sync.tick(Date.now() + 61_000);
  expect(sync.paused).toBe(true);
});

it('retries missing blocks, ignores other peers and rejects byte corruption', async () => {
  const sent: Block[] = [];
  const t = new Transfers((_, msg) => !!sent.push(msg));
  const pending = t.fetch('bob', 'id', 3, await digest(new Blob(['new'])));
  const wrong = { op: 'data', token: 'id', i: 0, data: btoa('old') } as const;
  await t.receive('ann', wrong);
  t.tick(Date.now() + 5000);
  expect(sent).toHaveLength(2);
  expect(sent[1]).toEqual(sent[0]);
  await t.receive('bob', wrong);
  await expect(pending).rejects.toThrow(/did not match/);
});
