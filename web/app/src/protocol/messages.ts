// Every message the pages send each other over the peer-to-peer data channels.
// Nothing here ever goes through the signalling server (its usage rules, PRD §5.2).
//
// PROTOCOL is raised when a message changes in a way older pages cannot read, so that
// pages on different versions of the site can warn instead of failing silently
// (PRD §12, "version mismatch").

import { MAX_ROLL, MAX_TEXT, validItem, type ChatItem } from '../state/chat';
import { validAvatar } from '../ui/avatar';

export const PROTOCOL = 3;

interface Base {
  /** Marks the message as ours; other SDK traffic on the channel is ignored. */
  app: 'table';
  v: number;
  /** Stream ID of the sender. */
  from: string;
}

/** Microphone and camera state, so others can show the avatar and the muted badge. */
export interface MediaMsg extends Base { t: 'media'; mic: boolean; cam: boolean; name: string; /** Small picture as a data URL, shown when the camera is off. */ avatar?: string }
/** "I am leaving": lets others drop the tile at once instead of after a timeout. */
export interface ByeMsg extends Base { t: 'bye' }
/** Heartbeat, so a vanished peer is noticed in seconds. */
export interface PingMsg extends Base { t: 'ping' }

/** Player to GM only: "let me in", with the secret from the link. */
export interface HelloMsg extends Base { t: 'hello'; key: string; name: string; guest?: string }
export interface RosterEntry { id: string; name: string; role: 'player' | 'watch' }
/** GM to everyone: who is at the table, and when the session started. */
export interface RosterMsg extends Base { t: 'roster'; startedAt: number; gmName: string; people: RosterEntry[] }
/** GM to one page: not let in (stale link), or removed from this session. */
export interface DeniedMsg extends Base { t: 'denied'; reason: 'link' | 'removed' }
/** GM to everyone: the session is over. */
export interface EndMsg extends Base { t: 'end' }

/**
 * To the GM only: a chat message, or a roll to make. "id" is the sender's own number for
 * it, so a message sent twice is shown once.
 */
export interface SayMsg extends Base { t: 'say'; id: string; to?: string; text?: string; roll?: string; blind?: boolean }
/** GM to one page: messages and rolls this page may see (new ones, or the history). */
export interface ChatMsg extends Base { t: 'chat'; items: ChatItem[] }

export type Msg = MediaMsg | ByeMsg | PingMsg | HelloMsg | RosterMsg | DeniedMsg | EndMsg | SayMsg | ChatMsg;
type Body<M extends Msg> = Omit<M, 'app' | 'v' | 'from'>;

export function make<M extends Msg>(from: string, body: Body<M>): M {
  return { app: 'table', v: PROTOCOL, from, ...body } as M;
}

export type Parsed =
  | { ok: true; msg: Msg }
  | { ok: false; reason: 'not-ours' | 'newer-version' | 'malformed' };

export function parse(data: unknown): Parsed {
  if (!data || typeof data !== 'object') return { ok: false, reason: 'not-ours' };
  const d = data as Record<string, unknown>;
  if (d.app !== 'table') return { ok: false, reason: 'not-ours' };
  if (typeof d.v !== 'number' || typeof d.from !== 'string' || typeof d.t !== 'string') {
    return { ok: false, reason: 'malformed' };
  }
  if (d.v > PROTOCOL) return { ok: false, reason: 'newer-version' };
  switch (d.t) {
    case 'media':
      if (typeof d.mic !== 'boolean' || typeof d.cam !== 'boolean' || typeof d.name !== 'string') {
        return { ok: false, reason: 'malformed' };
      }
      // A picture that is too big or not an image is dropped; the rest still counts.
      if (d.avatar !== undefined && !validAvatar(d.avatar)) delete d.avatar;
      return { ok: true, msg: d as unknown as MediaMsg };
    case 'bye':
    case 'ping':
    case 'end':
      return { ok: true, msg: d as unknown as Msg };
    case 'hello':
      if (typeof d.key !== 'string' || typeof d.name !== 'string' || (d.guest !== undefined && typeof d.guest !== 'string')) {
        return { ok: false, reason: 'malformed' };
      }
      return { ok: true, msg: d as unknown as HelloMsg };
    case 'roster': {
      const people = d.people;
      const good = Array.isArray(people) && people.every((p) =>
        p && typeof p === 'object' && typeof (p as RosterEntry).id === 'string'
        && typeof (p as RosterEntry).name === 'string'
        && ((p as RosterEntry).role === 'player' || (p as RosterEntry).role === 'watch'));
      if (!good || typeof d.startedAt !== 'number' || typeof d.gmName !== 'string') {
        return { ok: false, reason: 'malformed' };
      }
      return { ok: true, msg: d as unknown as RosterMsg };
    }
    case 'denied':
      if (d.reason !== 'link' && d.reason !== 'removed') return { ok: false, reason: 'malformed' };
      return { ok: true, msg: d as unknown as DeniedMsg };
    case 'say': {
      const text = typeof d.text === 'string' && d.text.length > 0 && d.text.length <= MAX_TEXT;
      const roll = typeof d.roll === 'string' && d.roll.length > 0 && d.roll.length <= MAX_ROLL;
      if (typeof d.id !== 'string' || d.id.length > 40 || text === roll) return { ok: false, reason: 'malformed' };
      if ((d.to !== undefined && typeof d.to !== 'string') || (d.blind !== undefined && typeof d.blind !== 'boolean')) {
        return { ok: false, reason: 'malformed' };
      }
      return { ok: true, msg: d as unknown as SayMsg };
    }
    case 'chat':
      if (!Array.isArray(d.items) || !d.items.every(validItem)) return { ok: false, reason: 'malformed' };
      return { ok: true, msg: d as unknown as ChatMsg };
    default:
      return { ok: false, reason: 'malformed' };
  }
}
