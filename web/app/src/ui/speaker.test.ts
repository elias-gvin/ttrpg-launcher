import { describe, expect, it } from 'vitest';
import { nextSpeaker, NO_SPEAKER, PAUSE_MS, SWITCH_MS, type SpeakerState } from './speaker';

/** Feeds the steps in order and returns the big person after each. */
function run(others: string[], steps: [number, string[]][], first?: string): (string | null)[] {
  let s: SpeakerState = NO_SPEAKER;
  return steps.map(([now, speaking]) => (s = nextSpeaker(s, { others, speaking: new Set(speaking), first, now })).big);
}

describe('"Speaker big": who is big (N6)', () => {
  it('starts with the GM, or with the first person when the GM is not among the others', () => {
    expect(run(['gm', 'ann', 'bob'], [[0, []]], 'gm')).toEqual(['gm']);
    expect(run(['ann', 'bob'], [[0, []]], 'gm')).toEqual(['ann']);
    expect(run([], [[0, ['me']]], 'gm')).toEqual([null]);
  });

  it('switches only after someone else spoke for about a second and a half', () => {
    const big = run(['gm', 'ann', 'bob'], [
      [0, []],
      [100, ['ann']],
      [1000, ['ann']],
      [100 + SWITCH_MS - 1, ['ann']],
      [100 + SWITCH_MS, ['ann']],
    ], 'gm');
    expect(big).toEqual(['gm', 'gm', 'gm', 'gm', 'ann']);
  });

  it('a cough does not switch, and short pauses between phrases do not start the count again', () => {
    // A cough, then silence: nothing.
    expect(run(['gm', 'ann'], [[0, []], [100, ['ann']], [600, []], [600 + PAUSE_MS + 1, []], [10_000, []]], 'gm')).toEqual(['gm', 'gm', 'gm', 'gm', 'gm']);
    // One-second phrases with 0.8 s pauses (measured 2026-12-19: this never switched before).
    const big = run(['gm', 'ann'], [
      [0, []],
      [100, ['ann']],
      [1100, []],
      [1900, ['ann']],
      [1900 + SWITCH_MS - 1000 - 1, ['ann']],
      [1900 + SWITCH_MS - 1000, ['ann']],
    ], 'gm');
    expect(big).toEqual(['gm', 'gm', 'gm', 'gm', 'gm', 'ann']);
  });

  it('a pause longer than PAUSE_MS, or someone else talking in it, starts the count again', () => {
    const long = run(['gm', 'ann'], [
      [0, []],
      [100, ['ann']],
      [1100, []],
      [1100 + PAUSE_MS + 1, ['ann']],
      [1100 + PAUSE_MS + 1 + 600, ['ann']],
      [1100 + PAUSE_MS + 1 + SWITCH_MS, ['ann']],
    ], 'gm');
    expect(long).toEqual(['gm', 'gm', 'gm', 'gm', 'gm', 'ann']);
    const other = run(['gm', 'ann', 'bob'], [
      [0, []],
      [100, ['ann']],
      [1100, []],
      [1200, ['bob']],
      [1300, ['ann']],
      [1300 + 600, ['ann']],
      [1300 + SWITCH_MS, ['ann']],
    ], 'gm');
    expect(other).toEqual(['gm', 'gm', 'gm', 'gm', 'gm', 'gm', 'ann']);
  });

  it('while nobody talks the last speaker stays big', () => {
    const big = run(['gm', 'ann'], [[0, []], [100, ['ann']], [100 + SWITCH_MS, ['ann']], [5000, []], [60_000, []]], 'gm');
    expect(big).toEqual(['gm', 'gm', 'ann', 'ann', 'ann']);
  });

  it('never makes this page\'s own person big, and keeps the last other speaker while only they talk', () => {
    const big = run(['gm', 'ann'], [
      [0, ['me']],
      [5000, ['me']],
      [5100, ['ann']],
      [5100 + SWITCH_MS, ['ann']],
      [9000, ['me']],
      [20000, ['me']],
    ], 'gm');
    expect(big).toEqual(['gm', 'gm', 'gm', 'ann', 'ann', 'ann']);
  });

  it('stays while the big person still talks, even when someone else talks too', () => {
    const big = run(['gm', 'ann'], [
      [0, ['gm']],
      [100, ['gm', 'ann']],
      [100 + SWITCH_MS * 3, ['gm', 'ann']],
    ], 'gm');
    expect(big).toEqual(['gm', 'gm', 'gm']);
  });

  it('the first one who keeps talking wins when two start', () => {
    const big = run(['gm', 'ann', 'bob'], [
      [0, []],
      [100, ['bob']],
      [300, ['ann', 'bob']],
      [100 + SWITCH_MS, ['ann', 'bob']],
    ], 'gm');
    expect(big).toEqual(['gm', 'gm', 'gm', 'bob']);
  });

  it('when the big person leaves, the GM (or the first person) is big again at once', () => {
    let s: SpeakerState = { ...NO_SPEAKER, big: 'ann' };
    s = nextSpeaker(s, { others: ['gm', 'bob'], speaking: new Set(), first: 'gm', now: 0 });
    expect(s.big).toBe('gm');
    s = nextSpeaker({ ...NO_SPEAKER, big: 'ann' }, { others: ['bob'], speaking: new Set(), first: 'gm', now: 0 });
    expect(s.big).toBe('bob');
  });
});
