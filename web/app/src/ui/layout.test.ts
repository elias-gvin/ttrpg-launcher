import { describe, expect, it } from 'vitest';
import { FILL, fillGrid, fitGrid, GAP, GRID_SHARE_SPAN, MIN_SHARE_PART, phonePlan, place, plan, type LayoutPref, type Rect } from './layout';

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
  it('follows a forced choice where it leaves the share at least half the stage', () => {
    expect(plan('top', true, 4, 1600, 700).mode).toBe('top');
    expect(plan('side', true, 4, 1000, 700).mode).toBe('side');
    expect(plan('side', true, 4, 1200, 800).mode).toBe('side');
  });
  it('a side strip in a stage too narrow for it goes on top, and a top strip in one too low goes to the side (2026-12-19)', () => {
    // The measured case: a 508 px wide stage left the screen 348 px wide at the side.
    const narrow = plan('side', true, 7, 508, 780);
    expect(narrow.mode).toBe('top');
    expect(narrow.share!.w).toBe(508);
    expect(plan('side', true, 4, 700, 1000).mode).toBe('top');
    expect(plan('top', true, 4, 1900, 420).mode).toBe('side');
  });
  it('in grid mode the share takes a double cell, the faces around it (2026-12-19)', () => {
    const p = plan('grid', true, 3, 1200, 700);
    expect(p.mode).toBe('grid');
    expect(p.share).toBeUndefined();
    expect(p.span).toBe(GRID_SHARE_SPAN);
    expect(p.tile.cols * p.tile.rows).toBeGreaterThanOrEqual(3 + GRID_SHARE_SPAN ** 2);
    const at = place(p, 3, 1200, 700);
    expect(at.big!.w).toBe(2 * p.tile.w + GAP);
    expect(at.big!.h).toBe(2 * p.tile.h + GAP);
    // Two to eight people: the share is always twice a face each way, and larger than with one cell.
    for (let n = 2; n <= 8; n++) for (const [W, H] of [[1038, 784], [1440, 800], [700, 900], [1900, 1000]]) {
      const g = plan('grid', true, n, W, H);
      const one = fitGrid(n + 1, W, H);
      expect(`${n} ${W}x${H}: ${2 * g.tile.w + GAP > one.w}`).toBe(`${n} ${W}x${H}: true`);
    }
  });
  it('with nobody else at the table the share fills the stage', () => {
    const p = plan('auto', true, 0, 1600, 900);
    expect(p.share).toEqual({ w: 1600, h: 900 });
  });
});

describe('"Speaker big" (N6)', () => {
  const inside = (r: Rect, W: number, H: number) => {
    expect(r.x).toBeGreaterThanOrEqual(0);
    expect(r.y).toBeGreaterThanOrEqual(0);
    expect(r.x + r.w).toBeLessThanOrEqual(W + 1);
    expect(r.y + r.h).toBeLessThanOrEqual(H + 1);
  };
  const apart = (a: Rect, b: Rect) => a.x + a.w <= b.x + 1 || b.x + b.w <= a.x + 1 || a.y + a.h <= b.y + 1 || b.y + b.h <= a.y + 1;

  it('without a share: one tile big, the others in a strip at the side or on top, like Auto', () => {
    const wide = plan('speaker', false, 4, 1600, 700);
    expect(wide.speaker).toBe(true);
    expect(wide.mode).toBe('side');
    expect(plan('speaker', false, 4, 700, 1000).mode).toBe('top');
    expect(wide.share!.w).toBeGreaterThan(wide.tile.w * 2);
  });

  it('alone it is the grid; with a share and nobody else it is Auto', () => {
    expect(plan('speaker', false, 1, 1600, 700)).toEqual(plan('auto', false, 1, 1600, 700));
    expect(plan('speaker', true, 0, 1600, 700)).toEqual(plan('auto', true, 0, 1600, 700));
  });

  it('with a share: the shared thing and the speaker get two boxes of one size, the rest a strip', () => {
    for (const aspect of [16 / 9, 4 / 3, FILL]) {
      for (const [W, H] of [[1600, 700], [700, 1000], [1000, 600], [500, 400], [1200, 1200]]) {
        for (const n of [1, 2, 4, 7]) {
          const p = plan('speaker', true, n, W, H, aspect);
          expect(p.speaker).toBe(true);
          expect(p.pair).toBeDefined();
          const at = place(p, n - 1, W, H);
          expect(at.tiles).toHaveLength(n - 1);
          expect({ w: at.second!.w, h: at.second!.h }).toEqual({ w: at.big!.w, h: at.big!.h });
          const all = [at.big!, at.second!, ...at.tiles];
          for (const r of all) inside(r, W, H);
          for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) expect(apart(all[i], all[j])).toBe(true);
        }
      }
    }
    // A wide stage puts them side by side, a tall one above each other.
    expect(plan('speaker', true, 4, 1600, 700).pair).toBe('row');
    expect(plan('speaker', true, 4, 700, 1000).pair).toBe('col');
  });

  it('places the big box and every strip tile inside the stage, none overlapping', () => {
    for (const [W, H] of [[1600, 700], [700, 1000], [1000, 600], [500, 400], [1200, 1200]]) {
      for (const n of [2, 3, 5, 8]) {
        const p = plan('speaker', false, n, W, H);
        const at = place(p, n - 1, W, H);
        expect(at.tiles).toHaveLength(n - 1);
        const all = [at.big!, ...at.tiles];
        for (const r of all) inside(r, W, H);
        for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) expect(apart(all[i], all[j])).toBe(true);
      }
    }
  });

  it('places a share and its strip like Auto does, and a plain grid with no big box', () => {
    const p = plan('auto', true, 3, 1600, 700);
    const at = place(p, 3, 1600, 700);
    expect(at.big).toMatchObject(p.share!);
    expect(at.tiles).toHaveLength(3);
    const g = place(plan('speaker', false, 1, 800, 600), 1, 800, 600);
    expect(g.big).toBeUndefined();
    expect(g.tiles[0]).toEqual({ x: 0, y: 75, w: 800, h: 450 });
  });
});

