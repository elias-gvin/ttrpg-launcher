// The board (N10): an Excalidraw drawing the GM shows in the "players see" slot instead
// of a screen share (OPEN-QUESTIONS 73). This file is the part without Excalidraw in it,
// so it is unit-tested and the table does not load Excalidraw until a board is opened.
//
// How it travels: the GM's page is the only one that draws, and it sends the board to
// every page that asked for it ("bget"), through the data channels, like everything else
// (M2). A change goes out as the elements whose version changed since the last send,
// about 150 ms after the GM stops for a moment. A page that opens the board (a late
// joiner, a reload) asks once and gets the whole scene. Everything is sent as JSON text
// cut into pieces of PART_CHARS, as chat pictures are, because one data-channel message
// must stay small and one drawn stroke can be longer than that. Pictures on the board
// (Excalidraw "files") go the same way, once per picture and page.
//
// Following the GM's view: the GM's page sends what part of the board it shows (the
// centre and the visible width and height, in board units). Each page fits that part
// into its own space, so a smaller window sees the same part, smaller.

import { MAX_IMAGE_BYTES, PART_CHARS } from './chat';

/** After a change, the GM's page waits this long for the next one before it sends (ms). */
export const SEND_MS = 150;
/** The GM's view is sent this long after it stops moving (ms). */
export const VIEW_MS = 200;
/** The board is saved to the game's folder this long after the last change (ms). */
export const SAVE_MS = 1000;
/** The most pieces one payload may have: about 10 MB of text, a very large board. */
export const MAX_BOARD_PARTS = 640;
/** A picture on the board is sent only up to the size of a chat picture. */
export const MAX_BOARD_FILE_BYTES = MAX_IMAGE_BYTES;
/** A payload whose pieces stop coming for this long is thrown away (ms). */
const STALE_MS = 60_000;
/** A page that asked for the whole board is not served again within this time (ms): asking costs the GM a whole copy. */
export const ASK_MS = 5000;
/** While this much is still waiting in a page's data channel, the next piece waits (bytes). */
export const HIGH_WATER = 1_000_000;
/**
 * Without a way to see the data channel's queue, a pause after every piece that keeps the
 * board to about 2 MB/s (ms per piece).
 */
export const PIECE_MS = Math.ceil(PART_CHARS / 2000);
/** A piece that cannot go for this long (the channel is stuck) gives up the rest of its payload (ms). */
const STUCK_MS = 30_000;

/**
 * Element types a viewing page takes. Not "embeddable" or "iframe": those make every
 * viewer's browser load a web page somebody chose (the same reason chat links get no
 * previews, N4).
 */
const TYPES = new Set(['rectangle', 'diamond', 'ellipse', 'arrow', 'line', 'freedraw', 'text', 'image', 'frame', 'magicframe', 'selection']);
/** Pictures a viewing page takes; no SVG, as in the chat (it can carry scripts). */
const FILE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
/** A picture the others can be sent: of a type they take, and not too large. */
export const sendableFile = (f: BoardFile) => FILE_TYPES.has(f.mimeType) && fileBytes(f) <= MAX_BOARD_FILE_BYTES;
const ID = /^[A-Za-z0-9_-]{1,100}$/;

/** One Excalidraw element, as plain JSON. Only the fields this file reads are named. */
export interface BoardEl {
  id: string;
  type: string;
  version: number;
  versionNonce?: number;
  isDeleted?: boolean;
  /** Excalidraw's fractional index: the order of elements, bottom to top. */
  index?: string | null;
  fileId?: string | null;
  [k: string]: unknown;
}

/** A picture on the board, as Excalidraw keeps it (BinaryFileData). */
export interface BoardFile { id: string; mimeType: string; dataURL: string; created: number }

/** The part of the board the GM's page shows: its centre and size, in board units. */
export interface BoardView { x: number; y: number; w: number; h: number }

/**
 * What travels in pieces. "els": elements that changed (or all of them, with `full`), the
 * IDs of elements that are gone from the GM's scene altogether (a scene loaded from a
 * file replaces everything), and the background colour. "file": one picture.
 */
export interface BoardGrid { gridModeEnabled: boolean; gridSize: number; gridStep: number }

export function boardGrid(value: unknown): BoardGrid | undefined {
  if (!value || typeof value !== 'object') return;
  const { gridModeEnabled, gridSize, gridStep } = value as BoardGrid;
  const valid = (n: number) => Number.isInteger(n) && n >= 1 && n <= 100;
  if (typeof gridModeEnabled === 'boolean' && valid(gridSize) && valid(gridStep))
    return { gridModeEnabled, gridSize, gridStep };
}

