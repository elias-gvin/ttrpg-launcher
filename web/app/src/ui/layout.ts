// Where the faces and the shared screen go, worked out from the free space.
//
// Why from the space and not from the head count (GM, 2026-12-17, OPEN-QUESTIONS 74):
// when the chat is dragged wider or the window is small, the tiles must move and
// shrink so that everyone stays fully visible. Pure functions, so they are unit-tested.

export const GAP = 10;
const ASPECT = 16 / 9;

export interface Fit {
  cols: number;
  rows: number;
  /** Size of one tile, in whole pixels. */
  w: number;
  h: number;
}

/** The largest 16:9 tiles so that all n fit into the box, in rows of equal length. */
export function fitGrid(n: number, boxW: number, boxH: number, gap = GAP, aspect = ASPECT): Fit {
  if (n <= 0 || boxW <= 0 || boxH <= 0) return { cols: 1, rows: 1, w: 0, h: 0 };
  let best: Fit = { cols: 1, rows: n, w: 0, h: 0 };
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols);
    let w = (boxW - gap * (cols - 1)) / cols;
    let h = w / aspect;
    const maxH = (boxH - gap * (rows - 1)) / rows;
    if (h > maxH) {
      h = maxH;
      w = h * aspect;
    }
    if (w > best.w) best = { cols, rows, w, h };
  }
  return { ...best, w: Math.max(0, Math.floor(best.w)), h: Math.max(0, Math.floor(best.h)) };
}

/** The person's choice in Settings. */
export type LayoutPref = 'auto' | 'side' | 'top' | 'grid' | 'speaker';
export const LAYOUTS: { id: LayoutPref; label: string; short: string; what: string }[] = [
  { id: 'auto', label: 'Auto', short: 'Auto', what: 'The shared screen in the middle, faces where they take the least room' },
  { id: 'side', label: 'Faces at the side', short: 'Side', what: 'The shared screen with the faces in a column beside it' },
  { id: 'top', label: 'Faces on top', short: 'Top', what: 'The shared screen with the faces in a row above it' },
  { id: 'grid', label: 'Grid', short: 'Grid', what: 'The shared screen is one tile among the faces' },
  { id: 'speaker', label: 'Speaker big', short: 'Speaker', what: 'Whoever speaks is shown big, the others in a strip; with a shared screen, as Auto' },
];

