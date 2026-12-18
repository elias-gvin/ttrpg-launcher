// One sitting at the table: the room plus the rules of who is shown.
//
// The GM's page is the authority (PRD §5.2, §5.3). Each page tells the GM "hello" with
// the secret from its link; the GM answers by putting it on the roster, which goes to
// everyone. Pages show only the GM and the people on the roster. A link without a GM
// in it opens a free room where everyone sees everyone (used by tests).
//
// What this does and does not protect: it keeps a stale or forwarded link out of the
// table in this app. It is not encryption; someone who knows the room name and password
// and writes their own client could still fetch the streams. Changing the room password
// in Game settings shuts that door.

import { make, type ChatMsg, type DeniedMsg, type EndMsg, type GetMsg, type GoneMsg, type HelloMsg, type Msg, type PartMsg, type RosterEntry, type RosterMsg, type SayMsg } from '../protocol/messages';
import type { RoomWant } from '../protocol/link';
import { captureScreen } from '../rtc/media';
import type { Quality } from '../rtc/quality';
import { Room, type Peer } from '../rtc/room';
import { base64ToBlob, blobToBase64, HISTORY, MAX_FILE_BYTES, MAX_IMAGE_BYTES, PART_CHARS, partsFor, safeExt, safeFileName, safeType, upsert, viewFor, type ChatFile, type ChatImage, type ChatItem, type Draft, type LogEvent } from './chat';
import { roll as rollDice } from './dice';
import { admit, savesLog, type Game } from './game';

/** An error in words, also when it is not an Error object. */
/** A picture being fetched that gets no piece for this long is given up, so the lightbox can offer "Try again". */
export const MEDIA_TIMEOUT_MS = 20_000;
const why = (err: unknown) => (err as Error)?.message || String(err ?? 'unknown reason');
/** What travels in pieces with a message or chat item: its picture or its file (N4). */
const attached = (m: { image?: ChatImage; file?: ChatFile }) => m.image ?? m.file;

/** What the GM's page brings to a session. */
export interface GmSide {
  /** The game as it is now; Game settings can change it while the table is open. */
  game(): Game;
  /** A player was let in: remember the name they use and when. */
  seen(playerId: string, name: string, logged: boolean): void;
  /** Something happened that belongs in the session log. */
  log(startedAt: number, event: LogEvent): void;
  /** Keep a chat picture as a file with the game. */
  saveMedia?(file: string, blob: Blob): Promise<void>;
  /** Read a chat picture back; null when it is not there. */
  loadMedia?(file: string): Promise<Blob | null>;
}

/**
 * A chat picture on this page: being fetched, here (as an address an <img> can show), not
 * fetched this time (failed: try again), or not kept by the GM's page any more (gone).
 */
export interface MediaState { state: 'loading' | 'ready' | 'failed' | 'gone'; url?: string }

export interface SessionOptions {
  room: string;
  password?: string;
  id: string;
  name: string;
  avatar?: string;
  /** The GM's stream ID from the link; absent in a free room. */
  gmId?: string;
  key?: string;
  guest?: string;
  watch?: boolean;
  /** Present on the GM's own page. */
  gm?: GmSide;
  /** GM only: the session was already running before this page was reloaded. */
  startedAt?: number;
  /** GM only: the chat so far, read back from the log after a reload. */
  history?: ChatItem[];
  /**
   * GM only: whether this session writes its log and chat pictures (N3). Given when a
   * running session is picked up after a reload, so it keeps the choice it started with;
   * absent: the game's setting now.
   */
  saveLog?: boolean;
  /** Tests: share a drawn picture instead of asking the browser for a screen. */
  fake?: boolean;
  /** What to fetch from the room (recording pages); absent: everything. */
  want?: RoomWant;
}

export type Phase =
  /** No GM in the link: everyone sees everyone. */
  | 'free'
  /** Not on the roster yet. */
  | 'waiting'
  | 'in'
  | 'denied'
  | 'removed'
  | 'ended';

export class Session {
  readonly room: Room;
  phase: Phase;
  startedAt: number | null = null;
  gmName = 'GM';
  /** People the GM let in, by stream ID. On the GM's page this is the source of truth. */
  readonly roster = new Map<string, RosterEntry>();

  /**
   * The chat. On the GM's page this is everything (private messages between players
   * too, for the log); chatView() gives what this page may show.
   */
  chat: ChatItem[] = [];

  /**
   * GM: this session writes its log and keeps chat pictures as files (N3). Fixed for the
   * whole session: "off" must not leave half a log behind, and "on" halfway would give a
   * log without its beginning. Off: the chat lives only in the open pages' memory.
   */
  readonly saveLog: boolean = false;

