// The large version of a chosen picture (GM, 2026-12-18: "You probably should save both:
// low and high res. And switch them when different mods.").
//
// The small picture (ui/avatar.ts) is what is kept and sent everywhere, as before. Its large
// version is found BY the small one: it is kept in this browser under a fingerprint of the
// small one. So everything that carries the small picture (the draft with Save and Cancel,
// the join screen, a guest's tab, the game file) needs nothing new: whichever small picture
// is saved, its large one is here. Only a tile drawn bigger than the small picture asks the
// person's page for the large one, once, in pieces (see BigPictures below).

import { PART_CHARS } from './chat';

/** The long side of the large picture (a square, like the small one). */
export const LARGE_PX = 1280;
/** Upper bound for the large picture as text; far under what a file may be in the data channel. */
export const LARGE_MAX_CHARS = 400_000;
/** The most pieces a large picture can come in. */
export const LARGE_MAX_PARTS = Math.ceil(LARGE_MAX_CHARS / PART_CHARS);
/** Large pictures kept in this browser; the one chosen longest ago goes first. */
export const KEEP = 6;

/** A short fingerprint of a small picture (FNV-1a, 52 bits, base 36). Not secret, just a name. */
export function pictureKey(small: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < small.length; i++) {
    const c = small.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ c, 0x0100019d) >>> 0;
  }
  return ((h1 >>> 0) * 0x100000 + (h2 & 0xfffff)).toString(36);
}

export const validKey = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-z]{1,12}$/.test(v);

export function validLarge(v: unknown): v is string {
  return typeof v === 'string' && v.length <= LARGE_MAX_CHARS && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(v);
}

// --- kept in this browser ---

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
const INDEX = 'table.bigpic';
const itemKey = (key: string) => `table.bigpic.${key}`;
const store = (): Store | null => {
  try { return localStorage; } catch { return null; }
};

function readIndex(s: Store): string[] {
  try {
    const v = JSON.parse(s.getItem(INDEX) ?? '[]');
    return Array.isArray(v) ? v.filter(validKey) : [];
  } catch {
    return [];
  }
}

/** Made in this visit; also when this browser could not keep it. */
const made = new Map<string, string>();

/**
 * Keep the large version of a small picture. Called when a picture is chosen, before Save:
 * a draft that is cancelled leaves it here until it is pushed out by newer ones.
 */
export function keepLarge(small: string, large: string, s: Store | null = store()): void {
  const key = pictureKey(small);
  made.set(key, large);
  if (!s) return;
  let index = [key, ...readIndex(s).filter((k) => k !== key)];
  for (const old of index.slice(KEEP)) s.removeItem(itemKey(old));
  index = index.slice(0, KEEP);
  for (;;) {
    try {
      s.setItem(itemKey(key), large);
      s.setItem(INDEX, JSON.stringify(index));
      return;
    } catch {
      // Storage full: drop the oldest other one and try again. Alone and still too big, it
      // is kept in memory only, for this visit.
      if (index.length <= 1) {
        try {
          s.removeItem(itemKey(key));
          s.setItem(INDEX, '[]');
        } catch { /* nothing more to do */ }
        return;
      }
      s.removeItem(itemKey(index[index.length - 1]));
      index = index.slice(0, -1);
    }
  }
}

/** The large version of a small picture, if this browser has it. */
export function largeFor(small: string | undefined, s: Store | null = store()): string | undefined {
  if (!small) return undefined;
  const key = pictureKey(small);
  const m = made.get(key);
  if (m) return m;
  const v = s?.getItem(itemKey(key)) ?? null;
  if (!validLarge(v)) return undefined;
  made.set(key, v);
  return v;
}

/** For tests: forget what was made in this visit. */
export function forgetMade(): void {
  made.clear();
}

// --- fetched from other pages ---

export interface BigPicturesWire {
  /** Ask a person's page for its large picture with this key. */
  ask(peerId: string, key: string): boolean;
  /** Send one piece of this page's own large picture to a person's page. */
  piece(peerId: string, key: string, i: number, n: number, data: string): void;
  /** Something shown changed. */
  changed(): void;
}

