// Every message the pages send each other over the peer-to-peer data channels.
// Nothing here ever goes through the signalling server (its usage rules, PRD §5.2).
//
// PROTOCOL is raised when a message changes in a way older pages cannot read, so that
// pages on different versions of the site can warn instead of failing silently
// (PRD §12, "version mismatch").

import { MAX_ROLL, MAX_TEXT, PART_CHARS, partsFor, validFile, validImage, validItem, type ChatFile, type ChatImage, type ChatItem } from '../state/chat';
import { isQuality, type Quality } from '../rtc/quality';
import { validAvatar } from '../ui/avatar';
import { LARGE_MAX_PARTS, validKey } from '../state/bigPicture';
import { isHex } from '../ui/colors';
import { MAX_BOARD_PARTS, validView, type BoardView } from '../state/board';
import { FILE_ERRORS, kindOf, MAX_LISTED, MAX_PICTURE_BYTES, sentMax, validEntry, validName, type FileEntry, type FileError } from '../state/files';

// 5 (N4): a chat message can be a file. A page from before would drop a whole batch of
// chat messages with one in it, so it is told to reload instead.
// 6 (N10): the board. A page from before would show an empty middle while the GM thinks
// everyone sees the board, so it is told to reload instead.
// 7 (N11): files and notes. An older GM page would drop every file request, and the player's
// files panel would wait in vain with no hint to reload, so pages are told to reload instead.
export const PROTOCOL = 7;

interface Base {
  /** Marks the message as ours; other SDK traffic on the channel is ignored. */
  app: 'table';
  v: number;
  /** Stream ID of the sender. */
  from: string;
}

/** Microphone and camera state, so others can show the avatar and the muted badge. */
export interface MediaMsg extends Base {
  t: 'media'; mic: boolean; cam: boolean; name: string;
  /** Small picture as a data URL, shown when the camera is off. */ avatar?: string;
  /**
   * This page has a large version of that picture, with this key (2026-12-19): a page that
   * draws the tile big asks for it with "pget". An older page ignores it and shows the small one.
   */
  pic?: string;
  /** ☕ Away (N5): the person stepped away; every page shows it on their tile. */
  away?: true;
}
/** "I am leaving": lets others drop the tile at once instead of after a timeout. */
export interface ByeMsg extends Base { t: 'bye' }
/** Heartbeat, so a vanished peer is noticed in seconds. */
export interface PingMsg extends Base { t: 'ping' }

/** Player to GM only: "let me in", with the secret from the link. */
export interface HelloMsg extends Base { t: 'hello'; key: string; name: string; guest?: string }
export interface RosterEntry {
  id: string; name: string; role: 'player' | 'watch';
  /** A recording page (OBS): a spectator nobody sees or counts, sent the recording quality. */
  rec?: true;
}
/** GM to everyone: who is at the table, and when the session started. */
export interface RosterMsg extends Base {
  t: 'roster'; startedAt: number; gmName: string; people: RosterEntry[];
  /** The GM is sharing a screen: fetch the GM's screen stream and show it. */
  screen?: boolean;
  /** The theme the GM set for everyone in this game; absent: each person's own. */
  theme?: 'dark' | 'light';
  /**
   * The GM's custom theme over that base (N7): accent colour and background tint, each
   * exactly "#rrggbb". An older page ignores it and still gets the base theme.
   */
  custom?: { accent: string; tint: string };
  /** The GM switched on big pictures for tiles whose camera is off. */
  big?: boolean;
  /** Room video quality the GM set; absent: auto. */
  quality?: Exclude<Quality, 'auto'>;
  /** Recording pages get the call's quality, not the fixed recording quality (GM, 2026-12-18). An older page ignores it and sends them the best. */
  recCall?: true;
  /** The GM reads private messages between players (N9): every chat says so. */
  showPrivate?: true;
  /** This session writes no log (the GM's "Save full game log" was off when it started, N3). */
  noLog?: true;
  /** The GM shows the board (N10): ask for it with "bget" and show it in the middle. Never with `screen`. */
  board?: true;
  /** The GM sends music (N12): fetch the GM's music stream and play it. An older page ignores it. */
  music?: true;
}
/** GM to one page: not let in (stale link), or removed from this session. */
export interface DeniedMsg extends Base { t: 'denied'; reason: 'link' | 'removed' }
/** GM to everyone: the session is over. */
export interface EndMsg extends Base { t: 'end' }
/**
 * GM to everyone, or to one page (N5): play the bell. Pages act on it only when it comes
 * over the connection of the GM page that let them in. An older page ignores it as unknown.
 * `all` (optional, review of N5): the ring is for everyone, so the page's banner can say
 * "calling everyone back" rather than "calling you". Older pages ignore it.
 */