  private readonly listeners = new Set<() => void>();
  private readonly removedIds = new Set<string>();
  private ticks = 0;

  constructor(private readonly opts: SessionOptions) {
    this.room = new Room({ room: opts.room, password: opts.password, id: opts.id, name: opts.name, avatar: opts.avatar, watch: opts.watch, want: opts.want });
    this.phase = opts.gm ? 'in' : opts.gmId ? 'waiting' : 'free';
    this.selfName = opts.name;
    this.selfAvatar = opts.avatar;
    if (opts.gm) {
      this.startedAt = opts.startedAt ?? Date.now();
      this.saveLog = opts.saveLog ?? savesLog(opts.gm.game());
      this.gmName = opts.name;
      this.chat = opts.history ?? [];
      this.enforcedTheme = opts.gm.game()?.theme;
      this.bigAvatars = !!opts.gm.game()?.bigAvatars;
      this.quality = opts.gm.game()?.quality ?? 'auto';
      this.showPrivate = !!opts.gm.game()?.showPrivate;
      this.log({ type: opts.startedAt ? 'resume' : 'start', game: opts.gm.game().name });
    }
    this.room.onChange = () => {
      if (this.opts.gm) this.prune();
      else this.syncScreen();
      this.emit();
    };
    this.room.onMessage = (msg, uuid) => this.receive(msg, uuid);
    this.room.onTick = () => this.tick();
  }

  get isGm(): boolean { return !!this.opts.gm; }
  get gmId(): string | undefined { return this.opts.gm ? this.opts.id : this.opts.gmId; }
  /** True when the GM's page is connected (always, on the GM's own page). */
  get gmPresent(): boolean { return this.isGm || (!!this.opts.gmId && this.room.peers.has(this.opts.gmId)); }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** The people this page shows, with the names the GM's roster gives them. */
  visible(): Peer[] {
    const peers = [...this.room.peers.values()];
    if (this.phase === 'free') return peers;
    if (this.phase !== 'in') return [];
    const out: Peer[] = [];
    for (const p of peers) {
      if (p.id === this.gmId) out.push({ ...p, name: this.gmName });
      else {
        const entry = this.roster.get(p.id);
        if (entry?.role === 'player') out.push({ ...p, name: entry.name });
      }
    }
    return out;
  }

  watchers(): number {
    let n = 0;
    // Recording pages are not spectators: nobody is told about them (N2).
    for (const e of this.roster.values()) if (e.role === 'watch' && !e.rec && this.room.peers.has(e.id)) n++;
    return n;
  }

  /** Room video quality, as the GM set it for this game (N1). */
  quality: Quality = 'auto';

  /**
   * Tell the room what to send: the quality, and which pages record. The roster says who
   * records, and every sending page has the roster, so every page caps its own video.
   */
  private applyCaps(): void {
    const recorders = new Set<string>();
    for (const e of this.roster.values()) if (e.rec) recorders.add(e.id);
    this.room.setCaps(this.quality, recorders);
  }

  // --- screen share ---

  /** True while the GM shares a screen (on a player's page: as the GM's roster says). */
  screenOn = false;
  /** Why the last attempt to share did not start, for the GM to read. */
  shareProblem: string | undefined;
  /** The theme the GM set for everyone, if any. */
  enforcedTheme: 'dark' | 'light' | undefined;
  /** The GM's switch for this game: big pictures in tiles whose camera is off. */
  bigAvatars = false;
  /**
   * The GM reads private messages between players (N9). On the GM's page it follows
   * Game settings at once; elsewhere the roster says it, so every chat can say so.
   */
  showPrivate = false;
  /** Not on the GM's page: the roster said this session writes no log (N3). */
  private noLog = false;
  /** Whether the GM's page saves this session's chat, so the chat can say so truthfully. */
  get logSaved(): boolean { return this.opts.gm ? this.saveLog : !this.noLog; }

  /** The shared screen to show in the middle, when there is one. */
  get screenStream(): MediaStream | null {
    return this.opts.gm ? this.room.localScreen : this.screenOn ? this.room.screen : null;
  }

