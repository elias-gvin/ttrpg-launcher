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
export type LayoutPref = 'auto' | 'side' | 'top' | 'grid';
export const LAYOUTS: { id: LayoutPref; label: string; short: string; what: string }[] = [
  { id: 'auto', label: 'Auto', short: 'Auto', what: 'The shared screen in the middle, faces where they take the least room' },
  { id: 'side', label: 'Faces at the side', short: 'Side', what: 'The shared screen with the faces in a column beside it' },
  { id: 'top', label: 'Faces on top', short: 'Top', what: 'The shared screen with the faces in a row above it' },
  { id: 'grid', label: 'Grid', short: 'Grid', what: 'The shared screen is one tile among the faces' },
];

export interface Plan {
  /** grid: only tiles (the share, if any, is one of them). side / top: the share is big, the faces sit in a strip. */
  mode: 'grid' | 'side' | 'top';
  /** The strip's box (or the whole stage in grid mode). */
  faces: { w: number; h: number };
  tile: Fit;
  /** The picture of the shared screen, when it is shown big. */
  share?: { w: number; h: number };
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

function contain(boxW: number, boxH: number, aspect: number): { w: number; h: number } {
  if (boxW <= 0 || boxH <= 0) return { w: 0, h: 0 };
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
  if (!hasShare || pref === 'grid') {
    const count = n + (hasShare ? 1 : 0);
    return { mode: 'grid', faces: { w: W, h: H }, tile: fitGrid(count, W, H) };
  }
  if (pref === 'side' || pref === 'top') return withStrip(pref, n, W, H, shareAspect);
  const side = withStrip('side', n, W, H, shareAspect);
  const top = withStrip('top', n, W, H, shareAspect);
  return (top.share?.w ?? 0) > (side.share?.w ?? 0) ? top : side;
}
