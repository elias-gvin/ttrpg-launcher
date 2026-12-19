import { describe, expect, it, vi } from 'vitest';
import { forgetLive, readLive, resumable, STALE_MS, writeLive } from './gmLive';

describe('the remembered GM session', () => {
  const now = 1_800_000_000_000;
  it('is resumed while its tab was alive recently', () => {
    expect(resumable({ gameId: 'g', startedAt: now - 10 * STALE_MS, view: 'table', aliveAt: now - 60_000 }, now)?.gameId).toBe('g');
  });
  it('is not resumed at the GM absence cutoff', () => {
    expect(resumable({ gameId: 'g', startedAt: now - STALE_MS - 1, view: 'table', aliveAt: now - STALE_MS }, now)).toBeNull();
  });
  it('preserves the last heartbeat for a check with remaining players after two minutes', () => {
    const record = { gameId: 'g', startedAt: now - 900_000, view: 'table', aliveAt: now - 120_000 };
    expect(resumable(record, now)).toEqual(record);
  });
  it('recognises an idle table only with a fresh heartbeat', () => {
    const idle = { gameId: 'g', startedAt: null, view: 'table' };
    expect(resumable(idle, now)).toBeNull();
    expect(resumable({ ...idle, aliveAt: now }, now)?.startedAt).toBeNull();
  });
  it('rejoins idle on reload, but a fresh tab needs an explicit takeover until Start', () => {
    const storage = () => {
      const items = new Map<string, string>();
      return { getItem: items.get.bind(items), setItem: items.set.bind(items), removeItem: items.delete.bind(items) };
    };
    vi.stubGlobal('localStorage', storage());
    vi.stubGlobal('sessionStorage', storage());
    try {
      writeLive({ gameId: 'g', startedAt: null, view: 'table' });
      expect(readLive()?.startedAt).toBeNull();
      vi.stubGlobal('sessionStorage', storage());
      expect(readLive()).toBeNull();
      expect(readLive(true)?.gameId).toBe('g');
      writeLive({ gameId: 'g', startedAt: now, view: 'table' });
      vi.stubGlobal('sessionStorage', storage());
      expect(readLive()?.startedAt).toBe(now);
      forgetLive();
      expect(readLive()).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it('a record from before the sign of life counts from its start', () => {
    expect(resumable({ gameId: 'g', startedAt: now - 1000, view: 'table' }, now)?.startedAt).toBe(now - 1000);
    expect(resumable({ gameId: 'g', startedAt: now - STALE_MS - 1, view: 'table' }, now)).toBeNull();
  });
  it('anything else is not a session', () => {
    for (const v of [null, 'x', {}, { gameId: 1, startedAt: 1 }, { gameId: 'g' }]) expect(resumable(v, now)).toBeNull();
  });
});