export type BoardPayload =
  | { k: 'els'; els: BoardEl[]; full?: true; gone?: string[]; bg?: string; grid?: BoardGrid }
  | { k: 'file'; file: BoardFile };

/** One piece of a payload, as it goes into a "board" message. */
export interface BoardPiece { id: string; i: number; n: number; data: string }

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export function validEl(x: unknown): x is BoardEl {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return false;
  const e = x as Record<string, unknown>;
  return typeof e.id === 'string' && ID.test(e.id)
    && typeof e.type === 'string' && TYPES.has(e.type)
    && finite(e.version) && Number.isInteger(e.version) && e.version >= 0
    && (e.index === undefined || e.index === null || (typeof e.index === 'string' && e.index.length <= 100))
    && (e.fileId === undefined || e.fileId === null || (typeof e.fileId === 'string' && ID.test(e.fileId)));
}

export function validBoardFile(x: unknown): x is BoardFile {
  if (!x || typeof x !== 'object') return false;
  const f = x as Record<string, unknown>;
  if (typeof f.id !== 'string' || !ID.test(f.id) || typeof f.mimeType !== 'string' || !FILE_TYPES.has(f.mimeType) || !finite(f.created)) return false;
  if (typeof f.dataURL !== 'string') return false;
  const head = `data:${f.mimeType};base64,`;
  if (!f.dataURL.startsWith(head)) return false;
  const body = f.dataURL.length - head.length;
  return body > 0 && body <= Math.ceil(MAX_BOARD_FILE_BYTES / 3) * 4 && /^[A-Za-z0-9+/]*={0,2}$/.test(f.dataURL.slice(head.length));
}

const BIG = 1e7;
export function validView(x: unknown): x is BoardView {
  if (!x || typeof x !== 'object') return false;
  const v = x as Record<string, unknown>;
  return finite(v.x) && finite(v.y) && finite(v.w) && finite(v.h)
    && Math.abs(v.x) <= BIG && Math.abs(v.y) <= BIG && v.w > 0 && v.h > 0 && v.w <= BIG && v.h <= BIG;
}

/**
 * A background colour as Excalidraw lets the GM pick or type it: hex, rgb()/hsl() with
 * numbers, or a colour name ("red", "transparent"). Nothing that could be url() or var().
 */
