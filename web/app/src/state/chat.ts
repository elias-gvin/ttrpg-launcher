// The chat: messages and dice rolls, and who is shown what.
//
// Everything goes through the GM's page (DEV-PLAN, M3). A page sends "say" to the GM;
// the GM's page gives the message its time and name, rolls the dice if it is a roll,
// writes it to the log and passes it on to the people who may see it. Why through the
// GM: one order of messages for everyone, names that cannot be faked, nothing for a page
// that was not let in, history for people who join late, and a complete log in one
// place. The GM's page already has to be there for a session to run.

export const MAX_TEXT = 2000;
export const MAX_ROLL = 120;
/** How many messages a page that joins late is given, and how many a page keeps. */
export const HISTORY = 300;

export interface Roll {
  /** What was asked for, for example "2d6+1". Absent when the GM rolled in secret. */
  expr?: string;
  /** Each die, for example "[3, 6]+1". Absent while the result is hidden from this page. */
  detail?: string;
  total?: number;
  /** Only the GM sees the result, until it is revealed. */
  blind?: boolean;
  revealed?: boolean;
}

/** Pictures the chat takes. No SVG: it can carry scripts. */
export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
/** The largest picture that is passed on. Stills are shrunk far below this before sending; a GIF goes as it is. */
export const MAX_IMAGE_BYTES = 3_200_000;
/** A picture travels in pieces of this many base64 characters; one data-channel message must stay small. */
export const PART_CHARS = 16_000;
const MAX_THUMB_CHARS = 30_000;

/** A picture in the chat. The message carries a small preview; the picture itself is fetched when someone opens it. */
export interface ChatImage {
  type: string;
  w: number;
  h: number;
  bytes: number;
  /** A small preview as a data URL. */
  thumb: string;
  /** File name under the game's media folder, on the GM's side. */
  file?: string;
}

export function validImage(v: unknown): v is ChatImage {
  if (!v || typeof v !== 'object') return false;
  const im = v as Record<string, unknown>;
  const size = (n: unknown) => typeof n === 'number' && Number.isFinite(n) && n > 0 && n <= 20_000;
  return typeof im.type === 'string' && IMAGE_TYPES.includes(im.type)
    && size(im.w) && size(im.h)
    && typeof im.bytes === 'number' && im.bytes > 0 && im.bytes <= MAX_IMAGE_BYTES
    && typeof im.thumb === 'string' && im.thumb.length <= MAX_THUMB_CHARS && /^data:image\/(jpeg|webp|png);base64,[A-Za-z0-9+/=]+$/.test(im.thumb)
    && (im.file === undefined || (typeof im.file === 'string' && /^[A-Za-z0-9_.-]{1,160}$/.test(im.file)));
}

/** How many pieces a picture of this size travels in. */
export function partsFor(bytes: number): number {
  return Math.ceil((Math.ceil(bytes / 3) * 4) / PART_CHARS);
}

export async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

export function base64ToBlob(b64: string, type: string): Blob {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type });
}

export interface ChatItem {
  id: string;
  at: number;
  /** Stream ID and shown name of the sender. */
  from: string;
  name: string;
  /** Private: only this person and the sender see it. */
  to?: string;
  toName?: string;
  text?: string;
  roll?: Roll;
  image?: ChatImage;
  /** A note from the GM's page to the sender only, for example an unreadable roll. */
  error?: boolean;
  /**
   * A private message between two players sent while the GM had "Show me private
   * messages" on (N9): the GM's chat shows it. Fixed when it is sent, so switching the
   * setting on later does not open up what was written under the promise of privacy.
   */
  gmSees?: true;
}

export type Draft =
  | { kind: 'text'; text: string }
  | { kind: 'roll'; expr: string; blind: boolean }
  | { kind: 'empty' }
  | { kind: 'help'; text: string };

/** What the person typed: a message, "/r 2d6+1" (a roll) or "/br d20" (a blind roll). */
export function parseInput(raw: string): Draft {
  const text = raw.trim();
  if (!text) return { kind: 'empty' };
  const m = /^\/(r|roll|br)(?:\s+(.*))?$/is.exec(text);
  if (m) {
    const expr = (m[2] ?? '').replace(/\s+/g, '');
    if (!expr) return { kind: 'help', text: 'Add the dice, for example /r 2d6+1' };
    if (expr.length > MAX_ROLL) return { kind: 'help', text: 'That roll is too long.' };
    return { kind: 'roll', expr, blind: m[1].toLowerCase() === 'br' };
  }
  if (/^\/[a-z]+(\s|$)/i.test(text)) return { kind: 'help', text: 'Unknown command. /r 2d6+1 rolls dice, /br rolls so that only the GM sees the result.' };
  return { kind: 'text', text: text.slice(0, MAX_TEXT) };
}

