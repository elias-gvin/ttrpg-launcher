// How much video each page sends to each viewer (DEV-PLAN, Night plan N1 and N2).
//
// Why caps per viewer: the room is a mesh, every person uploads one copy of their camera
// per viewer, so upload is what runs out first. All values are caps, never floors:
// browsers give no reliable floor. Pure functions, so they are unit-tested.

/** Room video quality, a setting of the game that only the GM changes. */
export type Quality = 'auto' | 'low' | 'balanced' | 'high';
export const QUALITIES: { id: Quality; label: string }[] = [
  { id: 'auto', label: 'Auto' },
  { id: 'low', label: 'Low' },
  { id: 'balanced', label: 'Balanced' },
  { id: 'high', label: 'High' },
];
export const isQuality = (v: unknown): v is Quality => v === 'auto' || v === 'low' || v === 'balanced' || v === 'high';

export interface Cap {
  kbps: number;
  /**
   * Frames per second at most. Always set: with "no limit" the browser may report a
   * value of its own, and the cap would be set again and again.
   */
  fps: number;
}

/** Cameras and screens rarely send more; a cap here costs nothing and keeps the check exact. */
const FPS = 30;

/** Auto: an upload budget shared by the viewers, within these bounds. */
const AUTO_BUDGET = 2500;
const AUTO_MIN = 250;
const AUTO_MAX = 800;

/** A camera, to one viewer, with this many viewers in all (recording pages not counted). */
export function cameraCap(q: Quality, viewers: number): Cap {
  switch (q) {
    case 'low': return { kbps: 250, fps: 15 };
    case 'balanced': return { kbps: 500, fps: FPS };
    case 'high': return { kbps: 1000, fps: FPS };
    default: return { kbps: Math.round(Math.min(AUTO_MAX, Math.max(AUTO_MIN, AUTO_BUDGET / Math.max(1, viewers)))), fps: FPS };
  }
}

/** The shared screen, to one viewer. Text must stay readable, so it gets more than a face. */
export function screenCap(q: Quality): Cap {
  switch (q) {
    case 'low': return { kbps: 1000, fps: FPS };
    case 'high': return { kbps: 2500, fps: FPS };
    default: return { kbps: 1500, fps: FPS };
  }
}

/** A recording page gets this for every source, whatever the room quality (decided 2026-12-17). */
export const RECORDING_CAP: Cap = { kbps: 2500, fps: FPS };

/** What one connection gets. */
export function capFor(kind: 'camera' | 'screen', q: Quality, viewers: number, recorder: boolean): Cap {
  if (recorder) return RECORDING_CAP;
  return kind === 'camera' ? cameraCap(q, viewers) : screenCap(q);
}