const COLOR = /^(?:#[0-9a-fA-F]{3,8}|(?:rgba?|hsla?)\((?:[0-9.,%\s/+-]|deg)*\)|[A-Za-z]+)$/;
export const validBg = (v: unknown): v is string => typeof v === 'string' && v.length <= 40 && COLOR.test(v);

/**
 * A whole payload, checked; null when its shape is wrong. Elements that are not taken
 * (a web embed, a bad ID) are dropped one by one, and a background colour that is not
 * taken is left out, so one odd thing on the board does not stop everything else.
 */
export function parsePayload(text: string): BoardPayload | null {
  let d: Record<string, unknown>;
  try {
    d = JSON.parse(text);
  } catch {
    return null;
  }
  if (!d || typeof d !== 'object') return null;
  if (d.k === 'file') return validBoardFile(d.file) ? { k: 'file', file: { id: d.file.id, mimeType: d.file.mimeType, dataURL: d.file.dataURL, created: d.file.created } } : null;
  if (d.k !== 'els' || !Array.isArray(d.els)) return null;
  if (d.gone !== undefined && !Array.isArray(d.gone)) return null;
  const gone = Array.isArray(d.gone) ? d.gone.filter((g): g is string => typeof g === 'string' && ID.test(g)) : [];
  return {
    k: 'els',
    els: d.els.filter(validEl),
    ...(d.full === true ? { full: true as const } : {}),
    ...(gone.length ? { gone } : {}),
    grid: boardGrid(d.grid),
    ...(validBg(d.bg) ? { bg: d.bg } : {}),
  };
}

/** Cuts a payload into pieces; null when it is too large to send at all. */
export function cut(payload: BoardPayload, id: string): BoardPiece[] | null {
  return cutText(JSON.stringify(payload), id);
}

/** True when a payload's text is too large to send at all. */
const tooLarge = (text: string) => Math.ceil(text.length / PART_CHARS) > MAX_BOARD_PARTS;

function cutText(text: string, id: string): BoardPiece[] | null {
  const n = Math.max(1, Math.ceil(text.length / PART_CHARS));
  if (n > MAX_BOARD_PARTS) return null;
  const out: BoardPiece[] = [];
  for (let i = 0; i < n; i++) out.push({ id, i, n, data: text.slice(i * PART_CHARS, (i + 1) * PART_CHARS) });
  return out;
}

/**
 * Puts pieces back together. Several payloads may be on their way at once; one whose
 * pieces stop coming is dropped after a minute, and at most 16 are held.
 */
export class Pieces {
  private readonly open = new Map<string, { parts: string[]; got: number; at: number }>();

  /** A piece arrived; returns the payload once it is whole and valid. */
  add(p: BoardPiece, now = Date.now()): BoardPayload | null {
    for (const [id, o] of this.open) if (now - o.at > STALE_MS) this.open.delete(id);
    let o = this.open.get(p.id);
    if (!o) {
      if (this.open.size >= 16) this.open.delete(this.open.keys().next().value!);
      o = { parts: new Array<string>(p.n), got: 0, at: now };
      this.open.set(p.id, o);
    }
    if (o.parts.length !== p.n || o.parts[p.i] !== undefined) return null;
    o.parts[p.i] = p.data;
    o.at = now;
    if (++o.got < p.n) return null;
    this.open.delete(p.id);
    return parsePayload(o.parts.join(''));
  }

  clear(): void {
    this.open.clear();
  }
}

/** The elements whose version differs from what was sent last, and the IDs that are gone since. */
export function diff(sent: ReadonlyMap<string, number>, els: readonly BoardEl[]): { changed: BoardEl[]; gone: string[] } {
  const changed: BoardEl[] = [];
  const here = new Set<string>();
  for (const e of els) {
    here.add(e.id);
    if (sent.get(e.id) !== e.version) changed.push(e);
  }
  const gone = [...sent.keys()].filter((id) => !here.has(id));
  return { changed, gone };
}

/** Bottom to top, by Excalidraw's fractional index; elements without one keep their place at the end. */
function ordered(els: BoardEl[]): BoardEl[] {
  return els
    .map((e, at) => ({ e, at }))
    .sort((a, b) => {
      const x = a.e.index;
      const y = b.e.index;
      if (typeof x === 'string' && typeof y === 'string' && x !== y) return x < y ? -1 : 1;
      if (typeof x === 'string' && typeof y !== 'string') return -1;
      if (typeof x !== 'string' && typeof y === 'string') return 1;
      return a.at - b.at;
    })
    .map((o) => o.e);
}

/**
 * A viewing page's scene after a payload: any version other than the one held wins, also
 * a lower one (the GM opened an older copy of the board, whose versions start lower).
 * Payloads come from the GM's page alone, in the order it made them, so the last one is
 * the GM's. Gone IDs are dropped, and a full scene replaces everything.
 */
export function merge(have: readonly BoardEl[], p: { els: BoardEl[]; full?: true; gone?: string[] }): BoardEl[] {
  if (p.full) return ordered(p.els.filter((e) => !e.isDeleted));
  const byId = new Map(have.map((e) => [e.id, e]));
  for (const e of p.els) {
    const old = byId.get(e.id);
    if (!old || e.version !== old.version) byId.set(e.id, e);
  }
  for (const id of p.gone ?? []) byId.delete(id);
  return ordered([...byId.values()]);
}

/** The pictures the visible elements of a scene use. */
export function fileIdsOf(els: readonly BoardEl[]): Set<string> {
  const out = new Set<string>();
  for (const e of els) if (!e.isDeleted && e.type === 'image' && typeof e.fileId === 'string') out.add(e.fileId);
  return out;
}

/** About how many bytes a picture's data URL holds. */
export const fileBytes = (f: BoardFile) => Math.floor(((f.dataURL.length - f.dataURL.indexOf(',') - 1) * 3) / 4);

// --- the view ---

/** What Excalidraw says about its view: the scroll, the zoom and the size of its canvas, in pixels. */
export interface Scroll { scrollX: number; scrollY: number; zoom: number }

/**
 * The part of the board a page shows. Excalidraw turns a point on the canvas into board
 * units as x / zoom - scrollX, so the centre of a canvas of width W is W / 2 / zoom - scrollX.
 */
export function viewOf(s: Scroll, width: number, height: number): BoardView | null {
  if (!(width > 0 && height > 0 && s.zoom > 0)) return null;
  return { x: width / 2 / s.zoom - s.scrollX, y: height / 2 / s.zoom - s.scrollY, w: width / s.zoom, h: height / s.zoom };
}

/** Excalidraw's zoom limits. */
export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 30;

/** The scroll and zoom that show the GM's part of the board whole, centred, in a canvas of this size. */
export function scrollFor(v: BoardView, width: number, height: number): Scroll {
  const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.min(width / v.w, height / v.h)));
  return { zoom, scrollX: width / 2 / zoom - v.x, scrollY: height / 2 / zoom - v.y };
}