/**
 * The message as one person may see it, or null when it is not for them.
 * The GM's page keeps everything (for the log) but is shown private messages only when
 * the GM is one of the two people: players can talk privately as at a real table
 * (PRD §7.6). The exception is a message sent while the GM said, for everyone to see,
 * that the GM reads private messages (N9).
 */
export function viewFor(item: ChatItem, viewer: string, gmId: string): ChatItem | null {
  if (item.to && viewer !== item.to && viewer !== item.from && !(viewer === gmId && item.gmSees)) return null;
  const roll = item.roll;
  if (roll?.blind && !roll.revealed && viewer !== gmId) {
    // The numbers are not sent at all, so they cannot be read out of the page.
    const hidden: Roll = { blind: true };
    if (item.from !== gmId) hidden.expr = roll.expr;
    return { ...item, roll: hidden };
  }
  return item;
}

/** Adds messages, or replaces ones already there (a revealed roll comes again). */
export function upsert(list: ChatItem[], items: ChatItem[]): ChatItem[] {
  if (items.length === 0) return list;
  const out = [...list];
  const index = new Map(out.map((it, i) => [it.id, i]));
  for (const it of items) {
    const i = index.get(it.id);
    if (i === undefined) {
      index.set(it.id, out.length);
      out.push(it);
    } else out[i] = it;
  }
  out.sort((a, b) => a.at - b.at);
  return out.length > HISTORY ? out.slice(out.length - HISTORY) : out;
}

export function validItem(v: unknown): v is ChatItem {
  if (!v || typeof v !== 'object') return false;
  const it = v as Record<string, unknown>;
  const str = (x: unknown, max: number) => typeof x === 'string' && x.length <= max;
  const opt = (x: unknown, max: number) => x === undefined || str(x, max);
  if (!str(it.id, 120) || typeof it.at !== 'number' || !str(it.from, 120) || !str(it.name, 120)) return false;
  if (!opt(it.to, 120) || !opt(it.toName, 120) || !opt(it.text, MAX_TEXT + 200)) return false;
  if (it.error !== undefined && typeof it.error !== 'boolean') return false;
  if (it.gmSees !== undefined && it.gmSees !== true) return false;
  if (it.roll !== undefined) {
    const r = it.roll as Record<string, unknown>;
    if (!r || typeof r !== 'object') return false;
    if (!opt(r.expr, MAX_ROLL) || !opt(r.detail, 4000)) return false;
    if (r.total !== undefined && typeof r.total !== 'number') return false;
  }
  if (it.image !== undefined && !validImage(it.image)) return false;
  return it.text !== undefined || it.roll !== undefined || it.image !== undefined;
}

// --- the log ---

/** One line of the session log (JSON Lines). "at" is added when the line is written. */
export type LogEvent =
  | { type: 'start' | 'resume' | 'end'; game: string }
  | { type: 'join' | 'leave' | 'remove' | 'rename'; id: string; name: string; role?: string }
  /** The GM started (on) or stopped sharing a screen. */
  | { type: 'share'; on: boolean }
  | { type: 'chat'; item: ChatItem }
  | { type: 'reveal'; id: string };

/** Reads the chat back out of a log, so a reload of the GM's page keeps the history. */
export function chatFromLog(text: string): ChatItem[] {
  let list: ChatItem[] = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    let ev: { type?: string; item?: unknown; id?: unknown };
    try {
      ev = JSON.parse(line);
    } catch {
      continue; // a half-written last line after a crash
    }
    if (ev.type === 'chat' && validItem(ev.item)) list = upsert(list, [ev.item]);
    else if (ev.type === 'reveal') {
      list = list.map((it) => (it.id === ev.id && it.roll ? { ...it, roll: { ...it.roll, revealed: true } } : it));
    }
  }
  return list;
}

/** Name of the log file for a session, from the moment it started (local time). */
export function logName(startedAt: number): string {
  const d = new Date(startedAt);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}.jsonl`;
}