export interface RingMsg extends Base { t: 'ring'; all?: true }
/** GM to one page (N5): "turn your microphone off". The person can turn it on again. */
export interface MuteMsg extends Base { t: 'mute' }

/**
 * To the GM only: a chat message, or a roll to make. "id" is the sender's own number for
 * it, so a message sent twice is shown once.
 */
export interface SayMsg extends Base {
  t: 'say'; id: string; to?: string; text?: string; roll?: string; blind?: boolean;
  /** A picture: this announces it, its pieces follow as "part" messages with the same id. */
  image?: ChatImage;
  /** A file that is not a picture (N4): announced like a picture, its pieces follow. */
  file?: ChatFile;
  /**
   * A private message whose sender's chat showed "the GM can read private messages" when
   * it was sent (N9). The GM's page shows it to the GM only when this is set and its own
   * setting was on when the message arrived, so a race can only keep a message private.
   */
  gmReads?: true;
}
/**
 * One piece of a picture or file, as base64 text. To the GM: a piece of the picture announced by
 * "say" with this id. From the GM: a piece of the picture of the chat message with this id.
 */
export interface PartMsg extends Base { t: 'part'; id: string; i: number; n: number; data: string }
/** To the GM only: "send me the picture of this chat message". */
export interface GetMsg extends Base { t: 'get'; id: string }
/**
 * GM to one page: "I cannot send the picture of this chat message" (unknown here, not
 * yours to see, or no longer kept, e.g. after a reload with the log off). A page from
 * before this message treats it as malformed and ignores it.
 */
export interface GoneMsg extends Base { t: 'gone'; id: string }
/**
 * GM to one page (N10): one piece of a board payload (changed elements, the whole scene, or
 * one picture on the board; see state/board.ts), as JSON text cut into pieces.
 */
export interface BoardMsg extends Base { t: 'board'; id: string; i: number; n: number; data: string }
/** GM to one page (N10): the part of the board the GM looks at, in board units (centre, width, height). */
export interface BoardViewMsg extends Base, BoardView { t: 'bview' }
/** To the GM only (N10): "send me the whole board, and its changes from now on". */
export interface BoardGetMsg extends Base { t: 'bget' }
/**
 * Player to GM only (N11): a request about the player's own files. The GM's page knows whose
 * files from the connection it came on, never from anything in the request. `id` is the
 * asker's own number for the request; the answer ("fres") and any pieces carry it.
 * write: `bytes` long, its pieces follow as "fpart"; `base` is when the file was last read or
 * saved by the asker (absent: a new file); `force` writes over a change made meanwhile.
 */
export interface FileReqMsg extends Base {
  t: 'freq'; id: string; op: 'list' | 'read' | 'write' | 'rename' | 'delete';
  name?: string; to?: string; bytes?: number; base?: number; force?: true;
}
/** GM to one page (N11): the answer to "freq". After a read that went through, `entry.bytes` arrive as "fpart" pieces. */
export interface FileResMsg extends Base {
  t: 'fres'; id: string; ok: boolean; error?: FileError; files?: FileEntry[]; entry?: FileEntry;
  /** A list cut at MAX_LISTED: how many more files the folder has (optional; older pages ignore it). */
  more?: number;
}
/** One piece of a file's bytes, as base64 text (N11): to the GM for a write, from the GM for a read. */
export interface FilePartMsg extends Base { t: 'fpart'; id: string; i: number; n: number; data: string }
/**
 * To one person's page (2026-12-19): "send me the large version of your picture", named by
 * the key from that page's "media" message. Any page may ask any other, peer to peer, as the
 * small picture goes to every page too. An older page drops it, and the small one stays.
 */
export interface PicGetMsg extends Base { t: 'pget'; key: string }
/** The answer to "pget": one piece of the large picture (a data URL cut into pieces). */
export interface PicPartMsg extends Base { t: 'ppart'; key: string; i: number; n: number; data: string }
/**
 * To one person's page (2026-12-19): "I draw your camera big" (on) or "small again" (off),
 * so that page keeps its full picture size in the copy for this page only. An older page
 * drops it, and its camera comes as before.
 */
export interface BigMsg extends Base { t: 'big'; on: boolean }
/** GM to one page: messages and rolls this page may see (new ones, or the history). */
export interface ChatMsg extends Base { t: 'chat'; items: ChatItem[] }

