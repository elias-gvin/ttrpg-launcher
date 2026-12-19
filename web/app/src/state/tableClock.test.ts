import { afterEach, expect, it, vi } from 'vitest';
import { TableClock, EMPTY_MS, GM_AWAY_MS } from './tableClock';

afterEach(() => vi.unstubAllGlobals());

it('times out only after two uninterrupted minutes without regulars or the GM', () => {
  const clock = new TableClock();
  clock.begin(1, 1);
  expect(clock.observe(100, false, false)).toBe('active');
  expect(clock.observe(100 + EMPTY_MS - 1, false, true)).toBe('active');
  expect(clock.observe(200_000, false, false)).toBe('active');
  expect(clock.observe(200_000 + EMPTY_MS - 1, false, false)).toBe('active');
  expect(clock.observe(200_000 + EMPTY_MS, false, false)).toBe('end');
});

it('returning regulars do not reset the GM absence timer', () => {
  const clock = new TableClock();
  clock.begin(1, 1);
  expect(clock.observe(1 + GM_AWAY_MS - 300_000, false, true)).toBe('warn');
  expect(clock.observe(1 + GM_AWAY_MS, false, true)).toBe('end');
  expect(clock.observe(1 + GM_AWAY_MS, true, true)).toBe('active');
});

it('distinguishes a brief reload from an old record and remembers explicit closure', () => {
  const rows = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: rows.get.bind(rows), setItem: rows.set.bind(rows) });
  const now = Date.now();
  const clock = new TableClock('seat');
  clock.begin(now, now);
  clock.remember(now, true);
  const recent = new TableClock('seat');
  recent.recover(now + EMPTY_MS - 1);
  expect(recent.startedAt).toBe(now);
  const stale = new TableClock('seat');
  stale.recover(now + EMPTY_MS);
  expect(stale.startedAt).toBeNull();
  clock.finish(now + 100);
  stale.recover(now + EMPTY_MS);
  expect(stale.closed).toBe(now);
  expect(stale.period).toBe(-now);
});
