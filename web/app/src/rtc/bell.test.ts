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
    expect(await playBell('spk-1')).toBe(true);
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
    await expect(playBell()).resolves.toBe(false);
  });

  it('a sound engine that never starts (a reload, no click yet) does not hang the ring: no sound, false', async () => {
    vi.resetModules();
    vi.useFakeTimers();
    let notes = 0;
    vi.stubGlobal('AudioContext', class extends FakeCtx {
      resume() { return new Promise<void>(() => undefined); }
      createOscillator() { notes++; return super.createOscillator(); }
    });
    const { playBell, RESUME_WAIT_MS } = await import('./bell');
    const p = playBell();
    await vi.advanceTimersByTimeAsync(RESUME_WAIT_MS + 10);
    await expect(p).resolves.toBe(false);
    expect(notes).toBe(0);
    vi.useRealTimers();
  });

  it('speakers that could not be set are tried again on the next ring', async () => {
    vi.resetModules();
    const tries: string[] = [];
    let fail = true;
    vi.stubGlobal('AudioContext', class extends FakeCtx {
      state = 'running';
      async setSinkId(id: string) { tries.push(id); if (fail) throw new Error('not allowed'); }
    });
    const { playBell } = await import('./bell');
    expect(await playBell('spk-2')).toBe(true);
    fail = false;
    await playBell('spk-2');
    await playBell('spk-2');
    expect(tries).toEqual(['spk-2', 'spk-2']);
  });
});