export type Msg = MediaMsg | ByeMsg | PingMsg | HelloMsg | RosterMsg | DeniedMsg | EndMsg | SayMsg | ChatMsg | PartMsg | GetMsg | GoneMsg | RingMsg | MuteMsg | BoardMsg | BoardViewMsg | BoardGetMsg | FileReqMsg | FileResMsg | FilePartMsg | PicGetMsg | PicPartMsg | BigMsg;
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
      if (d.away !== true) delete d.away;
      if (d.pic !== undefined && (!validKey(d.pic) || d.avatar === undefined)) delete d.pic;
      return { ok: true, msg: d as unknown as MediaMsg };
    case 'ring':
      if (d.all !== true) delete d.all;
      return { ok: true, msg: d as unknown as RingMsg };
    case 'bye':
    case 'ping':
    case 'end':
    case 'mute':
    case 'bget':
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
      if (typeof d.screen !== 'boolean') delete d.screen;
      if (d.theme !== 'dark' && d.theme !== 'light') delete d.theme;
      // Colours from another page go into the page's style: only two plain "#rrggbb" values.
      const c = d.custom as Record<string, unknown> | undefined;
      if (d.theme && c && typeof c === 'object' && isHex(c.accent) && isHex(c.tint)) d.custom = { accent: c.accent, tint: c.tint };
      else delete d.custom;
      if (d.big !== true) delete d.big;
      if (d.showPrivate !== true) delete d.showPrivate;
      if (d.noLog !== true) delete d.noLog;
      if (!isQuality(d.quality) || d.quality === 'auto') delete d.quality;
      if (d.recCall !== true) delete d.recCall;
      if (d.board !== true || d.screen) delete d.board;
      if (d.music !== true) delete d.music;
      for (const p of people as Record<string, unknown>[]) if (p.rec !== true) delete p.rec;
      return { ok: true, msg: d as unknown as RosterMsg };
    }
    case 'denied':
      if (d.reason !== 'link' && d.reason !== 'removed') return { ok: false, reason: 'malformed' };
      return { ok: true, msg: d as unknown as DeniedMsg };
    case 'say': {
      const text = typeof d.text === 'string' && d.text.length > 0 && d.text.length <= MAX_TEXT;
      const roll = typeof d.roll === 'string' && d.roll.length > 0 && d.roll.length <= MAX_ROLL;
      const image = d.image !== undefined;
      if (image && !validImage(d.image)) return { ok: false, reason: 'malformed' };
      const file = d.file !== undefined;
      if (file && !validFile(d.file)) return { ok: false, reason: 'malformed' };
      // Exactly one of: a text, a roll, a picture, a file.
      if (typeof d.id !== 'string' || d.id.length > 40 || [text, roll, image, file].filter(Boolean).length !== 1) return { ok: false, reason: 'malformed' };
      if ((d.to !== undefined && typeof d.to !== 'string') || (d.blind !== undefined && typeof d.blind !== 'boolean')) {
        return { ok: false, reason: 'malformed' };
      }
      if (d.gmReads !== true) delete d.gmReads;
      return { ok: true, msg: d as unknown as SayMsg };
    }
    case 'part': {
      const n = d.n;
      const i = d.i;
      const good = typeof d.id === 'string' && d.id.length <= 200
        && typeof n === 'number' && Number.isInteger(n) && n > 0 && n <= partsFor(4_000_000)
        && typeof i === 'number' && Number.isInteger(i) && i >= 0 && i < n
        && typeof d.data === 'string' && d.data.length > 0 && d.data.length <= PART_CHARS;
      return good ? { ok: true, msg: d as unknown as PartMsg } : { ok: false, reason: 'malformed' };
    }
    case 'get':
      if (typeof d.id !== 'string' || d.id.length > 200) return { ok: false, reason: 'malformed' };
      return { ok: true, msg: d as unknown as GetMsg };
    case 'gone':
      if (typeof d.id !== 'string' || d.id.length > 200) return { ok: false, reason: 'malformed' };
      return { ok: true, msg: d as unknown as GoneMsg };
    case 'board': {
      const n = d.n;
      const i = d.i;
      const good = typeof d.id === 'string' && d.id.length > 0 && d.id.length <= 40
        && typeof n === 'number' && Number.isInteger(n) && n > 0 && n <= MAX_BOARD_PARTS
        && typeof i === 'number' && Number.isInteger(i) && i >= 0 && i < n
        && typeof d.data === 'string' && d.data.length > 0 && d.data.length <= PART_CHARS;
      return good ? { ok: true, msg: d as unknown as BoardMsg } : { ok: false, reason: 'malformed' };
    }
    case 'bview':
      // Rebuilt, so nothing else rides along.
      if (!validView(d)) return { ok: false, reason: 'malformed' };
      return { ok: true, msg: { app: 'table', v: d.v, from: d.from, t: 'bview', x: d.x, y: d.y, w: d.w, h: d.h } as BoardViewMsg };
    case 'freq': {
      // Rebuilt from checked fields only, so nothing else rides along.
      const ops = ['list', 'read', 'write', 'rename', 'delete'];
      if (typeof d.id !== 'string' || d.id.length === 0 || d.id.length > 40 || typeof d.op !== 'string' || !ops.includes(d.op)) return { ok: false, reason: 'malformed' };
      const op = d.op as FileReqMsg['op'];
      const out: FileReqMsg = { app: 'table', v: d.v, from: d.from, t: 'freq', id: d.id, op };
      if (op !== 'list') {
        if (!validName(d.name)) return { ok: false, reason: 'malformed' };
        out.name = d.name;
      }
      if (op === 'rename') {
        if (!validName(d.to)) return { ok: false, reason: 'malformed' };
        out.to = d.to;
      }
      if (op === 'write') {
        const bytes = d.bytes;
        // No more than the largest file that travels, and no more than its own kind may be (a note: 200 kB).
        if (typeof bytes !== 'number' || !Number.isInteger(bytes) || bytes < 0 || bytes > sentMax(kindOf(out.name!)!)) return { ok: false, reason: 'malformed' };
        out.bytes = bytes;
        if (d.base !== undefined) {
          if (typeof d.base !== 'number' || !Number.isFinite(d.base) || d.base < 0) return { ok: false, reason: 'malformed' };
          out.base = d.base;
        }
        if (d.force === true) out.force = true;
      }
      return { ok: true, msg: out };
    }
    case 'fres': {
      if (typeof d.id !== 'string' || d.id.length === 0 || d.id.length > 40 || typeof d.ok !== 'boolean') return { ok: false, reason: 'malformed' };
      const out: FileResMsg = { app: 'table', v: d.v, from: d.from, t: 'fres', id: d.id, ok: d.ok };
      if (!d.ok) {
        if (!FILE_ERRORS.includes(d.error as FileError)) return { ok: false, reason: 'malformed' };
        out.error = d.error as FileError;
      }
      if (d.files !== undefined) {
        if (!Array.isArray(d.files) || d.files.length > MAX_LISTED || !d.files.every(validEntry)) return { ok: false, reason: 'malformed' };
        out.files = (d.files as FileEntry[]).map((e) => ({ name: e.name, bytes: e.bytes, at: e.at }));
      }
      if (d.more !== undefined) {
        if (typeof d.more !== 'number' || !Number.isInteger(d.more) || d.more < 0) return { ok: false, reason: 'malformed' };
        out.more = d.more;
      }
      if (d.entry !== undefined) {
        if (!validEntry(d.entry)) return { ok: false, reason: 'malformed' };
        const e = d.entry;
        out.entry = { name: e.name, bytes: e.bytes, at: e.at };
      }
      return { ok: true, msg: out };
    }
    case 'fpart': {
      const n = d.n;
      const i = d.i;
      const good = typeof d.id === 'string' && d.id.length > 0 && d.id.length <= 40
        && typeof n === 'number' && Number.isInteger(n) && n > 0 && n <= partsFor(MAX_PICTURE_BYTES)
        && typeof i === 'number' && Number.isInteger(i) && i >= 0 && i < n
        && typeof d.data === 'string' && d.data.length > 0 && d.data.length <= PART_CHARS;
      if (!good) return { ok: false, reason: 'malformed' };
      return { ok: true, msg: { app: 'table', v: d.v, from: d.from, t: 'fpart', id: d.id as string, i, n, data: d.data as string } as FilePartMsg };
    }
    case 'big':
      if (typeof d.on !== 'boolean') return { ok: false, reason: 'malformed' };
      return { ok: true, msg: { app: 'table', v: d.v, from: d.from, t: 'big', on: d.on } as BigMsg };
    case 'pget':
      if (!validKey(d.key)) return { ok: false, reason: 'malformed' };
      return { ok: true, msg: { app: 'table', v: d.v, from: d.from, t: 'pget', key: d.key } as PicGetMsg };
    case 'ppart': {
      const n = d.n;
      const i = d.i;
      const good = validKey(d.key)
        && typeof n === 'number' && Number.isInteger(n) && n > 0 && n <= LARGE_MAX_PARTS
        && typeof i === 'number' && Number.isInteger(i) && i >= 0 && i < n
        && typeof d.data === 'string' && d.data.length > 0 && d.data.length <= PART_CHARS;
      if (!good) return { ok: false, reason: 'malformed' };
      return { ok: true, msg: { app: 'table', v: d.v, from: d.from, t: 'ppart', key: d.key as string, i, n, data: d.data as string } as PicPartMsg };
    }
    case 'chat':
      if (!Array.isArray(d.items) || !d.items.every(validItem)) return { ok: false, reason: 'malformed' };
      return { ok: true, msg: d as unknown as ChatMsg };
    default:
      return { ok: false, reason: 'malformed' };
  }
}
