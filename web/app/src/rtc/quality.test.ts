import { describe, expect, it } from 'vitest';
import { BIG_HOLD_MS, cameraCap, capFor, drawnBig, RECORDING_CAP, screenCap, shouldTell } from './quality';

describe('room video quality (N1)', () => {
  it('fixed choices give fixed caps per viewer; Low also lowers the frame rate', () => {
    expect(cameraCap('low', 3)).toEqual({ kbps: 250, fps: 15 });
    expect(cameraCap('balanced', 3).kbps).toBe(500);
    expect(cameraCap('high', 9).kbps).toBe(1000);
  });
  it('Auto shares an upload budget by the number of viewers, between 250 and 800', () => {
    expect(cameraCap('auto', 0).kbps).toBe(800);
    expect(cameraCap('auto', 1).kbps).toBe(800);
    expect(cameraCap('auto', 3).kbps).toBe(800);
    expect(cameraCap('auto', 4).kbps).toBe(625);
    expect(cameraCap('auto', 5).kbps).toBe(500);
    expect(cameraCap('auto', 20).kbps).toBe(250);
  });
  it('the shared screen has its own caps, and a recording page always gets 2500', () => {
    expect([screenCap('low'), screenCap('balanced'), screenCap('high'), screenCap('auto')].map((c) => c.kbps)).toEqual([1000, 1500, 2500, 1500]);
    expect(capFor('camera', 'low', 6, true)).toBe(RECORDING_CAP);
    expect(capFor('screen', 'low', 6, true).kbps).toBe(2500);
    expect(capFor('camera', 'low', 6, false).kbps).toBe(250);
  });
});

describe('a camera drawn big keeps its full picture size (2026-12-19)', () => {
  const keeps = (q: Parameters<typeof capFor>[1], viewers: number, rec = false) => !!capFor('camera', q, viewers, rec, true).keepSize;
  it('for that viewer only, and never for a small tile', () => {
    expect(capFor('camera', 'high', 2, false, false).keepSize).toBeUndefined();
    expect(keeps('high', 2)).toBe(true);
  });
  it('High always; Auto up to 3 viewers (4 people); Balanced and Low never; a recording page always', () => {
    expect(keeps('high', 9)).toBe(true);
    expect(keeps('balanced', 1)).toBe(false);
    expect([1, 2, 3, 4, 5, 6, 8].map((n) => keeps('auto', n))).toEqual([true, true, true, false, false, false, false]);
    expect(keeps('low', 1)).toBe(false);
    expect(keeps('low', 6, true)).toBe(true);
  });
  it('the bitrate stays what the quality gives: no extra upload for a big tile', () => {
    for (const q of ['auto', 'low', 'balanced', 'high'] as const) {
      for (const n of [1, 3, 6]) expect(capFor('camera', q, n, false, true).kbps).toBe(capFor('camera', q, n, false, false).kbps);
    }
  });
  it('the shared screen is left alone', () => {
    expect(capFor('screen', 'high', 2, false, true).keepSize).toBeUndefined();
  });
  it('a tile counts as big from 640 px wide, and is told only once it stayed so for a while', () => {
    expect(drawnBig(639)).toBe(false);
    expect(drawnBig(640)).toBe(true);
    expect(shouldTell(false, true, 1000, 1000 + BIG_HOLD_MS - 1)).toBe(false);
    expect(shouldTell(false, true, 1000, 1000 + BIG_HOLD_MS)).toBe(true);
    expect(shouldTell(true, true, 0, 99_999)).toBe(false);
    expect(shouldTell(true, false, 1000, 1000 + BIG_HOLD_MS)).toBe(true);
  });
});