  /** GM: ask the browser for a screen, tab or window and send it to everyone. */
  async startShare(): Promise<void> {
    if (!this.opts.gm || this.room.localScreen) return;
    this.shareProblem = undefined;
    let stream: MediaStream;
    try {
      stream = await captureScreen(this.opts.fake);
    } catch (err) {
      // Closing the browser's picker is a "no", not a problem.
      if ((err as DOMException)?.name !== 'NotAllowedError' && (err as DOMException)?.name !== 'AbortError') {
        this.shareProblem = `Could not share the screen: ${why(err)}`;
        this.emit();
      }
      return;
    }
    // The browser's own "Stop sharing" bar ends the track.
    stream.getVideoTracks()[0]?.addEventListener('ended', () => void this.stopShare());
    try {
      await this.room.shareScreen(stream);
    } catch (err) {
      this.shareProblem = `Could not send the screen to the room: ${why(err)}`;
      this.emit();
      return;
    }
    this.screenOn = true;
    this.log({ type: 'share', on: true });
    this.sendRoster();
    this.emit();
  }

  /** GM: stop sharing. */
  async stopShare(): Promise<void> {
    if (!this.opts.gm || !this.screenOn) return;
    this.screenOn = false;
    this.log({ type: 'share', on: false });
    // Tell everyone first, so their pages let go of the stream instead of waiting for it.
    this.sendRoster();
    this.emit();
    await this.room.stopScreen();
  }

  /** A player's page: fetch the GM's screen while the roster says there is one. */
  private syncScreen(): void {
    const gmId = this.opts.gmId;
    if (this.opts.gm || !gmId) return;
    this.room.watchScreen(this.phase === 'in' && this.screenOn && this.gmPresent ? gmId : null);
  }

  // --- chat ---

  /** The messages this page shows. */
  chatView(): ChatItem[] {
    if (!this.opts.gm) return this.chat;
    const me = this.opts.id;
    return this.chat.flatMap((it) => viewFor(it, me, me) ?? []);
  }

  /** Whether this page can write in the chat right now. */
  get canSay(): boolean {
    if (this.opts.gm) return true;
    if (this.phase !== 'in' || this.opts.watch || !this.gmPresent) return false;
    // After a GM reload the old roster still says "in", but the new GM page has not let
    // this page in yet and would drop the message: wait for its own roster.
    return this.room.peers.get(this.opts.gmId!)?.uuid === this.rosterUuid;
  }

  /** The connection of the GM page the last roster came from. */
  private rosterUuid: string | undefined;

  /** The people a private message can go to: the GM and the players, without this page. */
  chatPeople(): { id: string; name: string }[] {
    const out: { id: string; name: string }[] = [];
    const gmId = this.gmId;
    if (gmId && gmId !== this.opts.id) out.push({ id: gmId, name: this.gmName });
    for (const e of this.roster.values()) if (e.role === 'player' && e.id !== this.opts.id) out.push({ id: e.id, name: e.name });
    return out;
  }

  private said = 0;
  /**
   * A private message from a player says whether this chat showed "the GM can read private
   * messages" as it was sent (N9), so the GM's page never shows the GM a message whose
   * sender was still promised privacy.
   */
  private gmReadsMark(to?: string): { gmReads?: true } {
    return !this.opts.gm && to && this.showPrivate ? { gmReads: true } : {};
  }
  /** Send a message or ask for a roll. Returns false when it could not be sent. */
  say(draft: Draft, to?: string): boolean {
    if (draft.kind !== 'text' && draft.kind !== 'roll') return false;
    if (!this.canSay) return false;
    const body = {
      t: 'say' as const,
      id: `${Date.now().toString(36)}${(this.said++).toString(36)}`,
      to: draft.kind === 'text' ? to || undefined : undefined,
      ...(draft.kind === 'text' ? { text: draft.text } : { roll: draft.expr, blind: draft.blind || undefined }),
      ...(draft.kind === 'text' ? this.gmReadsMark(to) : {}),
    };
    const msg = make<SayMsg>(this.opts.id, body);
    if (this.opts.gm) {
      void this.accept(msg);
      return true;
    }
    const uuid = this.opts.gmId ? this.room.peers.get(this.opts.gmId)?.uuid : undefined;
    if (!uuid) return false;
    // To the GM only; the GM's page passes it on (see chat.ts for why).
    this.room.send(msg, uuid);
    return true;
  }

  // --- pictures in the chat ---

  /** Pictures this page has, or is fetching, by chat message ID. */
  private readonly media = new Map<string, MediaState & { blob?: Blob; parts?: string[]; got?: number; at?: number }>();
  /** Pictures this page sent, by its own message number, so it need not fetch them back. */
  private readonly sent = new Map<string, Blob>();
  /** GM: pictures being received from players, by sender. One at a time per person. */
  private readonly uploads = new Map<string, { msg: SayMsg; parts: string[]; got: number; gmOn: boolean }>();

  /**
   * Send a picture. It travels like any chat message, through the GM's page, in small
   * pieces. Returns false when it could not be sent.
   */
  sayImage(blob: Blob, image: ChatImage, to?: string): boolean {
    if (blob.size > MAX_IMAGE_BYTES) return false;
    return this.sayAttached(blob, { image: { ...image, bytes: blob.size, type: blob.type, file: undefined } }, to);
  }