/** True when two views differ by more than rounding: a part of a pixel, or a thousandth of zoom. */
export function differs(a: Scroll, b: Scroll): boolean {
  return Math.abs(a.zoom - b.zoom) > 1e-3 || Math.abs((a.scrollX - b.scrollX) * a.zoom) > 0.5 || Math.abs((a.scrollY - b.scrollY) * a.zoom) > 0.5;
}

/** True when two views of the GM differ enough to be worth sending. */
export function viewChanged(a: BoardView | null, b: BoardView): boolean {
  if (!a) return true;
  const tol = Math.max(a.w, a.h) / 2000;
  return Math.abs(a.x - b.x) > tol || Math.abs(a.y - b.y) > tol || Math.abs(a.w - b.w) > tol || Math.abs(a.h - b.h) > tol;
}

// --- the GM's side ---

export interface HostIo {
  /** Send one piece to one connection. */
  piece(uuid: string, p: BoardPiece): void;
  /** Send the GM's view to one connection. */
  view(uuid: string, v: BoardView): void;
  /** The connection a page is on now; undefined when it left. */
  uuidOf(id: string): string | undefined;
  /**
   * How much is still waiting in the data channel to this connection (bytes); undefined
   * when that cannot be seen. Pieces wait while it is high, so a big board does not pile
   * up in the browser while the voices wait behind it.
   */
  buffered?(uuid: string): number | undefined;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * The GM's page: holds the board as the GM's Excalidraw last reported it, and keeps every
 * page that asked for it up to date. Excalidraw itself lives in the board component; this
 * only gets plain copies, so it can be tested without a browser.
 */
export class BoardHost {
  els: BoardEl[] = [];
  files = new Map<string, BoardFile>();
  bg: string | undefined;
  grid?: BoardGrid;
  view: BoardView | null = null;
  /** The board, or one change of it, was too large to send: the GM's board says so. */
  tooLarge = false;
  /** Called when `tooLarge` changes. */
  onNote: () => void = () => undefined;
  /** What was too large: the last change, or the whole board for a page that asked. */
  private readonly big = { change: false, board: false };
  /** Element versions as last sent to everyone. */
  private readonly sent = new Map<string, number>();
  private sentGrid?: BoardGrid;
  private sentBg: string | undefined;
  private sentView: BoardView | null = null;
  /** Pages that asked for the board, by stream ID: their connection and the pictures they have. */
  private readonly subs = new Map<string, { uuid: string; files: Set<string> }>();
  /** When each connection was last given the whole board (ASK_MS). */
  private readonly served = new Map<string, number>();
  /** Connections whose whole board is still waiting in the queue: asking again adds nothing. */
  private readonly fullWaiting = new Set<string>();
  private sendTimer: ReturnType<typeof setTimeout> | null = null;
  private viewTimer: ReturnType<typeof setTimeout> | null = null;
  /** One queue for everything sent, so a page gets payloads in the order they were made. */
  private queue: Promise<void> = Promise.resolve();
  /** Goes up when the board closes; whatever is still queued from before is dropped. */
  private gen = 0;
  private seq = 0;
  private readonly tag = Math.random().toString(36).slice(2, 6);

  constructor(private readonly io: HostIo) {}

  /**
   * The GM's Excalidraw changed. Sent SEND_MS after the last change. Elements the others
   * do not take (web embeds) and a background they do not take are not sent; the GM's
   * board says so (Board.tsx).
   */
  setScene(els: readonly BoardEl[], files: Record<string, BoardFile>, bg?: string, grid?: BoardGrid): void {
    this.grid = boardGrid(grid);
    this.els = els.filter(validEl);
    for (const f of Object.values(files)) if (!this.files.has(f.id)) this.files.set(f.id, f);
    if (bg === undefined || validBg(bg)) this.bg = bg;
    if (this.sendTimer) clearTimeout(this.sendTimer);
    this.sendTimer = setTimeout(() => this.flush(), SEND_MS);
  }

