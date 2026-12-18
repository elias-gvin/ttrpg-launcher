// The bell (N5) with a pretend sound engine: two notes, on the chosen speakers, never an error.

import { afterEach, describe, expect, it, vi } from 'vitest';

const made: { started: number[]; hz: number[]; sinks: string[]; resumed: number } = { started: [], hz: [], sinks: [], resumed: 0 };
class FakeCtx {
  state = 'suspended';
  currentTime = 10;
  destination = {};
  async setSinkId(id: string) { made.sinks.push(id); }
  async resume() { made.resumed++; this.state = 'running'; }
  createGain() {
    const param = { value: 1, setValueAtTime() {}, exponentialRampToValueAtTime() {} };
    return { gain: param, connect: (x: unknown) => x };
  }
  createOscillator() {
    const o = { type: '', frequency: { value: 0 }, connect: (x: unknown) => x, start: (t: number) => { made.started.push(t); made.hz.push(o.frequency.value); }, stop() {} };
    return o;
  }
}

afterEach(() => vi.unstubAllGlobals());

describe('the bell', () => {
  it('strikes two notes, the second later and lower, on the chosen speakers', async () => {
    vi.stubGlobal('AudioContext', FakeCtx);
    const { playBell, BELL_NOTES } = await import('./bell');
    expect(BELL_NOTES).toHaveLength(2);
    expect(BELL_NOTES[1].hz).toBeLessThan(BELL_NOTES[0].hz);
    await playBell('spk-1');
    expect(made.sinks).toEqual(['spk-1']);
    expect(made.resumed).toBe(1);
    // A tone and an overtone per note.
    expect(made.hz.length).toBe(4);
    expect(Math.min(...made.started)).toBeGreaterThan(10);
    await playBell('spk-1');
    // The same speakers are not set again.
    expect(made.sinks).toEqual(['spk-1']);
  });

  it('a page without a sound engine stays quiet instead of failing', async () => {
    vi.resetModules();
    vi.stubGlobal('AudioContext', class { constructor() { throw new Error('no audio'); } });
    const { playBell } = await import('./bell');
    await expect(playBell()).resolves.toBeUndefined();
  });
});