  /**
   * Send a file that is not a picture (N4): the same way as a picture, as a chip that
   * people download. Returns false when it could not be sent.
   */
  sayFile(blob: Blob, name: string, to?: string): boolean {
    if (blob.size === 0 || blob.size > MAX_FILE_BYTES) return false;
    return this.sayAttached(blob, { file: { name: safeFileName(name), type: safeType(blob.type), bytes: blob.size } }, to);
  }

  private sayAttached(blob: Blob, what: { image: ChatImage } | { file: ChatFile }, to?: string): boolean {
    if (!this.canSay) return false;
    const id = `${Date.now().toString(36)}${(this.said++).toString(36)}`;
    const msg = make<SayMsg>(this.opts.id, { t: 'say', id, to: to || undefined, ...what, ...this.gmReadsMark(to) });
    this.sent.set(id, blob);
    if (this.opts.gm) {
      void this.accept(msg, blob);
      return true;
    }
    const uuid = this.opts.gmId ? this.room.peers.get(this.opts.gmId)?.uuid : undefined;
    if (!uuid) return false;
    this.room.send(msg, uuid);
    void this.sendParts(blob, id, uuid);
    return true;
  }

  private async sendParts(blob: Blob, id: string, uuid: string): Promise<void> {
    const b64 = await blobToBase64(blob);
    const n = Math.ceil(b64.length / PART_CHARS);
    for (let i = 0; i < n; i++) {
      this.room.send(make<PartMsg>(this.opts.id, { t: 'part', id, i, n, data: b64.slice(i * PART_CHARS, (i + 1) * PART_CHARS) }), uuid);
      // A breath every few pieces, so a big picture does not push the voices aside.
      if (i % 8 === 7) await new Promise((r) => setTimeout(r, 10));
    }
  }

  /** The picture or file of a chat message, as far as this page has it. Call openMedia() to fetch it. */
  mediaOf(itemId: string): MediaState | undefined {
    return this.media.get(itemId);
  }

  /** The bytes of a chat file or picture that is here, for a download. */
  mediaBlob(itemId: string): Blob | undefined {
    return this.media.get(itemId)?.blob;
  }

  /** Someone opened a picture or downloads a file: fetch it from the GM's page unless it is already here. */
  openMedia(itemId: string): void {
    const have = this.media.get(itemId);
    if (have && (have.state === 'ready' || have.state === 'gone' || (have.state === 'loading' && Date.now() - (have.at ?? 0) < MEDIA_TIMEOUT_MS))) return;
    const item = this.chat.find((it) => it.id === itemId);
    const what = item && attached(item);
    if (!item || !what) return;
    // This page sent it: no need to fetch.
    const own = item.from === this.opts.id ? this.sent.get(itemId.slice(this.opts.id.length + 1)) : undefined;
    if (own) return this.haveMedia(itemId, own);
    this.media.set(itemId, { state: 'loading', at: Date.now() });
    this.emit();
    const gm = this.opts.gm;
    if (gm) {
      const file = what.file;
      // No file (the log was off) or no such file: this page will not get it back.
      void (file && gm.loadMedia ? gm.loadMedia(file) : Promise.resolve(null)).then((blob) => {
        if (blob) this.haveMedia(itemId, blob);
        else this.failMedia(itemId, 'gone');
      }, () => this.failMedia(itemId));
      return;
    }
    const uuid = this.opts.gmId ? this.room.peers.get(this.opts.gmId)?.uuid : undefined;
    if (!uuid) return this.failMedia(itemId);
    this.room.send(make<GetMsg>(this.opts.id, { t: 'get', id: itemId }), uuid);
    this.watchMedia(itemId, MEDIA_TIMEOUT_MS);
  }

  /**
   * A fetch that hears nothing for MEDIA_TIMEOUT_MS is given up: a GM page from before
   * "gone" says nothing about a picture it does not have, and pieces can be lost.
   */
  private watchMedia(itemId: string, wait: number): void {
    setTimeout(() => {
      const m = this.media.get(itemId);
      if (m?.state !== 'loading') return;
      const left = MEDIA_TIMEOUT_MS - (Date.now() - (m.at ?? 0));
      if (left <= 0) this.failMedia(itemId);
      else this.watchMedia(itemId, left);
    }, wait);
  }

  private haveMedia(itemId: string, blob: Blob): void {
    this.media.set(itemId, { state: 'ready', url: URL.createObjectURL(blob), blob });
    this.emit();
  }