  /** The GM's view moved. Sent VIEW_MS after it stops. */
  setView(v: BoardView): void {
    if (!viewChanged(this.view, v)) return;
    this.view = v;
    if (this.viewTimer) clearTimeout(this.viewTimer);
    this.viewTimer = setTimeout(() => this.flushView(), VIEW_MS);
  }

  /**
   * A page asks for the whole board (it opened it, or reloaded). Not again within ASK_MS
   * on the same connection, nor while its last copy is still waiting to go: every copy
   * is the whole board and all its pictures.
   */
  subscribe(id: string, uuid: string, now = Date.now()): void {
    const last = this.served.get(uuid);
    if ((last !== undefined && now - last < ASK_MS) || this.fullWaiting.has(uuid)) return;
    this.served.set(uuid, now);
    const sub = { uuid, files: new Set<string>() };
    this.subs.set(id, sub);
    const live = this.els.filter((e) => !e.isDeleted);
    const payload: BoardPayload = { k: 'els', els: live, full: true, grid: this.grid, bg: this.bg };
    this.fullWaiting.add(uuid);
    this.enqueue(uuid, () => JSON.stringify(payload), {
      still: () => this.subs.get(id) === sub,
      done: () => this.fullWaiting.delete(uuid),
      // Not marked as sent: the page asks again, and gets it once the GM made the board smaller.
      tooLarge: () => {
        if (this.subs.get(id) === sub) this.subs.delete(id);
        this.served.delete(uuid);
      },
    });
    this.sendFiles(id, sub, live);
    if (this.view) this.queueView(uuid, this.view);
  }

  /** The board was closed: forget who watched it and what was sent, and drop what is still queued. */
  reset(): void {
    if (this.sendTimer) clearTimeout(this.sendTimer);
    if (this.viewTimer) clearTimeout(this.viewTimer);
    this.sendTimer = this.viewTimer = null;
    this.gen++;
    this.queue = Promise.resolve();
    this.subs.clear();
    this.served.clear();
    this.fullWaiting.clear();
    this.sent.clear();
    this.els = [];
    this.files.clear();
    this.bg = this.sentBg = undefined;
    this.grid = this.sentGrid = undefined;
    this.view = this.sentView = null;
    this.setTooLarge('change', false);
    this.setTooLarge('board', false);
  }

  /** How many pages watch the board now (tests, and the GM's note). */
  viewers() {
    return [...this.subs].filter(([id,s]) => this.io.uuidOf(id) === s.uuid).map(([,s]) => s.uuid);
  }

  get watching(): number { return this.subs.size; }

  /** Sends the changes now (also used by tests instead of waiting). */
  flush(): void {
    if (this.sendTimer) clearTimeout(this.sendTimer);
    this.sendTimer = null;
    this.prune();
    const { changed, gone } = diff(this.sent, this.els);
    const bgChanged = this.bg !== this.sentBg || JSON.stringify(this.grid) !== JSON.stringify(this.sentGrid);
    if (changed.length || gone.length || bgChanged) {
      // Made into text once for every page, now, so that it can be checked before it is
      // counted as sent: a change too large to send is tried again with the next one.
      let ok = true;
      if (this.subs.size) {
        const payload: BoardPayload = { k: 'els', els: changed, ...(gone.length ? { gone } : {}), grid: this.grid, bg: this.bg };
        const text = JSON.stringify(payload);
        ok = !tooLarge(text);
        if (ok) for (const [id, sub] of this.subs) this.enqueue(sub.uuid, text, { still: () => this.subs.get(id) === sub });
        this.setTooLarge('change', !ok);
      }
      if (ok) {
        for (const e of this.els) this.sent.set(e.id, e.version);
        for (const id of gone) this.sent.delete(id);
        this.sentBg = this.bg;
        this.sentGrid = this.grid;
      }
    }
    const live = this.els.filter((e) => !e.isDeleted);
    for (const [id, sub] of this.subs) this.sendFiles(id, sub, live);
  }

  private flushView(): void {
    this.viewTimer = null;
    const v = this.view;
    if (!v || (this.sentView && !viewChanged(this.sentView, v))) return;
    this.sentView = v;
    this.prune();
    for (const sub of this.subs.values()) this.queueView(sub.uuid, v);
  }

  private queueView(uuid: string, v: BoardView): void {
    const gen = this.gen;
    this.queue = this.queue.then(() => { if (gen === this.gen) this.io.view(uuid, v); });
  }

