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
  /** A note from the GM's page to the sender only, for example an unreadable roll. */
  error?: boolean;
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
 * (PRD §7.6).
 */
export function viewFor(item: ChatItem, viewer: string, gmId: string): ChatItem | null {
  if (item.to && viewer !== item.to && viewer !== item.from) return null;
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
  if (it.roll !== undefined) {
    const r = it.roll as Record<string, unknown>;
    if (!r || typeof r !== 'object') return false;
    if (!opt(r.expr, MAX_ROLL) || !opt(r.detail, 4000)) return false;
    if (r.total !== undefined && typeof r.total !== 'number') return false;
  }
  return it.text !== undefined || it.roll !== undefined;
}

// --- the log ---

/** One line of the session log (JSON Lines). "at" is added when the line is written. */
export type LogEvent =
  | { type: 'start' | 'resume' | 'end'; game: string }
  | { type: 'join' | 'leave' | 'remove'; id: string; name: string; role?: string }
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