  private failMedia(itemId: string, state: 'failed' | 'gone' = 'failed'): void {
    this.media.set(itemId, { state });
    this.emit();
  }

  /** A piece of a picture arrived. On the GM's page: an upload. Elsewhere: a picture this page asked for. */
  private takePart(msg: PartMsg): void {
    if (this.opts.gm) {
      const up = this.uploads.get(msg.from);
      if (!up || up.msg.id !== msg.id || msg.n !== up.parts.length || up.parts[msg.i] !== undefined) return;
      up.parts[msg.i] = msg.data;
      if (++up.got < up.parts.length) return;
      this.uploads.delete(msg.from);
      let blob: Blob;
      try {
        blob = base64ToBlob(up.parts.join(''), attached(up.msg)!.type);
      } catch {
        return;
      }
      if (blob.size > (up.msg.image ? MAX_IMAGE_BYTES : MAX_FILE_BYTES)) return;
      void this.accept(up.msg, blob, up.gmOn);
      return;
    }
    const m = this.media.get(msg.id);
    if (!m || m.state !== 'loading') return;
    m.parts ??= new Array<string>(msg.n);
    if (m.parts.length !== msg.n || m.parts[msg.i] !== undefined) return;
    m.parts[msg.i] = msg.data;
    m.got = (m.got ?? 0) + 1;
    m.at = Date.now();
    if (m.got < msg.n) return;
    const item = this.chat.find((it) => it.id === msg.id);
    const type = item && attached(item)?.type;
    try {
      if (!type) throw new Error('no such message');
      this.haveMedia(msg.id, base64ToBlob(m.parts.join(''), type));
    } catch {
      this.failMedia(msg.id);
    }
  }

  /** GM: a page asks for the picture of a message. Only for messages that page may see. */
  private async serveMedia(msg: GetMsg, uuid: string): Promise<void> {
    const gm = this.opts.gm;
    if (!gm || !this.roster.has(msg.from)) return;
    const item = this.chat.find((it) => it.id === msg.id);
    // Unknown here (a reload with the log off empties the chat), not this page's to see, or
    // not kept: the same short answer for each, so it tells nothing about other messages,
    // and the asking page stops waiting.
    const gone = () => this.room.send(make<GoneMsg>(this.opts.id, { t: 'gone', id: msg.id }), uuid);
    const what = item && attached(item);
    if (!item || !what || !viewFor(item, msg.from, this.opts.id)) return gone();
    let blob = this.media.get(item.id)?.blob ?? null;
    if (!blob && what.file && gm.loadMedia) blob = await gm.loadMedia(what.file).catch(() => null);
    if (!blob) return gone();
    const b64 = await blobToBase64(blob);
    const n = Math.ceil(b64.length / PART_CHARS);
    for (let i = 0; i < n; i++) {
      this.room.send(make<PartMsg>(this.opts.id, { t: 'part', id: item.id, i, n, data: b64.slice(i * PART_CHARS, (i + 1) * PART_CHARS) }), uuid);
      if (i % 8 === 7) await new Promise((r) => setTimeout(r, 10));
    }
  }

  /** GM: show everyone the result of a blind or secret roll. */
  reveal(id: string): void {
    const gm = this.opts.gm;
    const item = this.chat.find((it) => it.id === id);
    if (!gm || !item?.roll?.blind || item.roll.revealed) return;
    const next = { ...item, roll: { ...item.roll, revealed: true } };
    this.chat = upsert(this.chat, [next]);
    this.log({ type: 'reveal', id });
    this.deliver(next);
    this.emit();
  }