describe('every layout uses the space (2026-12-19, the chat dragged wide)', () => {
  /** The largest empty band allowed along the strip's direction, beyond the one gap between strip and share. */
  const BAND = 2 * GAP;
  const sizes: [number, number][] = [];
  for (let W = 500; W <= 1900; W += 100) for (let H = 400; H <= 1100; H += 100) sizes.push([W, H]);
  const prefs: LayoutPref[] = ['auto', 'side', 'top', 'grid', 'speaker'];
  const overlap = (a: Rect, b: Rect) => !(a.x + a.w <= b.x + 1 || b.x + b.w <= a.x + 1 || a.y + a.h <= b.y + 1 || b.y + b.h <= a.y + 1);

  it('everything inside the stage, nothing overlapping, every face visible', () => {
    let smallest = Infinity;
    for (const [W, H] of sizes) for (let n = 1; n <= 8; n++) for (const share of [false, true]) for (const aspect of [16 / 9, FILL]) for (const pref of prefs) {
      const p = plan(pref, share, n, W, H, aspect);
      const k = p.speaker ? n - 1 : n;
      const at = place(p, p.mode === 'grid' && !p.span ? k + (share && !p.share ? 1 : 0) : k, W, H);
      const all = [...(at.big ? [at.big] : []), ...(at.second ? [at.second] : []), ...at.tiles];
      const where = `${pref} ${share ? 'share' : '-'} ${aspect ? '16:9' : 'board'} n=${n} ${W}x${H}`;
      for (const r of all) expect(`${where} inside: ${r.x >= 0 && r.y >= 0 && r.x + r.w <= W + 1 && r.y + r.h <= H + 1}`).toBe(`${where} inside: true`);
      for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) expect(`${where} overlap ${i} ${j}: ${overlap(all[i], all[j])}`).toBe(`${where} overlap ${i} ${j}: false`);
      for (const r of at.tiles) {
        smallest = Math.min(smallest, r.w);
        expect(`${where} face ${r.w}x${r.h}: ${r.w >= 60 && r.h >= 33}`).toBe(`${where} face ${r.w}x${r.h}: true`);
      }
    }
    expect(smallest).toBeGreaterThanOrEqual(60);
  });

  it('with a share: no empty band along the strip unless nothing could grow, and the share keeps at least half the stage', () => {
    for (const [W, H] of sizes) for (let n = 1; n <= 8; n++) for (const aspect of [16 / 9, FILL]) for (const pref of ['auto', 'side', 'top'] as const) {
      const p = plan(pref, true, n, W, H, aspect);
      const s = p.share!;
      const where = `${pref} ${aspect ? '16:9' : 'board'} n=${n} ${W}x${H} -> ${p.mode} share ${s.w}x${s.h} faces ${p.faces.w}x${p.faces.h} tile ${p.tile.cols}x${p.tile.rows} ${p.tile.w}x${p.tile.h}`;
      const side = p.mode === 'side';
      const band = side ? W - p.faces.w - GAP - s.w : H - p.faces.h - GAP - s.h;
      // Could anything grow? The share at its full size across the strip, and the faces at
      // the full size of the stage across the strip too.
      const shareFull = side ? s.h >= H - 1 : s.w >= W - 1;
      const t = p.tile;
      const facesFull = side ? t.rows * t.h + GAP * (t.rows - 1) >= H - t.rows - 1 : t.cols * t.w + GAP * (t.cols - 1) >= W - t.cols - 1;
      expect(`${where} band ${band}: ${band <= BAND || (shareFull && facesFull)}`).toBe(`${where} band ${band}: true`);
      // At least half the stage across the strip, or the other place is no better.
      const part = side ? s.h / H : s.w / W;
      const other = plan(side ? 'top' : 'side', true, n, W, H, aspect);
      const otherOk = other.mode !== p.mode && (other.mode === 'side' ? other.share!.h / H : other.share!.w / W) >= MIN_SHARE_PART;
      if (pref !== 'auto') expect(`${where} part ${part.toFixed(2)}: ${part >= MIN_SHARE_PART - 0.002 || !otherOk}`).toBe(`${where} part ${part.toFixed(2)}: true`);
    }
  });
});

