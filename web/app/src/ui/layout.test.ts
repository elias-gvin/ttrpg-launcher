import { describe, expect, it } from 'vitest';
import { fitGrid, GAP, plan } from './layout';

const fits = (n: number, W: number, H: number) => {
  const f = fitGrid(n, W, H);
  expect(f.cols * f.rows).toBeGreaterThanOrEqual(n);
  expect(f.cols * f.w + GAP * (f.cols - 1)).toBeLessThanOrEqual(W);
  expect(f.rows * f.h + GAP * (f.rows - 1)).toBeLessThanOrEqual(H);
  return f;
};

describe('fitGrid', () => {
  it('keeps every tile inside the box, for any head count and window shape', () => {
    for (let n = 1; n <= 12; n++) for (const [W, H] of [[1600, 800], [900, 700], [400, 900], [300, 200], [2000, 300]]) fits(n, W, H);
  });
  it('uses one row in a wide box and one column in a tall one', () => {
    expect(fitGrid(3, 2000, 300).cols).toBe(3);
    expect(fitGrid(3, 300, 2000).cols).toBe(1);
  });
  it('gives a single person the whole box', () => {
    const f = fitGrid(1, 1600, 900);
    expect(f.w).toBe(1600);
    expect(f.h).toBe(900);
  });
  it('makes tiles smaller when the box gets narrower (the chat was dragged wider)', () => {
    expect(fitGrid(4, 700, 800).w).toBeLessThan(fitGrid(4, 1200, 800).w);
  });
  it('survives an empty box', () => {
    expect(fitGrid(4, 0, 0).w).toBe(0);
    expect(fitGrid(0, 800, 600).w).toBe(0);
  });
});

describe('plan', () => {
  it('is a grid when nothing is shared, whatever the setting', () => {
    for (const pref of ['auto', 'side', 'top', 'grid'] as const) expect(plan(pref, false, 4, 1200, 700).mode).toBe('grid');
  });
  it('auto puts the faces at the side in a wide window and on top in a tall one', () => {
    expect(plan('auto', true, 4, 1600, 700).mode).toBe('side');
    expect(plan('auto', true, 4, 700, 1000).mode).toBe('top');
  });
  it('keeps the share and the strip inside the stage', () => {
    for (const [W, H] of [[1600, 700], [700, 1000], [1000, 600], [500, 400]]) {
      for (const pref of ['auto', 'side', 'top'] as const) {
        const p = plan(pref, true, 5, W, H);
        const share = p.share!;
        if (p.mode === 'side') expect(share.w + GAP + p.faces.w).toBeLessThanOrEqual(W);
        else expect(share.h + GAP + p.faces.h).toBeLessThanOrEqual(H);
        expect(share.w).toBeLessThanOrEqual(W);
        expect(share.h).toBeLessThanOrEqual(H);
        expect(share.w).toBeGreaterThan(0);
      }
    }
  });
  it('gives the share most of the room', () => {
    const p = plan('auto', true, 4, 1600, 800);
    expect(p.share!.w * p.share!.h).toBeGreaterThan(0.6 * 1600 * 800);
  });
  it('follows a forced choice', () => {
    expect(plan('top', true, 4, 1600, 700).mode).toBe('top');
    expect(plan('side', true, 4, 700, 1000).mode).toBe('side');
  });
  it('in grid mode the share is one more tile', () => {
    const p = plan('grid', true, 3, 1200, 700);
    expect(p.mode).toBe('grid');
    expect(p.share).toBeUndefined();
    expect(p.tile.cols * p.tile.rows).toBeGreaterThanOrEqual(4);
  });
  it('with nobody else at the table the share fills the stage', () => {
    const p = plan('auto', true, 0, 1600, 900);
    expect(p.share).toEqual({ w: 1600, h: 900 });
  });
});