  /** GM: a message arrived (or the GM wrote one). Check it, roll if asked, log it, pass it on. */
  private async accept(msg: SayMsg, picture?: Blob, gmOnAtArrival?: boolean): Promise<void> {
    const gm = this.opts.gm;
    if (!gm) return;
    // Whether the GM reads private messages is decided when the message arrives (for a
    // picture: when it is announced), not when it is finished, so ticking the box while a
    // picture is still coming in does not show it to the GM (N9).
    const gmOn = gmOnAtArrival ?? !!gm.game()?.showPrivate;
    const me = this.opts.id;
    const nameOf = (id: string) => (id === me ? this.gmName : this.roster.get(id)?.name);
    const mayTalk = (id: string) => id === me || this.roster.get(id)?.role === 'player';
    // Spectators only read (see DEV-PLAN, M3), and a private message needs a real person.
    if (!mayTalk(msg.from)) return;
    const id = `${msg.from}:${msg.id}`;
    if (this.chat.some((it) => it.id === id)) return;
    let to = msg.to;
    if (to !== undefined && (to === msg.from || !mayTalk(to))) return;
    const what = attached(msg);
    if (what && !picture) {
      // A player announced a picture or a file: its pieces follow. The message appears when all are here.
      this.uploads.set(msg.from, { msg, parts: new Array<string>(partsFor(what.bytes)), got: 0, gmOn });
      return;
    }
    const item: ChatItem = { id, at: Date.now(), from: msg.from, name: nameOf(msg.from) ?? '?' };
    if (msg.roll !== undefined) {
      // A roll never follows "To" (GM, 2026-12-17): /r is for everyone, /br for the GM's
      // eyes. Enforced here as well as in the input, so an old page cannot do otherwise.
      to = undefined;
      try {
        const r = await rollDice(msg.roll);
        item.roll = { expr: r.expr, detail: r.detail, total: r.total, ...(msg.blind ? { blind: true } : {}) };
      } catch (e) {
        // Told to the sender only, and not kept.
        const note: ChatItem = { ...item, to: msg.from, error: true, text: (e as Error).message };
        if (msg.from === me) this.chat = upsert(this.chat, [note]);
        else this.sendItems([note], msg.from);
        this.emit();
        return;
      }
      item.at = Date.now();
    } else if (msg.image && picture) {
      // Kept as a file with the game; the log line names the file (DEV-PLAN, M4). Without
      // a log (N3) it is kept in this page's memory only, which serves it to the others.
      const ext = picture.type.split('/')[1]?.replace('jpeg', 'jpg') ?? 'bin';
      const file = this.saveLog ? `${id.replace(/[^A-Za-z0-9_-]/g, '_')}.${ext}` : undefined;
      item.image = { ...msg.image, type: picture.type, bytes: picture.size, file };
      this.media.set(id, { state: 'ready', url: URL.createObjectURL(picture), blob: picture });
      if (file) {
        try {
          await gm.saveMedia?.(file, picture);
        } catch {
          /* the picture still reaches everyone now; it just will not survive a reload */
        }
      }
      item.at = Date.now();
    } else if (msg.file && picture) {
      // A file (N4): kept and named like a picture, with the extension of its own name
      // when that is plain, so the GM can open it from the folder; ".bin" otherwise.
      const file = this.saveLog ? `${id.replace(/[^A-Za-z0-9_-]/g, '_')}.${safeExt(msg.file.name)}` : undefined;
      item.file = { name: safeFileName(msg.file.name), type: safeType(picture.type || msg.file.type), bytes: picture.size, file };
      this.media.set(id, { state: 'ready', url: URL.createObjectURL(picture), blob: picture });
      if (file) {
        try {
          await gm.saveMedia?.(file, picture);
        } catch {
          /* it still reaches everyone now; it just will not survive a reload */
        }
      }
      item.at = Date.now();
    } else {
      item.text = msg.text;
    }
    if (to !== undefined) {
      item.to = to;
      item.toName = nameOf(to);
      // Between two players while the GM reads along (N9): the GM's chat shows it too.
      // Only when both agree: the GM's setting was on when it arrived, and the sender's
      // chat showed the notice when it was sent. Any race then keeps it private.
      if (msg.from !== me && to !== me && gmOn && msg.gmReads) item.gmSees = true;
    }
    this.chat = upsert(this.chat, [item]);
    this.log({ type: 'chat', item });
    this.deliver(item);
    this.emit();
  }

  /** GM: pass a message on to every admitted page that may see it. */
  private deliver(item: ChatItem): void {
    const me = this.opts.id;
    for (const [id, entry] of this.roster) {
      // A recording page shows no chat.
      if (entry.rec) continue;
      const view = viewFor(item, id, me);
      if (view) this.sendItems([view], id);
    }
  }

  private sendItems(items: ChatItem[], id: string): void {
    const uuid = this.room.peers.get(id)?.uuid;
    if (!uuid) return;
    // In small batches: one data-channel message has a size limit, and a picture's
    // preview makes a message much longer than a line of text.
    let batch: ChatItem[] = [];
    let size = 0;
    const flush = () => {
      if (batch.length) this.room.send(make<ChatMsg>(this.opts.id, { t: 'chat', items: batch }), uuid);
      batch = [];
      size = 0;
    };
    for (const it of items) {
      const weight = 300 + (it.text?.length ?? 0) + (it.image?.thumb.length ?? 0) + (it.file?.name.length ?? 0);
      if (batch.length >= 20 || size + weight > 48_000) flush();
      batch.push(it);
      size += weight;
    }
    flush();
  }