describe('the phone layout (N13)', () => {
  const inside = (f: { cols: number; rows: number; w: number; h: number }, n: number, W: number, H: number) => {
    expect(f.cols * f.rows).toBeGreaterThanOrEqual(n);
    expect(f.cols * f.w + GAP * (f.cols - 1)).toBeLessThanOrEqual(W);
    expect(f.rows * f.h + GAP * (f.rows - 1)).toBeLessThanOrEqual(H);
  };
  it('fills an upright phone with one or two columns, and a sideways one with one or two rows', () => {
    for (let n = 1; n <= 8; n++) {
      const up = fillGrid(n, 378, 740);
      inside(up, n, 378, 740);
      expect(up.cols).toBeLessThanOrEqual(2);
      const side = fillGrid(n, 830, 290);
      inside(side, n, 830, 290);
      expect(side.rows).toBeLessThanOrEqual(2);
    }
    // Three people upright: one column; four or five: two.
    expect(fillGrid(3, 378, 740).cols).toBe(1);
    expect(fillGrid(4, 378, 740).cols).toBe(2);
    expect(fillGrid(5, 378, 740).cols).toBe(2);
    // The tiles use the whole height (not 16:9).
    const f = fillGrid(2, 378, 740);
    expect(f.rows * f.h + GAP * (f.rows - 1)).toBeGreaterThan(730);
  });
  it('puts a share on top when upright, at the left when sideways, and the faces in what is left', () => {
    const up = phonePlan(true, 4, 378, 740, 16 / 9);
    expect(up.mode).toBe('top');
    expect(up.share!.w).toBe(378);
    expect(up.share!.h + GAP + up.faces.h).toBeLessThanOrEqual(740);
    inside(up.tile, 4, up.faces.w, up.faces.h);
    // The board (no size of its own) takes just over half the height.
    const board = phonePlan(true, 4, 378, 740, FILL);
    expect(board.share!.h).toBe(Math.floor(740 * 0.55));
    const side = phonePlan(true, 4, 830, 290, 16 / 9);
    expect(side.mode).toBe('side');
    expect(side.faces.w + GAP + side.share!.w).toBeLessThanOrEqual(830);
    inside(side.tile, 4, side.faces.w, side.faces.h);
    expect(phonePlan(false, 3, 378, 740).mode).toBe('grid');
    expect(phonePlan(true, 0, 378, 740).share!.w).toBe(378);
  });
  it('gives the board all but the speaker strip in data-saving mode', () => {
    for (const [width, height] of [[378, 740], [830, 290]]) {
      const strip = phonePlan(true, 1, width, height, FILL, true);
      expect(strip.mode).toBe('top');
      expect(strip.share).toEqual({ w: width, h: height - GAP - 44 });
      expect(strip.faces).toEqual({ w: width, h: 44 });
      expect(phonePlan(false, 1, width, height, FILL, true).faces.h).toBe(height);
    }
  });
  it('survives an empty stage', () => {
    expect(fillGrid(0, 300, 300).w).toBe(0);
    expect(fillGrid(3, 0, 0).w).toBe(0);
    expect(phonePlan(true, 3, 0, 0).tile.w).toBe(0);
  });
});
