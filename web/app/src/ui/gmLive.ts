// The GM's running session, remembered so that it survives the GM's page closing
// (the GM, 2026-12-19: "When GM is leaving ... Session factually ends"). Before, it was kept
// in the tab's own storage, which a reload keeps and a closed tab loses; now it is in the
// browser's lasting storage, so opening the app again in the same browser goes back into
// the same session as a reload does (same timer, the chat from the log).
//
// Guards: one tab at a time is the GM, held by a lock the browser lets go of by itself when
// the tab closes or crashes; a second tab sees that the session runs elsewhere and may take
// it over (never both at once); End session forgets it; and a session nobody's tab has kept
// alive for STALE_MS is not picked up again.

export const LIVE_KEY = 'table.gm.live';
/** A remembered session whose last sign of life is older than this is not resumed (6 hours). */
export const STALE_MS = 6 * 60 * 60 * 1000;
/** How often the tab that holds the session says it is still alive. */
export const ALIVE_EVERY_MS = 60 * 1000;

export interface LiveRecord {
  gameId: string;
  startedAt: number;
  view: 'settings' | 'table';
  saveLog?: boolean;
  board?: boolean;
  /** When the holding tab last wrote this; absent in records from before 2026-12-19. */
  aliveAt?: number;
  /** Music was playing: from an input (started again by itself, the input is in prefs.musicId) or from a tab. */
  music?: 'device' | 'tab';
  /** The GM was sharing the screen: a share cannot come back by itself, so the GM is told. */
  sharing?: boolean;
}

/** The record if it is one, and fresh enough to resume. */
export function resumable(v: unknown, now: number): LiveRecord | null {
  if (!v || typeof v !== 'object') return null;
  const r = v as LiveRecord;
  if (typeof r.gameId !== 'string' || typeof r.startedAt !== 'number') return null;
  const alive = typeof r.aliveAt === 'number' ? r.aliveAt : r.startedAt;
  if (now - alive > STALE_MS) return null;
  return r;
}

export function readLive(): LiveRecord | null {
  try {
    // A tab of the app from before this change kept it in the tab's own storage.
    const raw = localStorage.getItem(LIVE_KEY) ?? sessionStorage.getItem(LIVE_KEY);
    return resumable(JSON.parse(raw ?? 'null'), Date.now());
  } catch {
    return null;
  }
}

export function writeLive(r: LiveRecord): void {
  try {
    localStorage.setItem(LIVE_KEY, JSON.stringify({ ...r, aliveAt: Date.now() }));
  } catch { /* the next opening then simply starts fresh */ }
}

export function forgetLive(): void {
  try {
    localStorage.removeItem(LIVE_KEY);
    sessionStorage.removeItem(LIVE_KEY);
  } catch { /* nothing to forget */ }
}

/** This tab holds the session; `lost` settles when another tab takes it over. */
export interface Hold {
  release(): void;
  lost: Promise<void>;
}

const LOCK = 'table.gm.session';
const never = new Promise<void>(() => undefined);

function request(steal: boolean): Promise<Hold | null> {
  const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
  // Without the lock API (none of the GM's browsers lack it) there is no guard, only the record.
  if (!locks) return Promise.resolve({ release: () => undefined, lost: never });
  return new Promise((resolve) => {
    let release!: () => void;
    const held = new Promise<void>((r) => { release = r; });
    let lose!: () => void;
    const lost = new Promise<void>((r) => { lose = r; });
    locks.request(LOCK, steal ? { steal: true } : { ifAvailable: true }, async (lock) => {
      if (!lock) return resolve(null);
      resolve({ release, lost });
      await held;
    }).catch(() => {
      // Taken over by another tab: the browser ends this hold with an AbortError.
      resolve(null);
      lose();
    });
  });
}

/**
 * Hold the session in this tab. Tried a few times: a reloaded page may ask before the page
 * it replaces has let go. Null when another tab holds it.
 */
export async function claim(tries = 4): Promise<Hold | null> {
  for (let i = 0; i < tries; i++) {
    const h = await request(false);
    if (h) return h;
    if (i < tries - 1) await new Promise((r) => setTimeout(r, 400));
  }
  return null;
}

/** Take the session over from another tab of this browser. */
export const takeOver = (): Promise<Hold> => request(true).then((h) => h ?? { release: () => undefined, lost: never });