  /** GM: someone was just let in; give them the chat so far. */
  private sendHistory(id: string): void {
    const me = this.opts.id;
    if (this.roster.get(id)?.rec) return;
    const items = this.chat.filter((it) => !it.error).flatMap((it) => viewFor(it, id, me) ?? []);
    this.sendItems(items.slice(-HISTORY), id);
  }

  /** How this page shows itself; both can change while the table is open. */
  selfName: string;
  selfAvatar: string | undefined;

  /**
   * This page's name or picture changed during the session (Settings, or for the GM also
   * Game settings). Everyone sees it at once (GM, 2026-12-17); messages already in the
   * chat keep the old name. A player's new name goes to the GM's page, which decides how
   * it is shown, as it does on joining.
   */
  setProfile(name: string, avatar: string | undefined): void {
    if (!name.trim() || (name === this.selfName && avatar === this.selfAvatar)) return;
    const renamed = name !== this.selfName;
    this.selfName = name;
    this.selfAvatar = avatar;
    this.opts.name = name;
    this.room.setProfile(name, avatar);
    if (this.opts.gm) {
      this.gmName = name;
      this.sendRoster();
    } else if (renamed && this.phase === 'in') {
      this.sayHello();
    }
    this.emit();
  }

  /** To the GM only: the key must not reach the other players. */
  private sayHello(): void {
    const gm = this.opts.gmId ? this.room.peers.get(this.opts.gmId) : undefined;
    if (!gm?.uuid) return;
    this.room.send(make<HelloMsg>(this.opts.id, {
      t: 'hello', key: this.opts.key ?? '', name: this.opts.name, guest: this.opts.guest,
    }), gm.uuid);
  }

  // --- GM actions ---

  /** Remove someone for the rest of this session. */
  remove(id: string): void {
    if (!this.opts.gm) return;
    this.removedIds.add(id);
    const who = this.roster.get(id);
    if (who) this.log({ type: 'remove', id, name: who.name, role: who.role });
    const uuid = this.room.peers.get(id)?.uuid;
    if (uuid) this.room.send(make<DeniedMsg>(this.opts.id, { t: 'denied', reason: 'removed' }), uuid);
    if (this.roster.delete(id)) this.sendRoster();
    this.emit();
  }

  /** End the session for everyone. */
  async end(): Promise<void> {
    if (this.opts.gm) {
      if (this.screenOn) {
        this.screenOn = false;
        this.log({ type: 'share', on: false });
      }
      this.room.send(make<EndMsg>(this.opts.id, { t: 'end' }));
      this.log({ type: 'end', game: this.opts.gm.game().name });
    }
    this.phase = 'ended';
    await this.room.leave();
    this.emit();
  }

  /** The game changed in Game settings: people whose link no longer holds are put out. */
  recheck(): void {
    const gm = this.opts.gm;
    if (!gm) return;
    const game = gm.game();
    let changed = false;
    for (const [id, entry] of this.roster) {
      const guestId = this.guests.get(id);
      const stillThere = guestId
        ? game.guestLinks.some((g) => g.id === guestId && g.key === this.keys.get(id) && g.role === entry.role)
        : game.players.some((p) => p.id === id && p.key === this.keys.get(id));
      if (stillThere) continue;
      const uuid = this.room.peers.get(id)?.uuid;
      if (uuid) this.room.send(make<DeniedMsg>(this.opts.id, { t: 'denied', reason: 'link' }), uuid);
      this.roster.delete(id);
      changed = true;
    }
    // The theme or a switch for everyone was changed in Game settings: tell the table now.
    if (changed || game.theme !== this.enforcedTheme || !!game.bigAvatars !== this.bigAvatars || (game.quality ?? 'auto') !== this.quality || !!game.showPrivate !== this.showPrivate) {
      this.sendRoster();
      this.emit();
    }
  }

  // --- internals ---

  /** The key and guest link each admitted page came in with, for recheck(). */
  private readonly keys = new Map<string, string>();
  private readonly guests = new Map<string, string>();

  private log(event: LogEvent): void {
    // With "Save full game log" off, nothing at all is written (N3): "off" must mean off,
    // or the folder would still hold private messages.
    if (this.opts.gm && this.startedAt !== null && this.saveLog) this.opts.gm.log(this.startedAt, event);
  }

  private emit(): void {
    for (const fn of this.listeners) fn();
  }