/** A fetch that hears nothing for this long is given up (and may be tried again later). */
export const FETCH_TIMEOUT_MS = 15_000;
/** After a failed fetch, wait this long before asking the same page again. */
export const RETRY_AFTER_MS = 30_000;
/** The same picture is sent to the same page at most once in this time (a page that asks again and again). */
export const RESEND_AFTER_MS = 20_000;

interface Fetch { key: string; state: 'loading' | 'ready' | 'failed'; at: number; parts?: string[]; got?: number; url?: string }

/**
 * Large pictures of other people, fetched only when a tile is drawn big, and this page's own
 * large picture, sent to pages that ask. Kept apart from the session so it can be tested.
 */
export class BigPictures {
  private readonly got = new Map<string, Fetch>();
  private readonly sentTo = new Map<string, { key: string; at: number; conn: string }>();

  constructor(private readonly wire: BigPicturesWire, private readonly now: () => number = Date.now) {}

  /** The large picture of a person, when it is here and still theirs (`key` from their "media" message). */
  of(peerId: string, key: string | undefined): string | undefined {
    const f = key ? this.got.get(peerId) : undefined;
    return f && f.key === key && f.state === 'ready' ? f.url : undefined;
  }

  /** A tile of this person is drawn big: fetch their large picture unless it is here, coming, or failed lately. */
  want(peerId: string, key: string | undefined): void {
    if (!key) return;
    const f = this.got.get(peerId);
    const t = this.now();
    if (f && f.key === key) {
      if (f.state === 'ready') return;
      if (f.state === 'loading' && t - f.at < FETCH_TIMEOUT_MS) return;
      if (f.state === 'failed' && t - f.at < RETRY_AFTER_MS) return;
    }
    if (!this.wire.ask(peerId, key)) return;
    this.got.set(peerId, { key, state: 'loading', at: t });
    setTimeout(() => this.expire(peerId, key), FETCH_TIMEOUT_MS + 50);
  }

  private expire(peerId: string, key: string): void {
    const f = this.got.get(peerId);
    if (!f || f.key !== key || f.state !== 'loading') return;
    if (this.now() - f.at < FETCH_TIMEOUT_MS) return void setTimeout(() => this.expire(peerId, key), FETCH_TIMEOUT_MS - (this.now() - f.at) + 50);
    this.got.set(peerId, { key, state: 'failed', at: this.now() });
    this.wire.changed();
  }

  /** A piece of a person's large picture arrived. */
  take(peerId: string, key: string, i: number, n: number, data: string): void {
    const f = this.got.get(peerId);
    if (!f || f.key !== key || f.state !== 'loading') return;
    f.parts ??= new Array<string>(n);
    if (f.parts.length !== n || i >= n || f.parts[i] !== undefined) return;
    f.parts[i] = data;
    f.got = (f.got ?? 0) + 1;
    f.at = this.now();
    if (f.got < n) return;
    const url = f.parts.join('');
    if (validLarge(url)) this.got.set(peerId, { key, state: 'ready', at: f.at, url });
    else this.got.set(peerId, { key, state: 'failed', at: f.at });
    this.wire.changed();
  }

  /** A page asked for this page's large picture. `own` is this page's small picture now. */
  async serve(peerId: string, key: string, own: string | undefined, conn = ''): Promise<void> {
    const large = own && pictureKey(own) === key ? largeFor(own) : undefined;
    if (!large) return;
    // Per connection: a page that reloaded has nothing and asks again at once.
    const last = this.sentTo.get(peerId);
    const t = this.now();
    if (last && last.key === key && last.conn === conn && t - last.at < RESEND_AFTER_MS) return;
    this.sentTo.set(peerId, { key, at: t, conn });
    const n = Math.ceil(large.length / PART_CHARS);
    for (let i = 0; i < n; i++) {
      this.wire.piece(peerId, key, i, n, large.slice(i * PART_CHARS, (i + 1) * PART_CHARS));
      // A breath every few pieces, so the picture does not push the voices aside.
      if (i % 8 === 7) await new Promise((r) => setTimeout(r, 10));
    }
  }

  /** A person left: let go of their picture. */
  drop(peerId: string): void {
    this.got.delete(peerId);
    this.sentTo.delete(peerId);
  }
}
