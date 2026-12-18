import { describe, expect, it } from 'vitest';
import { cameraCap, capFor, RECORDING_CAP, screenCap } from './quality';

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
