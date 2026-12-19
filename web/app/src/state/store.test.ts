import { describe, expect, it } from 'vitest';
import { parseJsonFile, Store } from './store';

describe('parseJsonFile', () => {
  it('reads empty or whitespace-only text as not there yet', () => {
    expect(parseJsonFile('')).toBeNull();
    expect(parseJsonFile('  \n\t ')).toBeNull();
  });

  it('parses a normal object', () => {
    expect(parseJsonFile<{ a: number }>('{"a": 1}')).toEqual({ a: 1 });
  });

  it('throws on damaged text', () => {
    expect(() => parseJsonFile('{"a":')).toThrow();
  });
});

/** Fake the folder boundary only. Store still uses its real serialized write queue. */
function testStore(getFileHandle: (name: string) => Promise<unknown>): Store {
  const dir = { getDirectoryHandle: async () => dir, getFileHandle };
  return Reflect.construct(Store, [dir, { formatVersion: 1 }, false]);
}

describe('storage failures', () => {
  it('only treats a missing board entry as an empty board', async () => {
    const missing = new DOMException('missing', 'NotFoundError');
    const denied = new DOMException('denied', 'NotAllowedError');
    await expect(testStore(async () => { throw missing; }).loadBoard('g')).resolves.toBeNull();
    await expect(testStore(async () => { throw denied; }).loadBoard('g')).rejects.toBe(denied);
    const stale = testStore(async () => ({ getFile: async () => { throw missing; } }));
    await expect(stale.loadBoard('g')).rejects.toBe(missing);
  });

  it('retries failed log lines before newer lines, once, including concurrent flushes', async () => {
    let failures = 2;
    let disk = '';
    const store = testStore(async () => ({
      getFile: async () => ({ size: disk.length }),
      createWritable: async () => ({
        write: async ({ data }: { data: string }) => {
          if (failures-- > 0) throw new Error('disk full');
          disk += data;
        },
        close: async () => undefined,
      }),
    }));
    const counts: number[] = [];
    const stop = store.subscribeLogErrors(() => counts.push(store.unsavedEvents));
    store.log('g', 'run.jsonl', { type: 'start' });
    const first = store.flushLogs();
    store.log('g', 'run.jsonl', { type: 'end' });
    await Promise.all([first, store.flushLogs()]);
    expect(store.unsavedEvents).toBe(2);
    await store.flushLogs();
    await store.flushLogs();
    stop();
    expect(counts).toEqual([1, 2, 0]);
    expect(disk.trim().split('\n').map(line => JSON.parse(line).type)).toEqual(['start', 'end']);
  });
});
