import { afterEach, expect, it, vi } from 'vitest';
import { BoardSaves } from './boardSaves';

vi.mock('./localData', () => ({
  LocalData: class extends Map {
    constructor() { super(); }
    async get(key: string) { return super.get(key); }
    async put(key: string, value: string) { this.set(key, value); }
    async remove(key: string) { this.delete(key); }
  },
}));

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it('checkpoints during continuous edits and clears the draft only after the write succeeds', async () => {
  vi.useFakeTimers();
  const write = vi.fn(async (_: string): Promise<void> => { throw new Error('disk full'); });
  const saves = new BoardSaves('game', write);
  for (let i = 0; i < 10; i++) {
    saves.change(() => String(i));
    await vi.advanceTimersByTimeAsync(500);
  }
  expect(write).toHaveBeenCalledWith('9');
  expect(saves.dirty).toBe(true);
  expect(await saves.recover('old')).toBe('9');
  write.mockResolvedValue(undefined);
  await saves.flush();
  expect(saves.dirty).toBe(false);
  expect(await saves.recover('old')).toBeUndefined();
});

it('keeps an edit made during a slow write and takes the newest snapshot on immediate reload', async () => {
  const local = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    setItem: (k: string, v: string) => local.set(k, v),
    getItem: (k: string) => local.get(k), removeItem: (k: string) => local.delete(k),
  });
  let resolve!: () => void;
  const promise = new Promise<void>(done => { resolve = done; });
  const write = vi.fn(() => promise);
  const saves = new BoardSaves('game', write);
  saves.change(() => 'one');
  const flush = saves.flush();
  await vi.waitFor(() => expect(write).toHaveBeenCalled());
  saves.change(() => 'two');
  saves.checkpoint();
  resolve();
  await flush;
  expect(saves.dirty).toBe(true);
  expect(await new BoardSaves('game', write).recover('edited on disk')).toBe('two');
  expect(await new BoardSaves('other', write).recover(null)).toBeUndefined();
  await saves.flush();
  expect(write).toHaveBeenLastCalledWith('two');
  expect(saves.dirty).toBe(false);
  expect(local.size).toBe(0);
});
