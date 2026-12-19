import { describe, expect, it } from 'vitest';
import { resumable, STALE_MS } from './gmLive';

describe('the remembered GM session', () => {
  const now = 1_800_000_000_000;
  it('is resumed while its tab was alive recently', () => {
    expect(resumable({ gameId: 'g', startedAt: now - 10 * STALE_MS, view: 'table', aliveAt: now - 60_000 }, now)?.gameId).toBe('g');
  });
  it('is not resumed when nobody kept it alive for hours', () => {
    expect(resumable({ gameId: 'g', startedAt: now - STALE_MS - 1, view: 'table', aliveAt: now - STALE_MS - 1 }, now)).toBeNull();
  });
  it('a record from before the sign of life counts from its start', () => {
    expect(resumable({ gameId: 'g', startedAt: now - 1000, view: 'table' }, now)?.startedAt).toBe(now - 1000);
    expect(resumable({ gameId: 'g', startedAt: now - STALE_MS - 1, view: 'table' }, now)).toBeNull();
  });
  it('anything else is not a session', () => {
    for (const v of [null, 'x', {}, { gameId: 1, startedAt: 1 }, { gameId: 'g' }]) expect(resumable(v, now)).toBeNull();
  });
});