export interface Plan {
  /** grid: only tiles (the share, if any, is one of them). side / top: the share is big, the faces sit in a strip. */
  mode: 'grid' | 'side' | 'top';
  /** The strip's box (or the whole stage in grid mode). */
  faces: { w: number; h: number };
  tile: Fit;
  /** The picture of the shared screen, when it is shown big (or the speaker's tile, see below). */
  share?: { w: number; h: number };
  /** "Speaker big" without a share: the big box holds one person's tile, not a screen (N6). */
  speaker?: true;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/**
 * The share's aspect for something that takes whatever room it gets: the board (N10) has
 * no picture size of its own, so it fills the space the strip leaves.
 */
export const FILL = 0;

function contain(boxW: number, boxH: number, aspect: number): { w: number; h: number } {
  if (boxW <= 0 || boxH <= 0) return { w: 0, h: 0 };
  if (!(aspect > 0)) return { w: Math.floor(boxW), h: Math.floor(boxH) };
  const w = Math.min(boxW, boxH * aspect);
  return { w: Math.floor(w), h: Math.floor(w / aspect) };
}

function withStrip(mode: 'side' | 'top', n: number, W: number, H: number, shareAspect: number): Plan {
  if (n === 0) return { mode, faces: { w: 0, h: 0 }, tile: fitGrid(0, 0, 0), share: contain(W, H, shareAspect) };
  if (mode === 'side') {
    const room = clamp(W * 0.2, 150, 300);
    const tile = fitGrid(n, room, H);
    // The strip takes only what its tiles use; the rest goes to the share.
    const used = tile.cols * tile.w + GAP * (tile.cols - 1);
    return { mode, faces: { w: used, h: H }, tile, share: contain(W - used - GAP, H, shareAspect) };
  }
  const room = clamp(H * 0.22, 90, 190);
  const tile = fitGrid(n, W, room);
  const used = tile.rows * tile.h + GAP * (tile.rows - 1);
  return { mode, faces: { w: W, h: used }, tile, share: contain(W, H - used - GAP, shareAspect) };
}

/**
 * n faces in a stage of W by H pixels. Without a share it is always the grid. With one,
 * "auto" takes the strip place that leaves the share's picture larger.
 */
export function plan(pref: LayoutPref, hasShare: boolean, n: number, W: number, H: number, shareAspect = ASPECT): Plan {
  // "Speaker big" (N6): with a share it is Auto; without one, one of the n tiles takes the
  // share's place and the other n - 1 sit in the strip. One tile alone is just the grid.
  if (pref === 'speaker' && !hasShare && n >= 2) return { ...bestStrip(n - 1, W, H, ASPECT), speaker: true };
  if (!hasShare || pref === 'grid') {
    const count = n + (hasShare ? 1 : 0);
    return { mode: 'grid', faces: { w: W, h: H }, tile: fitGrid(count, W, H) };
  }
  if (pref === 'side' || pref === 'top') return withStrip(pref, n, W, H, shareAspect);
  return bestStrip(n, W, H, shareAspect);
}

/** The strip at the side or on top, whichever leaves the big picture larger. */
function bestStrip(n: number, W: number, H: number, aspect: number): Plan {
  const side = withStrip('side', n, W, H, aspect);
  const top = withStrip('top', n, W, H, aspect);
  // By area: the same as by width for a fixed aspect, and right for FILL too.
  const area = (p: Plan) => (p.share?.w ?? 0) * (p.share?.h ?? 0);
  return area(top) > area(side) ? top : side;
}

export interface Rect { x: number; y: number; w: number; h: number }

/**
 * Where everything goes, as boxes inside the W by H stage, for a page that places its
 * tiles itself ("Speaker big"): the big box, if the plan has one, and one box per tile of
 * the strip (or of the grid), in order. The same places the flex layout gives the other
 * modes: everything centred, rows of the strip centred, the strip left of or above the big box.
 * Why boxes: "Speaker big" moves a tile between the strip and the big place, and a tile
 * that moved to another parent element would be built anew, its sound cut for a moment.
 */
export function place(p: Plan, k: number, W: number, H: number): { big?: Rect; tiles: Rect[] } {
  const { w, h, cols } = p.tile;
  const grid = (fx: number, fy: number, fw: number, fh: number): Rect[] => {
    const out: Rect[] = [];
    const rows = Math.ceil(k / cols);
    const gh = rows * h + GAP * (rows - 1);
    const gy = fy + (fh - gh) / 2;
    for (let r = 0; r < rows; r++) {
      const m = Math.min(cols, k - r * cols);
      const rx = fx + (fw - (m * w + GAP * (m - 1))) / 2;
      for (let c = 0; c < m; c++) out.push({ x: Math.round(rx + c * (w + GAP)), y: Math.round(gy + r * (h + GAP)), w, h });
    }
    return out;
  };
  if (p.mode === 'grid' || !p.share) return { tiles: k ? grid(0, 0, W, H) : [] };
  const s = p.share;
  const strip = k > 0;
  if (p.mode === 'side') {
    const total = (strip ? p.faces.w + GAP : 0) + s.w;
    const x0 = (W - total) / 2;
    const big = { x: Math.round(x0 + (strip ? p.faces.w + GAP : 0)), y: Math.round((H - s.h) / 2), w: s.w, h: s.h };
    return { big, tiles: strip ? grid(x0, 0, p.faces.w, H) : [] };
  }
  const total = (strip ? p.faces.h + GAP : 0) + s.h;
  const y0 = (H - total) / 2;
  const big = { x: Math.round((W - s.w) / 2), y: Math.round(y0 + (strip ? p.faces.h + GAP : 0)), w: s.w, h: s.h };
  return { big, tiles: strip ? grid(0, y0, W, p.faces.h) : [] };
}