  private setTooLarge(what: keyof BoardHost['big'], on: boolean): void {
    this.big[what] = on;
    const now = this.big.change || this.big.board;
    if (this.tooLarge === now) return;
    this.tooLarge = now;
    this.onNote();
  }

  /** Pages that left, or came back on another connection (they ask again), are dropped. */
  private prune(): void {
    for (const [id, sub] of this.subs) {
      if (this.io.uuidOf(id) !== sub.uuid) {
        this.subs.delete(id);
        this.served.delete(sub.uuid);
      }
    }
  }

  private sendFiles(id: string, sub: { uuid: string; files: Set<string> }, live: readonly BoardEl[]): void {
    for (const fid of fileIdsOf(live)) {
      if (sub.files.has(fid)) continue;
      const f = this.files.get(fid);
      if (!f) continue; // Excalidraw has not given it to us yet; the next change brings it
      // Too large, or a kind the others do not take (SVG...): the GM's board says so (Board.tsx).
      if (!sendableFile(f)) continue;
      sub.files.add(fid);
      this.enqueue(sub.uuid, () => JSON.stringify({ k: 'file', file: f } satisfies BoardPayload), { still: () => this.subs.get(id) === sub });
    }
  }

  /**
   * Queues one payload for one connection. The text is made (for a whole board) and cut
   * only when its turn comes, so a queue holds plain references, not copies.
   */
  private enqueue(uuid: string, text: string | (() => string), o: { still: () => boolean; done?: () => void; tooLarge?: () => void }): void {
    const gen = this.gen;
    const id = `${this.tag}${(this.seq++).toString(36)}`;
    const go = () => gen === this.gen && o.still();
    this.queue = this.queue.then(async () => {
      try {
        if (!go()) return;
        const pieces = cutText(typeof text === 'string' ? text : text(), id);
        if (!pieces) {
          o.tooLarge?.();
          return this.setTooLarge('board', true);
        }
        for (const p of pieces) {
          if (!(await this.room(uuid, go))) return;
          this.io.piece(uuid, p);
        }
        if (o.tooLarge) this.setTooLarge('board', false);
      } finally {
        if (gen === this.gen) o.done?.();
      }
    }).catch((e) => console.warn('The board could not be sent', e));
  }

  /**
   * Waits until a piece may go to this connection: while its data channel holds more
   * than HIGH_WATER, or, when that cannot be seen, for PIECE_MS. False when the payload
   * should be given up (the board closed, the page left, the channel is stuck).
   */
  private async room(uuid: string, go: () => boolean): Promise<boolean> {
    const first = this.io.buffered?.(uuid);
    if (first === undefined) {
      await sleep(PIECE_MS);
      return go();
    }
    const start = Date.now();
    for (let b: number | undefined = first; b !== undefined && b > HIGH_WATER; b = this.io.buffered?.(uuid)) {
      if (!go() || Date.now() - start > STUCK_MS) return false;
      await sleep(20);
    }
    return go();
  }
}

// --- a viewing page ---

/**
 * A page that shows the GM's board: puts the pieces together and keeps the scene. The
 * board component reads `els`, `files`, `bg` and `view`, and redraws when `rev` goes up.
 */
export class BoardClient {
  els: BoardEl[] = [];
  readonly files = new Map<string, BoardFile>();
  bg: string | undefined;
  grid?: BoardGrid;
  view: BoardView | null = null;
  /** The whole scene has arrived at least once since the board was opened. */
  whole = false;
  /** Goes up at every change, so a component knows when to redraw. */
  rev = 0;
  private readonly pieces = new Pieces();
  onChange: () => void = () => undefined;

  take(p: BoardPiece): void {
    const payload = this.pieces.add(p);
    if (!payload) return;
    if (payload.k === 'file') {
      this.files.set(payload.file.id, payload.file);
    } else {
      // Changes that arrive before the whole scene would be wiped by it anyway.
      if (!payload.full && !this.whole) return;
      this.els = merge(this.els, payload);
      if (payload.full) this.whole = true;
      if (payload.grid || payload.full) this.grid = payload.grid;
      if (payload.bg !== undefined || payload.full) this.bg = payload.bg;
    }
    this.rev++;
    this.onChange();
  }

  takeView(v: BoardView): void {
    this.view = v;
    this.rev++;
    this.onChange();
  }

  reset(): void {
    this.els = [];
    this.files.clear();
    this.bg = undefined;
    this.grid = undefined;
    this.view = null;
    this.whole = false;
    this.pieces.clear();
    this.rev++;
    this.onChange();
  }
}