  private sendRoster(uuid?: string): void {
    if (!this.opts.gm || this.startedAt === null) return;
    const theme = this.opts.gm.game()?.theme;
    const big = !!this.opts.gm.game()?.bigAvatars;
    const quality = this.opts.gm.game()?.quality;
    const showPrivate = !!this.opts.gm.game()?.showPrivate;
    this.showPrivate = showPrivate;
    this.enforcedTheme = theme;
    this.bigAvatars = big;
    this.quality = quality ?? 'auto';
    this.applyCaps();
    this.room.send(make<RosterMsg>(this.opts.id, {
      t: 'roster', startedAt: this.startedAt, gmName: this.gmName, people: [...this.roster.values()],
      ...(this.screenOn ? { screen: true } : {}),
      ...(theme ? { theme } : {}),
      ...(big ? { big: true } : {}),
      ...(quality ? { quality } : {}),
      ...(showPrivate ? { showPrivate: true as const } : {}),
      ...(this.saveLog ? {} : { noLog: true as const }),
    }), uuid);
  }

  /** GM: someone on the roster is no longer connected. */
  private prune(): void {
    let changed = false;
    for (const [id, entry] of this.roster) {
      if (!this.room.peers.has(id)) {
        this.log({ type: 'leave', id, name: entry.name, role: entry.role });
        this.roster.delete(id);
        changed = true;
      }
    }
    if (changed) this.sendRoster();
  }

  private tick(): void {
    this.ticks++;
    if (this.opts.gm) {
      // Repeating the roster costs little and heals any page that missed a change.
      if (this.ticks % 2 === 0) this.sendRoster();
      return;
    }
    if (this.phase === 'waiting' && this.opts.gmId) this.sayHello();
    // Also tries again when a share that should be there has not arrived.
    this.syncScreen();
  }

  private receive(msg: Msg, uuid: string): void {
    const gm = this.opts.gm;
    if (gm) {
      if (msg.t === 'say') return void this.accept(msg);
      if (msg.t === 'part') return this.takePart(msg);
      if (msg.t === 'get') return void this.serveMedia(msg, uuid);
      if (msg.t !== 'hello') return;
      const result = admit(gm.game(), this.removedIds, { from: msg.from, key: msg.key, name: msg.name, guest: msg.guest });
      if (!result.ok) {
        this.room.send(make<DeniedMsg>(this.opts.id, { t: 'denied', reason: result.reason }), uuid);
        return;
      }
      const known = this.roster.get(msg.from);
      if (known && known.name === result.name && known.role === result.role) return this.sendRoster(uuid);
      if (known && known.role === result.role && this.keys.get(msg.from) === msg.key) {
        // Already at the table: they changed their name in Settings.
        this.roster.set(msg.from, { ...known, name: result.name });
        if (result.playerId) gm.seen(result.playerId, result.name, this.saveLog);
        this.log({ type: 'rename', id: msg.from, name: result.name, role: result.role });
        this.sendRoster();
        this.emit();
        return;
      }
      this.roster.set(msg.from, { id: msg.from, name: result.name, role: result.role, ...(result.rec ? { rec: true as const } : {}) });
      this.keys.set(msg.from, msg.key);
      if (msg.guest) this.guests.set(msg.from, msg.guest);
      else this.guests.delete(msg.from);
      if (result.playerId) gm.seen(result.playerId, result.name, this.saveLog);
      this.log({ type: 'join', id: msg.from, name: result.name, role: result.role });
      this.sendRoster();
      this.sendHistory(msg.from);
      this.emit();
      return;
    }

    // A player's page listens to the GM only.
    if (!this.opts.gmId || msg.from !== this.opts.gmId) return;
    if (msg.t === 'roster') {
      this.rosterUuid = uuid;
      this.startedAt = msg.startedAt;
      this.gmName = msg.gmName;
      this.screenOn = !!msg.screen;
      this.enforcedTheme = msg.theme;
      this.bigAvatars = !!msg.big;
      this.quality = msg.quality ?? 'auto';
      this.showPrivate = !!msg.showPrivate;
      this.noLog = !!msg.noLog;
      this.roster.clear();
      for (const e of msg.people) this.roster.set(e.id, e);
      this.applyCaps();
      if (this.phase === 'waiting' || this.phase === 'in') {
        this.phase = this.roster.has(this.opts.id) ? 'in' : 'waiting';
      }
      this.syncScreen();
      this.emit();
    } else if (msg.t === 'chat') {
      this.chat = upsert(this.chat, msg.items);
      this.emit();
    } else if (msg.t === 'part') {
      this.takePart(msg);
    } else if (msg.t === 'gone') {
      if (this.media.get(msg.id)?.state === 'loading') this.failMedia(msg.id, 'gone');
    } else if (msg.t === 'denied') {
      this.phase = msg.reason === 'removed' ? 'removed' : 'denied';
      void this.room.leave();
      this.emit();
    } else if (msg.t === 'end') {
      this.phase = 'ended';
      void this.room.leave();
      this.emit();
    }
  }
}
