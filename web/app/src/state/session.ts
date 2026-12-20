import { GuestApproval, type JoinRequest } from './guestApproval';
// One connection to a game table can span multiple play sessions. A live GM
// admits players, guests and recording pages. In the GM's absence, permanent
// players can also verify each other's signed personal invitations. Access
// checks govern the app UI and messages. Room credentials still grant access
// to the underlying media transport. Free test rooms use neither roster.

import { INK_CHUNK, InkHistory, InkReceiver, emptyLayer, type Edit } from './marks';
import type { RelayMsg, MarksMsg, EditMsg, InkRequest } from '../protocol/messages';
import { priority } from '../rtc/bandwidth';
import { TableClock, CHECK_MS, EMPTY_MS, GM_AWAY_MS } from './tableClock';
import { SeatPeers } from './seatPeers';
import { ChatDelivery } from './chatDelivery';
import { ArchiveFeed, SeatArchive, forSeat, recordLine, type RecordLine } from './archive';
import type { ChatAckMsg, DeleteMsg, SpectatorMsg, SyncMsg, CaptureMsg } from '../protocol/messages';
import { Capture } from './capture';
import type { SeatRule } from './access';
import { BoardSaves } from './boardSaves';
import { make, type AccessMsg, type ApprovalMsg, type PresenceMsg, type TableChatMsg, type BoardAckMsg, type BoardGetMsg, type BoardMsg, type BoardViewMsg, type ChatMsg, type FilePartMsg, type FileReqMsg, type FileResMsg, type DeniedMsg, type EndMsg, type GetMsg, type GoneMsg, type HelloMsg, type Msg, type MuteMsg, type PartMsg, type PicGetMsg, type PicPartMsg, type RingMsg, type RosterEntry, type RosterMsg, type SayMsg, type SeatsMsg } from '../protocol/messages';
import type { RoomWant } from '../protocol/link';
import { captureScreen } from '../rtc/media';
import { audioQuality, type Quality, type VideoRequest } from '../rtc/quality';
import { Room, type Peer } from '../rtc/room';
import { MAX_TEXT, base64ToBlob, blobToBase64, historyBatches, MAX_FILE_BYTES, MAX_IMAGE_BYTES, PART_CHARS, partsFor, safeExt, safeFileName, safeType, upsert, viewFor, type ChatFile, type ChatImage, type ChatItem, type Draft, type LogEvent } from './chat';
import { roll as rollDice } from './dice';
import { admit, savesLog, type Game } from './game';
import { BoardClient, BoardHost } from './board';
import { BigPictures, largeFor, pictureKey } from './bigPicture';
import { Copies } from './copies';
import { features } from '../config';
import { Replicas } from './replicas';
import { CopyQueue } from './copyQueue';
import { PersonalFiles } from './personalFiles';
import { allowed, errorText, cleanName, FilesHost, freeName, GM_FILES, kindOf, sentMax, typeOf, validName, type FileDisk, type FileEntry, type FileError, type FileReq, type FileResult } from './files';

/** The chat line of "Break's over: call everyone back" (N5). */
export const BELL_TEXT = "🔔 Break's over: back to the table, please!";
/** The GM's custom theme colours (N7), only with a base theme to go over. */
const customOf = (game: Game | undefined) => (game?.theme && game.themeCustom ? { accent: game.themeCustom.accent, tint: game.themeCustom.tint } : undefined);
/** An error in words, also when it is not an Error object. */
/** A picture being fetched that gets no piece for this long is given up, so the lightbox can offer "Try again". */
export const MEDIA_TIMEOUT_MS = 20_000;
const why = (err: unknown) => (err as Error)?.message || String(err ?? 'unknown reason');
/** The type that means "just bytes": what a chat file is kept as, whatever its sender called it. */
const OCTET = 'application/octet-stream';
/** The start of a saved attachment's name in the game's media folder: the message ID, made plain. */
const diskName = (id: string) => id.replace(/[^A-Za-z0-9_-]/g, '_');
/** What travels in pieces with a message or chat item: its picture or its file (N4). */
const attached = (m: { image?: ChatImage; file?: ChatFile }) => m.image ?? m.file;

/** What the GM's page brings to a session. */
export interface GmSide {
  /** The game as it is now; Game settings can change it while the table is open. */
  game(): Game;
  /** A player was let in: remember the name they use and when. */
  seen(playerId: string, name: string, logged: boolean): void;
  /** Something happened that belongs in the session log. */
  log(startedAt: number, event: LogEvent, line: RecordLine): void;
  archive?: RecordLine[];
  /** Keep a chat picture as a file with the game. */
  saveMedia?(file: string, blob: Blob): Promise<void>;
  /** Read a chat picture back; null when it is not there. */
  loadMedia?(file: string): Promise<Blob | null>;
  /** Keep the board (N10) as games/<id>/board.excalidraw. Not part of the log: written whatever "Save full game log" says. */
  saveBoard?(text: string): Promise<void>;
  /** The saved board, or null when there is none. */
  loadBoard?(): Promise<string | null>;
  /** Copy a saved board that could not be read aside, next to it; returns the copy's file name. */
  setAsideBoard?(text: string, reason?: 'before-restore'): Promise<string>;
  /** GM workspace including read-only sources for legacy imports. */
  files?: FileDisk;
}

/** A file request that did not go through, with the reason (and the file as it is now, for "changed" and "exists"). */
export class FileProblem extends Error {
  constructor(readonly code: FileError, readonly entry?: FileEntry) {
    super(code);
  }
}
/** GM: requests one player's page may have waiting in its folder's queue; more are answered "busy" (review of N11). */
export const MAX_QUEUED = 20;
/** A file request (or a read's pieces) that hears nothing for this long is given up. */
export const FILE_TIMEOUT_MS = 20_000;

/**
 * A chat picture on this page: being fetched, here (as an address an <img> can show), not
 * fetched this time (failed: try again), or not kept by the GM's page any more (gone).
 */
export interface MediaState { state: 'loading' | 'ready' | 'failed' | 'gone'; url?: string }

export interface SessionOptions {
  saveData?: boolean;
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
  /** Only the Start action or a recovered session starts the clock. */
  start?: boolean;
  lastSeen?: number;
  pin?: string;
  proof?: SeatRule;
  seatSecret?: string;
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
  /** GM only: the board was shown before this page was reloaded (N10); it is shown again. */
  board?: boolean;
  /** Tests: share a drawn picture instead of asking the browser for a screen. */
  fake?: boolean;
  /** What to fetch from the room (recording pages); absent: everything. */
  want?: RoomWant;
  receive?: VideoRequest;
  sendLimit?: VideoRequest;
}

export type Phase =
  /** No GM in the link: everyone sees everyone. */
  | 'free'
  /** Not on the roster yet. */
  | 'waiting'
  | 'in'
  | 'declined'
  | 'denied'
  | 'removed'
  | 'ended';

/** The key a page announces for its large picture: only when this browser has one for the small picture it shows. */
const picOf = (avatar: string | undefined) => (avatar && largeFor(avatar) ? pictureKey(avatar) : undefined);

export class Session {
  readonly room: Room;
  readonly capture?: Capture;
  phase: Phase;
  private readonly clock: TableClock;
  private readonly seatsOffline?: SeatPeers;
  private checkSince = 0;
  checking = false;
  gmWarning = false;
  get startedAt() { return this.clock.startedAt; }
  private earlier: ChatItem[] = [];
  private readonly sentPresence = new Map<string, number>();
  private lastRules?: SeatRule[];
  private readonly sentRules = new Map<string, { at: number; rules: SeatRule[] }>();
  gmName = 'GM';
  /** People the GM let in, by stream ID. On the GM's page this is the source of truth. */
  readonly roster = new Map<string, RosterEntry>();

  /**
   * The chat. On the GM's page this is everything (private messages between players
   * too, for the log); chatView() gives what this page may show.
   */
  chat: ChatItem[] = [];

  /** Fixed for one session. Between sessions no archive is written. */
  saveLog = false;

  private readonly listeners = new Set<() => void>();
  private readonly removedIds = new Set<string>();
  private ticks = 0;

  readonly boardSaves: BoardSaves;

  constructor(private readonly opts: SessionOptions) {
    this.boardSaves = new BoardSaves(JSON.stringify([opts.room, opts.id]), text => this.saveBoardFile(text));
    this.room = new Room({ room: opts.room, password: opts.password, id: opts.id, name: opts.name, avatar: opts.avatar, pic: picOf(opts.avatar), watch: opts.watch, want: opts.want, receive: opts.receive, sendLimit: opts.sendLimit, saveData: opts.saveData, waitForSession: !!(opts.guest || opts.watch),
      seat: !opts.gm && opts.proof && opts.seatSecret && opts.proof.id === opts.id
        ? {proof:opts.proof, secret:opts.seatSecret} : undefined });
    this.room.onRelay = () => {
      if (this.isGm) this.sendRoster();
      else this.ackRelay();
      this.emit();
    };
    this.phase = opts.gm ? 'in' : opts.gmId ? 'waiting' : 'free';
    const regular = !opts.gm && opts.gmId && !opts.watch && !opts.guest;
    this.clock = new TableClock(regular || opts.gm ? 'table.clock.' + JSON.stringify([opts.room, opts.id]) : undefined);
    this.clock.recover(Date.now(), !!regular);
    this.selfName = opts.name;
    this.selfAvatar = opts.avatar;
    if (opts.gm) {
      if (opts.startedAt) this.feed.reset((opts.gm.archive ?? []).filter(l => l.period === opts.startedAt).map(l => forSeat(l, opts.id)));
      // An older GM tab cannot undo an explicit End recorded in this browser.
      const resuming = opts.startedAt !== undefined && opts.startedAt > this.clock.closed;
      if (resuming && opts.lastSeen !== undefined && Date.now() - opts.lastSeen >= EMPTY_MS) {
        // An old browser heartbeat alone cannot distinguish an empty table from
        // players continuing the same session while the GM was disconnected.
        this.checking = true;
      } else if (opts.start || resuming) {
        this.clock.begin(opts.startedAt ?? Math.max(Date.now(), this.clock.closed + 1), Date.now());
        this.saveLog = opts.saveLog ?? savesLog(opts.gm.game());
      }
      this.gmName = opts.name;
      if (this.startedAt !== null) this.chat = opts.history ?? [];
      this.enforcedTheme = opts.gm.game()?.theme;
      this.customTheme = customOf(opts.gm.game());
      this.bigAvatars = !!opts.gm.game()?.bigAvatars;
      this.quality = opts.gm.game()?.quality ?? 'auto';
      this.room.audioQuality = audioQuality(opts.gm.game()?.audioQuality);
      this.room.priority = priority(opts.gm.game()?.priority);
      this.recCall = opts.gm.game()?.recQuality === 'call';
      this.showPrivate = !!opts.gm.game()?.showPrivate;
      this.boardOn = this.startedAt !== null && !!opts.board;
      this.filesHost = opts.gm.files ? new FilesHost(opts.gm.files) : null;
      if (resuming) this.log({ type: 'resume', game: opts.gm.game().name, lastSeen: opts.lastSeen });
      else this.log({ type: 'start', game: opts.gm.game().name });
    }
    if (!opts.gm && opts.gmId && !opts.watch && !opts.guest) {
      this.archive = new SeatArchive(JSON.stringify([opts.room, opts.id]), () => this.emit());
      this.personal = new PersonalFiles(opts.room, opts.id, () => this.emit(), () => this.fileQueues.get(opts.id)?.tail);
      if (opts.pin && opts.proof && opts.seatSecret && opts.key) {
        this.checking = true;
        this.seatsOffline = new SeatPeers({
          room: opts.room, password: opts.password ?? '', gmId: opts.gmId, id: opts.id, key: opts.key,
          pin: opts.pin, proof: opts.proof, seatSecret: opts.seatSecret,
        }, {
          name: () => this.selfName,
          uuid: id => this.room.peers.get(id)?.uuid ?? undefined,
          send: (msg, uuid) => this.room.send(msg, uuid),
          changed: () => this.syncPermanentPeers(),
          denied: () => this.reject('denied'),
        });
      }
    }
    if (features.browserRecording && (opts.gm || regular)) {
      const gm = opts.gm ? opts.id : opts.gmId!;
      this.capture = new Capture(JSON.stringify([opts.room, opts.id]), opts.id, gm, {
        period: () => this.phase === 'in' && !this.checking ? this.startedAt : null,
        peers: () => (opts.gm ? this.seats().map(s => s.id) : [gm])
          .filter(id => this.connected(id) && this.seatConnection(id)),
        streams: () => ({ personal: this.room.outgoing, screen: this.room.localScreen, music: this.room.localMusic }),
        saveData: () => this.saveData,
        congested: () => this.room.budget?.reduced ?? false,
        send: (id, body) => {
          const uuid = this.seatConnection(id);
          return !!uuid && (this.room.buffered(uuid) ?? 0) <= 128_000 &&
            this.room.trySend(make<CaptureMsg>(opts.id, { t: 'capture', ...body }), uuid);
        },
        changed: () => this.emit(),
      });
    }
    if (this.filesHost || this.personal) {
      const mobile = !!this.personal && typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
      if (features.peerSync) this.sync = new Replicas(JSON.stringify([opts.room, opts.id]), opts.gm ? 'gm' : 'player', mobile, {
        ready: () => this.filesReachable && !this.personal?.busy,
        savingData: () => this.saveData,
        congested: () => this.room.budget?.reduced ?? false,
        peers: () => this.copyRecipients().filter(p => p.online).map(p => p.id),
        list: () => this.fileList(),
        read: async name => (await this.fileRead(name)).blob,
        save: async (name, blob) => {
          const entry = await this.saveCopy(name, blob);
          this.filesRevision++;
          this.emit();
          return entry.name;
        },
        send: (id, body) => {
          const uuid = this.copyConnection(id);
          return !!uuid && (this.room.buffered(uuid) ?? 0) <= 128_000 &&
            this.room.trySend(make<SyncMsg>(opts.id, { t: 'sync', ...body }), uuid);
        },
        changed: () => this.emit(),
      });
      this.copies = new Copies(opts.id, new CopyQueue(JSON.stringify([opts.room, opts.id])), {
        online: id => !!this.copyConnection(id),
        ready: () => this.filesReachable && !this.personal?.busy,
        saveData: () => this.saveData,
        send: (id, msg) => {
          const uuid = this.copyConnection(id);
          return !!uuid && (this.room.buffered(uuid) ?? 0) <= 128_000 && this.room.trySend(msg, uuid);
        },
        save: async (name, blob) => {
          try {
            const saved = await this.saveCopy(name, blob);
            this.lastCopy = saved.name;
            this.filesRevision++;
            this.emit();
          } catch (e) {
            if (e instanceof FileProblem) throw new Error(errorText(e.code, name));
            throw e;
          }
        },
        changed: () => this.emit(),
      });
    }
    this.room.onChange = () => {
      if (this.opts.gm) this.prune();
      else {
        this.syncScreen();
        if (!this.gmPresent) {
          this.awaitingApproval = false;
          if (this.rosterUuid) {
            this.peerHistory.delete(this.rosterUuid);
            this.delivery.forget(this.opts.gmId!);
          }
          this.ink = '';
          this.layer = emptyLayer();
          this.rosterUuid = undefined;
          this.syncPermanentPeers();
        }
      }
      this.emit();
    };
    this.room.onMessage = (msg, uuid) => this.receive(msg, uuid);
    this.room.onTick = () => this.tick();
  }

  /** Called after the data channel is available, never while rendering React. */
  private async prepareSeat(): Promise<void> {
    await this.seatsOffline!.start();
    this.syncPermanentPeers();
  }

  relayOffer?: string;
  get canRelay() {
    return !!this.room.relay && this.phase === 'in' && this.startedAt !== null && !this.checking &&
      !this.saveData && (this.isGm || (!!this.personal && !!this.relayOffer && !this.opts.receive && this.gmPresent));
  }
  async startRelay(token: string) {
    if (!this.canRelay) return;
    const camera = this.isGm ? this.room.outgoing?.getVideoTracks()[0] : undefined;
    if (this.isGm && !camera?.enabled) return;
    const channel = this.isGm ? crypto.randomUUID().replaceAll('-','') : this.relayOffer!;
    await this.room.relay!.connect(channel, token, camera);
  }
  private ackRelay() {
    if (!this.rosterUuid || !this.relayOffer || !this.room.relay) return;
    this.room.send(make<RelayMsg>(this.opts.id, {
      t:'relay',channel:this.relayOffer,ready:this.room.relay.receiving,
    }), this.rosterUuid);
  }

  get isGm(): boolean { return !!this.opts.gm; }
  get gmId(): string | undefined { return this.opts.gm ? this.opts.id : this.opts.gmId; }
  /** True when the GM's page is connected (always, on the GM's own page). */
  get gmPresent(): boolean { return this.isGm || (!!this.opts.gmId && this.connected(this.opts.gmId)); }

  private connected(id: string): boolean {
    const peer = this.room.peers.get(id);
    return !!peer && peer.link !== 'recovering';
  }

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
      if (p.id === this.gmId) out.push({ ...p, name: this.gmName, stream:this.room.relay?.stream(p.stream) ?? p.stream });
      else {
        const entry = this.roster.get(p.id);
        if (entry?.role === 'player') out.push({ ...p, name: entry.name });
      }
    }
    return out;
  }

  spectators() {
    return [...this.roster.values()].filter(e => e.role === 'watch' && !e.rec);
  }
  watchers(): number { return this.spectators().length; }

  private commentary: ChatItem[] = [];
  private spectatorLog = false;
  get logsSpectators() { return this.logSaved && !!(this.opts.gm ? this.opts.gm.game().logSpectators : this.spectatorLog); }
  get canComment() {
    return this.canAskGm && this.startedAt !== null && (this.isGm ? this.watchers() > 0
      : !!this.opts.watch && this.spectators().some(p => p.id === this.opts.id));
  }

  comment(text: string, includeGm: boolean): boolean {
    if (!this.canComment || !text.trim() || text.length > MAX_TEXT || this.startedAt === null) return false;
    if (this.isGm) return this.relayComment(this.opts.id, this.gmName, text, true);
    return !!this.rosterUuid && this.room.trySend(make<SpectatorMsg>(this.opts.id, {
      t: 'spectators', period: this.startedAt, text, includeGm, logged: this.logsSpectators,
    }), this.rosterUuid);
  }

  private relayComment(from: string, name: string, text: string, includeGm: boolean) {
    const item: ChatItem = { from, name, text, at: Date.now(), id: 'watch:' + crypto.randomUUID(), spectators: includeGm ? 'gm' : 'only' };
    const targets = this.spectators().filter(p => this.admittedConnections.get(p.id) === this.room.peers.get(p.id)?.uuid);
    for (const p of targets) this.sendComment(item, p.id);
    this.commentary.push(item);
    if (this.logsSpectators) this.log({ type: 'spectators', item });
    this.emit();
    return true;
  }

  private sendComment(item: ChatItem, id: string) {
    const uuid = this.admittedConnections.get(id);
    if (!uuid || this.room.peers.get(id)?.uuid !== uuid || this.startedAt === null) return;
    const { from, name, at } = item;
    this.room.send(make<SpectatorMsg>(this.opts.id, {
      t: 'spectators', period: this.startedAt, text: item.text!, includeGm: item.spectators === 'gm',
      logged: this.logsSpectators, post: { id: item.id, from, name, at, deleted:item.deleted },
    }), uuid);
  }

  private hearComment(msg: SpectatorMsg, uuid: string) {
    if (this.phase !== 'in' || msg.period !== this.startedAt) return;
    if (this.isGm) {
      const author = this.roster.get(msg.from);
      if (author?.role !== 'watch' || author.rec || this.admittedConnections.get(msg.from) !== uuid || msg.post) return;
      if (!msg.logged && this.logsSpectators) return;
      return this.relayComment(author.id, author.name, msg.text, msg.includeGm);
    }
    if (!this.opts.watch || msg.from !== this.gmId || this.rosterUuid !== uuid || !msg.post || this.roster.get(this.opts.id)?.rec) return;
    const { id, from, name, at } = msg.post;
    this.commentary = upsert(this.commentary, [{id, from, name, at, text:msg.text,
      deleted:msg.post.deleted === true ? true : undefined, spectators:msg.includeGm ? 'gm' : 'only'}]);
    this.emit();
  }

  /** Room video quality, as the GM set it for this game (N1). */
  quality: Quality = 'auto';
  /** Recording pages get the call's quality instead of the best (the GM's switch on "Record everything"). */
  recCall = false;

  /**
   * Each sender applies the GM's call settings. Recording overrides affect only video.
   */
  private applyCaps(): void {
    const recorders = new Set<string>();
    // With "same as the call" a recording page is a viewer like any other: counted, and capped like one.
    for (const e of this.roster.values()) if (e.rec) recorders.add(e.id);
    const live = new Map<string, VideoRequest>();
    if (features.liveStreamReconfiguration) {
      for (const e of this.roster.values()) if (e.rec && e.liveVideo) live.set(e.id, e.liveVideo);
    }
    this.room.setCaps(this.quality, this.recCall ? new Set() : recorders, recorders, live);
  }

  updateRecordingSource(id: string, value?: VideoRequest) {
    const entry = this.roster.get(id);
    if (!features.liveStreamReconfiguration || !this.isGm || !entry?.rec) return;
    this.roster.set(id, { ...entry, liveVideo: value });
    this.sendRoster();
    this.emit();
  }

  // --- screen share ---

  /** True while the GM shares a screen (on a player's page: as the GM's roster says). */
  screenOn = false;
  /** Why the last attempt to share did not start, for the GM to read. */
  shareProblem: string | undefined;
  /** The theme the GM set for everyone, if any. */
  enforcedTheme: 'dark' | 'light' | undefined;
  /** The colours of the GM's custom theme over that base (N7), if it is custom. */
  customTheme: { accent: string; tint: string } | undefined;
  /** The GM's switch for this game: big pictures in tiles whose camera is off. */
  bigAvatars = false;
  /**
   * The GM reads private messages between players (N9). On the GM's page it follows
   * Game settings at once; elsewhere the roster says it, so every chat can say so.
   */
  showPrivate = false;
  /** Not on the GM's page: the roster said this session writes no log (N3). */
  private noLog = true;
  private archivePeriod?: number;
  readonly archive?: SeatArchive;
  /** Whether the GM's page saves this session's chat, so the chat can say so truthfully. */
  get logSaved(): boolean { return this.startedAt !== null && (this.opts.gm ? this.saveLog : !this.noLog); }

  /** The shared screen to show in the middle, when there is one. */
  get screenStream(): MediaStream | null {
    return this.opts.gm ? this.room.localScreen : this.screenOn ? this.room.screen : null;
  }

  /** GM: ask the browser for a screen, tab or window and send it to everyone. */
  async startShare(): Promise<void> {
    if (!this.opts.gm || this.startedAt === null || this.room.localScreen) return;
    const period = this.startedAt;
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
    if (period !== this.startedAt) {
      stream.getTracks().forEach(t => t.stop());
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
    if (period !== this.startedAt) return this.room.stopScreen();
    this.screenOn = true;
    // One thing in the middle at a time (item 73): the screen takes the board's place.
    this.closeBoard(false);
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

  // --- music (N12) ---

  /** True while the GM sends music (on a player's page: as the GM's roster says). */
  musicOn = false;
  /** GM: where the music comes from while it plays. */
  musicSource: 'device' | 'tab' | null = null;
  /** Why the last attempt to start music did not work, for the GM to read. */
  musicProblem: string | undefined;

  /**
   * The music this page could play: on the GM's page what is sent, elsewhere the GM's
   * music stream once it arrived. The GM opts in to local playback per source to avoid
   * duplicating a browser tab or feeding a monitored output back into itself.
   */
  get musicStream(): MediaStream | null {
    return this.opts.gm ? this.room.localMusic : this.musicOn ? this.room.music : null;
  }

  /**
   * GM: send this stream to everyone as the music. The page opens the source and its level
   * (rtc/music.ts); the session sends it and tells the table. Starting again replaces it.
   */
  async startMusic(stream: MediaStream, source: 'device' | 'tab'): Promise<boolean> {
    if (!this.opts.gm || this.startedAt === null) return false;
    const period = this.startedAt;
    this.musicProblem = undefined;
    try {
      await this.room.shareMusic(stream);
    } catch (err) {
      // Stopped, or another source chosen, while this one was connecting: whoever did that
      // already set the state; nothing to report.
      if ((err as Error)?.name === 'MusicCancelled' || (this.room.localMusic && this.room.localMusic !== stream)) return false;
      // The SDK rejects with a plain Event when its link to the signalling server fails.
      this.musicProblem = `Could not send the music to the room: ${err instanceof Error ? why(err) : 'no connection to the room'}`;
      if (this.musicOn) {
        this.musicOn = false;
        this.musicSource = null;
        this.log({ type: 'music', on: false });
        this.sendRoster();
      }
      this.emit();
      return false;
    }
    // The same race, seen from here: only the stream the room is sending now turns music on.
    if (this.room.localMusic !== stream) return false;
    if (period !== this.startedAt) {
      await this.room.stopMusic();
      return false;
    }
    const was = this.musicOn;
    this.musicOn = true;
    this.musicSource = source;
    if (!was) this.log({ type: 'music', on: true, source });
    else this.log({ type: 'music-source', source });
    this.sendRoster();
    this.emit();
    return true;
  }

  /** GM: stop the music for everyone. Players cannot (V1-SCOPE v1.2). */
  async stopMusic(): Promise<void> {
    if (!this.opts.gm) return;
    if (this.musicOn) {
      this.musicOn = false;
      this.musicSource = null;
      this.log({ type: 'music', on: false });
      // Tell everyone first, so their pages let go of the stream instead of waiting for it.
      this.sendRoster();
      this.emit();
    }
    await this.room.stopMusic();
  }

  /** GM: say why the music could not be started (the source could not be opened). */
  setMusicProblem(text: string | undefined): void {
    this.musicProblem = text;
    this.emit();
  }

  // --- the board (N10) ---

  /** True while the GM shows the board (on a player's page: as the GM's roster says). */
  boardOn = false;
  layer = emptyLayer();
  private ink = '';
  private inkHistory = new InkHistory();
  private inkReceiver = new InkReceiver();
  get author() { return this.opts.id; }
  get canAnnotate() {
    return features.boardAnnotations && this.boardOn && this.startedAt !== null && this.phase === 'in'
      && (this.isGm || (!!this.personal && this.gmPresent && !!this.layer.scene));
  }
  allowMarks(on: boolean) {
    if (!this.isGm || !this.canAnnotate) return;
    this.layer = emptyLayer(on ? crypto.randomUUID() : '');
    this.inkHistory = new InkHistory();
    this.publishMarks();
  }
  private sendMarks(uuid: string, snapshot = JSON.stringify(this.layer)) {
    const n = Math.ceil(snapshot.length / INK_CHUNK);
    for (let i=0; i<n; i++) this.room.send(make<MarksMsg>(this.opts.id, {
      t:'marks', ink:this.ink, i, n, data:snapshot.slice(i*INK_CHUNK, (i+1)*INK_CHUNK),
    }), uuid);
  }
  private publishMarks() {
    this.ink = this.layer.scene ? crypto.randomUUID() : '';
    const snapshot = JSON.stringify(this.layer);
    for (const uuid of this.boardHost.viewers()) this.sendMarks(uuid, snapshot);
    this.emit();
  }
  private acceptMark(id:string, edit:Edit) {
    const next = this.inkHistory.apply(this.layer, edit, id);
    if (next === this.layer) return;
    this.layer = next;
    this.publishMarks();
  }
  annotate(edit: Edit) {
    if (!this.canAnnotate || !this.layer.scene) return;
    if (this.isGm) this.acceptMark(this.opts.id, edit);
    else if (this.rosterUuid) this.room.send(make<EditMsg>(this.opts.id, {t:'mark',scene:this.layer.scene,edit}), this.rosterUuid);
  }
  /** GM: the board as the GM's Excalidraw reports it, and the pages it is sent to. */
  readonly boardHost = new BoardHost({
    piece: (uuid, p) => this.room.send(make<BoardMsg>(this.opts.id, { t: 'board', ...p }), uuid),
    view: (uuid, v) => this.room.send(make<BoardViewMsg>(this.opts.id, { t: 'bview', ...v }), uuid),
    uuidOf: (id) => (this.roster.has(id) ? this.room.peers.get(id)?.uuid ?? undefined : undefined),
    // Optional: the tests' room has no data channels to look at.
    buffered: (uuid) => this.room.buffered?.(uuid),
  });
  /** Other pages: the board as it came from the GM's page. */
  readonly boardClient = new BoardClient();
  /** A board component is showing the board on this page, so it wants the scene. */
  private boardWanted = 0;
  /** The GM connection the scene was last asked from, and when. */
  private boardAsked: { uuid: string; at: number } | null = null;

  /** GM: show the board in the middle instead of anything else. */
  async openBoard(): Promise<void> {
    if (!this.opts.gm || this.startedAt === null || this.boardOn) return;
    const period = this.startedAt;
    if (this.screenOn) await this.stopShare();
    if (period !== this.startedAt) return;
    this.boardOn = true;
    this.log({ type: 'board', on: true });
    this.sendRoster();
    this.emit();
  }

  /** GM: nothing in the middle: no board, no screen. */
  async showNothing(): Promise<void> {
    if (!this.opts.gm) return;
    this.closeBoard(true);
    if (this.screenOn) await this.stopShare();
  }

  /** GM: take the board away; `tell` sends the roster now (else the caller does). */
  private closeBoard(tell: boolean): void {
    if (!this.opts.gm || !this.boardOn) return;
    this.boardOn = false;
    this.layer = emptyLayer();
    this.inkHistory = new InkHistory();
    this.boardHost.reset();
    this.log({ type: 'board', on: false });
    if (tell) {
      this.sendRoster();
      this.emit();
    }
  }

  /** GM: the board as saved with the game, or null. */
  loadBoardFile(): Promise<string | null> {
    return this.opts.gm?.loadBoard?.() ?? Promise.resolve(null);
  }

  /** GM: copy a saved board that could not be read aside; resolves with the copy's file name. */
  setAsideBoardFile(text: string, reason?: 'before-restore'): Promise<string> {
    return this.opts.gm?.setAsideBoard?.(text, reason) ?? Promise.reject(new Error('no folder to keep it in'));
  }

  /** GM: keep the board with the game (whatever the log switch says: the board is game content, not the session log). */
  saveBoardFile(text: string): Promise<void> {
    return this.opts.gm?.saveBoard?.(text) ?? Promise.resolve();
  }

  /**
   * A board component opened (true) or closed (false) on this page. While one is open, a
   * page other than the GM's asks the GM's page for the scene, and again whenever the GM's
   * page comes back on another connection (a reload).
   */
  wantBoard(on: boolean): void {
    this.boardWanted = Math.max(0, this.boardWanted + (on ? 1 : -1));
    this.askBoard();
  }

  private askBoard(): void {
    if (this.opts.gm || !this.opts.gmId) return;
    if (!this.boardOn || this.phase !== 'in') {
      this.boardAsked = null;
      return;
    }
    // No board shown for a moment (the layout changed): what came stays, and is not asked again.
    if (this.boardWanted === 0) return;
    const uuid = this.rosterUuid;
    if (!uuid || this.room.peers.get(this.opts.gmId)?.uuid !== uuid) return;
    // Asked already on this connection: again only when the whole scene has not come within 15 s.
    if (this.boardAsked?.uuid === uuid && (this.boardClient.whole || Date.now() - this.boardAsked.at < 15_000)) return;
    if (this.boardAsked && this.boardAsked.uuid !== uuid) this.boardClient.whole = false;
    this.boardAsked = { uuid, at: Date.now() };
    this.room.send(make<BoardGetMsg>(this.opts.id, { t: 'bget' }), uuid);
  }

  get saveData() { return !!this.opts.saveData; }
  allowScreen = false;
  allowMusic = false;
  async dataMode(on: boolean) {
    if (this.isGm) return;
    this.opts.saveData = on;
    if (on) this.room.relay?.stop();
    if (on) this.capture?.pauseUpload();
    this.sync?.reset();
    this.allowScreen = this.allowMusic = false;
    this.syncScreen();
    this.emit();
    await this.room.setSaveData(on);
  }

  requestSource(source: 'screen' | 'music') {
    if (source === 'screen') this.allowScreen = !this.allowScreen;
    else this.allowMusic = !this.allowMusic;
    this.syncScreen();
    this.emit();
  }

  /** A player's page: fetch the GM's screen and music (N12) while the roster says there are. */
  private syncScreen(): void {
    const gmId = this.opts.gmId;
    if (this.opts.gm || !gmId) return;
    if (!this.screenOn) this.allowScreen = false;
    if (!this.musicOn) this.allowMusic = false;
    this.room.watchScreen(this.phase === 'in' && this.screenOn && this.gmPresent && (!this.saveData || this.allowScreen) ? gmId : null);
    this.room.watchMusic(this.phase === 'in' && this.musicOn && this.gmPresent && (!this.saveData || this.allowMusic) ? gmId : null);
  }

  // --- files and notes (N11) ---

  private readonly filesHost: FilesHost | null = null;
  readonly personal?: PersonalFiles;
  readonly copies?: Copies;
  readonly sync?: Replicas;
  private openedFiles = false;
  filesRevision = 0;
  historyWarning = '';
  waitingForStorage = false;
  lastCopy = '';
  private directory: SeatsMsg['seats'] = [];
  private readonly admittedConnections = new Map<string, string>();

  // No permission prompts on admission. A new seat chooses storage in Files.
  private openFiles(): void {
    if (this.openedFiles || !this.copies || this.phase !== 'in') return;
    this.openedFiles = true;
    void this.personal?.restore();
    void this.copies.start();
  }

  get hasFiles(): boolean {
    // An already admitted page keeps editing during a GM reconnect.
    return !!this.filesHost || (!!this.personal && (this.phase === 'in' || (this.openedFiles && this.phase === 'waiting')));
  }

  get filesReachable(): boolean {
    return this.hasFiles && !!(this.filesHost ?? this.personal?.host);
  }

  private seats(): SeatsMsg['seats'] {
    if (!this.opts.gm) {
      const known = this.directory.filter(s => !this.seatsOffline?.revoked(s.id));
      if (this.canAskGm || !this.seatsOffline) return known;
      const all = new Map(known.map(s => [s.id, s]));
      for (const [id, peer] of this.seatsOffline.peers) all.set(id, { id, ...peer });
      return [...all.values()];
    }
    return this.opts.gm.game().players.map(({ id, name }) => {
      const uuid = this.admittedConnections.get(id);
      const online = uuid && this.roster.has(id) && this.room.peers.get(id)?.uuid === uuid && !this.guests.has(id);
      return { id, name, ...(online ? { uuid } : {}) };
    });
  }

  private copyConnection(id: string): string | undefined {
    return this.hasFiles ? this.seatConnection(id) : undefined;
  }

  private seatConnection(id: string): string | undefined {
    if (this.phase !== 'in' || id === this.opts.id) return;
    const uuid = this.room.peers.get(id)?.uuid;
    if (!uuid) return;
    if (id === this.opts.gmId) return uuid === this.rosterUuid ? uuid : undefined;
    if (this.roster.get(id)?.role !== 'player') return;
    if (this.opts.gm) {
      if (this.admittedConnections.get(id) === uuid && !this.guests.has(id)
        && this.opts.gm.game().players.some(p => p.id === id)) return uuid;
    } else if (this.seats().some(s => s.id === id && s.uuid === uuid)) return uuid;
  }

  copyRecipients() {
    if (!this.hasFiles) return [];
    const others = this.seats().filter(s => s.id !== this.opts.id);
    if (!this.opts.gm && this.opts.gmId) others.unshift({ id: this.opts.gmId, name: this.gmName === 'GM' ? 'GM' : this.gmName + ' (GM)' });
    return others.map(({ id, name }) => ({ id, name, online: !!this.copyConnection(id) }));
  }

  async sendCopy(name: string, recipients: string[]): Promise<void> {
    const people = this.copyRecipients();
    if (!this.copies || !recipients.length || recipients.some(id => !people.some(p => p.id === id))) throw new FileProblem('denied');
    const { blob } = await this.fileRead(name);
    await this.copies.enqueue(name, blob, recipients);
  }

  async fileList(): Promise<FileEntry[]> {
    return (await this.fileListing()).files;
  }

  /** The same, with how many more files the folder has past the MAX_LISTED in the list. */
  async fileListing(): Promise<{ files: FileEntry[]; more: number }> {
    const r = await this.fileAsk({ op: 'list' });
    return { files: r.files ?? [], more: r.more ?? 0 };
  }

  /** A file's bytes (typed by its name: a picture type, plain text, or plain bytes) and its entry. */
  async fileRead(name: string): Promise<{ blob: Blob; entry: FileEntry }> {
    const r = await this.fileAsk({ op: 'read', name });
    if (!r.blob || !r.entry) throw new FileProblem('failed');
    return { blob: r.blob.type === typeOf(name) ? r.blob : new Blob([r.blob], { type: typeOf(name) }), entry: r.entry };
  }

  /**
   * Save one of this person's files. `base`: when it was last read or saved here (its
   * entry's `at`); absent for a new file. Throws FileProblem('changed') when the file
   * changed on disk meanwhile, unless the user explicitly chose to overwrite it.
   */
  async fileWrite(name: string, blob: Blob, base?: number, force?: boolean): Promise<FileEntry> {
    const r = await this.fileAsk({ op: 'write', name, base, force }, blob);
    if (!r.entry) throw new FileProblem('failed');
    this.filesMadeHere.add(r.entry.name);
    if (r.historyWarning) {
      this.historyWarning = `Saved “${name}”, but its local history could not be updated. Check disk space and folder permissions.`;
      this.emit();
    }
    return r.entry;
  }

  dismissHistoryWarning() {
    this.historyWarning = '';
    this.emit();
  }

  async noteVersions(name: string) {
    const { host, who } = this.localFiles();
    return (await host.versions(who, name)).list();
  }

  async restoreVersion(name: string, id: string) {
    const { host, who } = this.localFiles();
    const blob = await (await host.versions(who, name)).read(id);
    return this.saveCopy(name, blob);
  }

  async fileRename(name: string, to: string): Promise<FileEntry> {
    const r = await this.fileAsk({ op: 'rename', name, to });
    if (!r.entry) throw new FileProblem('failed');
    this.filesMadeHere.add(r.entry.name);
    return r.entry;
  }

  /** Used by the file list to distinguish local edits from incoming copies. */
  readonly filesMadeHere = new Set<string>();

  async fileDelete(name: string): Promise<void> {
    await this.fileAsk({ op: 'delete', name });
  }

  private fileSeq = 0;
  /** Player pages: requests sent to the GM's page and not answered yet, by request ID. */
  private readonly fileWaits = new Map<string, {
    done: (r: FileResult) => void; timer: ReturnType<typeof setTimeout>;
    /** A read: its answer carries the entry, and the bytes follow in pieces. */
    read: boolean; entry?: FileEntry; parts?: string[]; got: number; name?: string;
  }>();
  /** Serialize checks and writes to each folder, including imports and incoming copies. */
  private readonly fileQueues = new Map<string, { tail: Promise<unknown>; waiting: number }>();

  /** Runs a job in a folder's queue; null (and nothing run) when `cap` requests already wait. */
  private fileTurn<T>(person: string, job: () => Promise<T>, cap = Infinity): Promise<T> | null {
    let q = this.fileQueues.get(person);
    if (!q) this.fileQueues.set(person, (q = { tail: Promise.resolve(), waiting: 0 }));
    if (q.waiting >= cap) return null;
    const mine = q;
    mine.waiting++;
    const run = mine.tail.then(job);
    mine.tail = run.catch(() => undefined).finally(() => {
      if (--mine.waiting === 0 && this.fileQueues.get(person) === mine) this.fileQueues.delete(person);
    });
    return run;
  }

  private localFiles() {
    if (!this.hasFiles) throw new FileProblem('denied');
    if (this.personal?.busy) throw new Error('Wait for the storage change to finish.');
    const host = this.filesHost ?? this.personal?.host;
    if (!host) throw new Error('Open Files and choose where to save files first.');
    return { host, who: this.isGm ? GM_FILES : this.opts.id };
  }

  private async fileAsk(req: FileReq, blob?: Blob): Promise<Extract<FileResult, { ok: true }>> {
    const { host, who } = this.localFiles();
    if ((req.op !== 'list' && !validName(req.name)) || (req.op === 'rename' && !validName(req.to))) throw new FileProblem('name');
    const r = await this.fileTurn(who, () => host.serve(who, this.isGm, req, blob))!;
    if (!r.ok) throw new FileProblem(r.error, r.entry);
    return r;
  }

  /** New file only. Verify the bytes on disk before acknowledging receipt. */
  private async saveCopy(name: string, blob: Blob): Promise<FileEntry> {
    if (!allowed(name, false) || blob.size > sentMax(kindOf(name)!)) throw new FileProblem('denied');
    const { host, who } = this.localFiles();
    return this.fileTurn(who, async () => {
      const serve = (req: FileReq) => host.serve(who, this.isGm, req, blob);
      const list = await serve({ op: 'list' });
      if (!list.ok) throw new FileProblem(list.error);
      const dot = name.lastIndexOf('.');
      const dest = freeName(name.slice(0, dot), name.slice(dot + 1), (list.files ?? []).map(f => f.name));
      const saved = await serve({ op: 'write', name: dest });
      if (!saved.ok) throw new FileProblem(saved.error);
      const check = await serve({ op: 'read', name: dest });
      if (!check.ok || !check.blob || check.blob.size !== blob.size || !check.entry) throw new FileProblem('failed');
      const [input, output] = await Promise.all([blob.arrayBuffer(), check.blob.arrayBuffer()]);
      const bytes = new Uint8Array(output);
      if (!new Uint8Array(input).every((b, i) => bytes[i] === b)) throw new FileProblem('failed');
      return check.entry;
    })!;
  }

  async legacyList(): Promise<FileEntry[]> {
    const r = await this.fileRemote({ op: 'list' });
    if (!r.ok) throw new FileProblem(r.error);
    return (r.files ?? []).filter(f => allowed(f.name, false));
  }

  async importLegacy(name: string): Promise<FileEntry> {
    const { host } = this.localFiles();
    if (!allowed(name, false)) throw new FileProblem('kind');
    const r = await this.fileRemote({ op: 'read', name });
    if (!r.ok) throw new FileProblem(r.error);
    if (!r.blob) throw new FileProblem('failed');
    if (this.personal?.host !== host) throw new Error('Storage changed. Select the file again.');
    return this.saveCopy(name, r.blob);
  }

  private async fileRemote(req: Extract<FileReq, { op: 'list' | 'read' }>): Promise<FileResult> {
    if (!this.personal || !this.filesReachable) throw new FileProblem('denied');
    const uuid = this.opts.gmId ? this.room.peers.get(this.opts.gmId)?.uuid : undefined;
    if (!uuid || !this.canAskGm) return { ok: false, error: 'away' };
    const id = `f${Date.now().toString(36)}${(this.fileSeq++).toString(36)}`;
    return new Promise<FileResult>((resolve) => {
      const wait = {
        done: (r: FileResult) => {
          clearTimeout(this.fileWaits.get(id)?.timer);
          this.fileWaits.delete(id);
          resolve(r);
        },
        timer: setTimeout(() => wait.done({ ok: false, error: 'timeout' }), FILE_TIMEOUT_MS),
        got: 0,
        read: req.op === 'read',
        name: 'name' in req ? req.name : undefined,
      };
      this.fileWaits.set(id, wait);
      const msg: Omit<FileReqMsg, 'app' | 'v' | 'from'> = { t: 'freq', id, op: req.op };
      if (req.op !== 'list') msg.name = req.name;
      this.room.send(make<FileReqMsg>(this.opts.id, msg), uuid);
    });
  }

  private async sendFileParts(b64: string, id: string, uuid: string): Promise<void> {
    const n = Math.ceil(b64.length / PART_CHARS);
    for (let i = 0; i < n; i++) {
      this.room.send(make<FilePartMsg>(this.opts.id, { t: 'fpart', id, i, n, data: b64.slice(i * PART_CHARS, (i + 1) * PART_CHARS) }), uuid);
      if (i % 8 === 7) await new Promise(r => setTimeout(r, 10));
    }
  }

  /** Player page: the GM's page answered a file request. */
  private takeFileRes(msg: FileResMsg): void {
    const w = this.fileWaits.get(msg.id);
    if (!w || w.entry) return;
    if (!msg.ok) return w.done({ ok: false, error: msg.error ?? 'failed', ...(msg.entry ? { entry: msg.entry } : {}) });
    // A read: the bytes follow in pieces (none for an empty file).
    if (w.read && w.name !== undefined) {
      if (!msg.entry || msg.entry.name !== w.name || msg.entry.bytes > sentMax(kindOf(w.name)!)) return w.done({ ok: false, error: 'failed' });
      w.entry = msg.entry;
      if (msg.entry.bytes === 0) return w.done({ ok: true, entry: msg.entry, blob: new Blob([], { type: typeOf(w.name) }) });
      clearTimeout(w.timer);
      w.timer = setTimeout(() => w.done({ ok: false, error: 'timeout' }), FILE_TIMEOUT_MS);
      return;
    }
    w.done({ ok: true, ...(msg.files ? { files: msg.files } : {}), ...(msg.more ? { more: msg.more } : {}), ...(msg.entry ? { entry: msg.entry } : {}) });
  }

  /** Player page: a piece of a file being read. */
  private takeFilePiece(msg: FilePartMsg): void {
    const w = this.fileWaits.get(msg.id);
    if (!w?.entry || !w.name) return;
    w.parts ??= new Array<string>(msg.n);
    if (w.parts.length !== msg.n || w.parts[msg.i] !== undefined) return;
    w.parts[msg.i] = msg.data;
    clearTimeout(w.timer);
    w.timer = setTimeout(() => w.done({ ok: false, error: 'timeout' }), FILE_TIMEOUT_MS);
    if (++w.got < msg.n) return;
    try {
      const blob = base64ToBlob(w.parts.join(''), typeOf(w.name));
      if (blob.size !== w.entry.bytes) throw new Error('size');
      w.done({ ok: true, entry: w.entry, blob });
    } catch {
      w.done({ ok: false, error: 'failed' });
    }
  }

  /**
   * GM: may this request's sender use files at all? Only a listed player (a personal link),
   * let in, on the connection they were let in on, and only for their own folder: the folder
   * is the sender's ID, which the room has already matched to the connection. Guests,
   * spectators and recording pages get "denied".
   */
  private fileAsker(from: string, uuid: string): boolean {
    const e = this.roster.get(from);
    return !!this.opts.gm && !!this.filesHost && e?.role === 'player' && !e.rec && !this.guests.has(from)
      && this.copyConnection(from) === uuid
      && this.opts.gm.game().players.some((p) => p.id === from);
  }

  /** GM: a player's page asks about its files. */
  private takeFileReq(msg: FileReqMsg, uuid: string): void {
    const answer = (r: Omit<FileResMsg, 'app' | 'v' | 'from' | 't' | 'id'>) => this.room.send(make<FileResMsg>(this.opts.id, { t: 'fres', id: msg.id, ...r }), uuid);
    if (!this.fileAsker(msg.from, uuid) || (msg.op !== 'list' && msg.op !== 'read')) return answer({ ok: false, error: 'denied' });
    const turn = this.fileTurn(msg.from, () => this.serveFileReq(msg, uuid), MAX_QUEUED);
    if (!turn) answer({ ok: false, error: 'busy' });
    else void turn.catch(() => answer({ ok: false, error: 'failed' }));
  }

  private async serveFileReq(msg: FileReqMsg, uuid: string): Promise<void> {
    if (!this.fileAsker(msg.from, uuid)) return;
    const req: FileReq = msg.op === 'list' ? { op: 'list' } : { op: 'read', name: msg.name! };
    const r = await this.filesHost!.serve(msg.from, false, req);
    if (!this.fileAsker(msg.from, uuid)) return;
    const send = (body: Omit<FileResMsg, 'app' | 'v' | 'from' | 't' | 'id'>) => this.room.send(make<FileResMsg>(this.opts.id, { t: 'fres', id: msg.id, ...body }), uuid);
    if (!r.ok) return send({ ok: false, error: r.error, ...(r.entry ? { entry: r.entry } : {}) });
    send({ ok: true, ...(r.files ? { files: r.files } : {}), ...(r.more ? { more: r.more } : {}), ...(r.entry ? { entry: r.entry } : {}) });
    if (msg.op === 'read' && r.blob && r.blob.size > 0) await this.sendFileParts(await blobToBase64(r.blob), msg.id, uuid);
  }

  /**
   * "Save to my files" on a chat picture that is open (N11: players save pictures): kept
   * under a free name like "Picture from Ann.webp". Resolves with the name it got.
   */
  async keepChatPicture(itemId: string): Promise<string> {
    const item = this.visibleAttachment(itemId);
    const blob = this.media.get(itemId)?.blob;
    if (!item?.image || !blob) throw new FileProblem('missing');
    const ext = ({ 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' } as Record<string, string>)[blob.type];
    if (!ext) throw new FileProblem('picture');
    const taken = (await this.fileList()).map((f) => f.name);
    const name = freeName(cleanName(`Picture from ${item.name}`).replace(/\.+$/, '') || 'Picture', ext, taken);
    await this.fileWrite(name, blob);
    return name;
  }

  /** GM: a board file from the GM's own files, waiting to be put on the board. `seq` goes up with each. */
  boardLoad: { name: string; text: string; seq: number } | null = null;
  private boardLoads = 0;

  /** Only the current request can be completed. A remount must never replay it. */
  finishBoardLoad(seq: number, success = true): boolean {
    if (this.boardLoad?.seq !== seq) return false;
    if (success && this.layer.scene) this.allowMarks(false);
    if (success) this.log({ type: 'scene', name: this.boardLoad.name });
    this.boardLoad = null;
    return true;
  }

  /** GM: open one of the GM's .excalidraw files on the board (it replaces what is on the board; the file itself stays as it is). */
  async openOnBoard(name: string, imported?: File): Promise<void> {
    if (!this.opts.gm || kindOf(name) !== 'board') return;
    if (this.startedAt === null) throw new Error('Start a session before showing the board.');
    const period = this.startedAt;
    const blob = imported ?? (await this.fileRead(name)).blob;
    const text = await blob.text();
    if (period !== this.startedAt) return;
    this.boardLoad = { name, text, seq: ++this.boardLoads };
    if (!this.boardOn) await this.openBoard();
    this.emit();
  }

  // --- chat ---

  private visibleAttachment(id: string): ChatItem | undefined {
    return this.chat.find(it => it.id === id) ?? this.earlier.find(it => it.id === id);
  }

  /** The messages this page shows. */
  chatView(): ChatItem[] {
    const me = this.opts.id;
    const current = this.opts.gm ? this.chat.flatMap(it => viewFor(it, me, me) ?? []) : this.chat;
    const comments = this.isGm ? this.commentary.filter(it => it.spectators === 'gm') : this.commentary;
    const items = comments.length ? current.concat(comments).sort((a,b) => a.at - b.at) : current;
    return this.earlier.length ? this.earlier.concat(items) : items;
  }

  private get admittedByGm(): boolean {
    return this.isGm || (!!this.rosterUuid && this.phase === 'in' && this.room.peers.get(this.opts.gmId!)?.uuid === this.rosterUuid);
  }

  get canAskGm(): boolean { return this.admittedByGm && !this.checking && this.phase === 'in'; }

  get canSay(): boolean {
    if (this.phase !== 'in' || this.opts.watch || this.checking) return false;
    return this.canAskGm || (!!this.personal && !this.gmPresent);
  }

  /** The connection of the GM page the last roster came from. */
  private rosterUuid: string | undefined;

  /** The people a private message can go to: the GM and the players, without this page. */
  chatPeople(): { id: string; name: string; away?: boolean }[] {
    const out: { id: string; name: string; away?: boolean }[] = [];
    const gmId = this.gmId;
    // Away (N5) as each person's own page says it; shown next to the name.
    const away = (id: string) => (this.room.peers.get(id)?.away ? { away: true } : {});
    if (this.canAskGm && gmId && gmId !== this.opts.id) out.push({ id: gmId, name: this.gmName, ...away(gmId) });
    for (const e of this.roster.values()) if (e.role === 'player' && e.id !== this.opts.id && (this.canAskGm || this.copyConnection(e.id))) out.push({ id: e.id, name: e.name, ...away(e.id) });
    return out;
  }

  private said = 0;
  // The GM's echo (including an error or hidden roll) confirms a request. Never
  // replay an uncertain request. The GM might have already calculated the roll.
  private readonly awaitingEcho = new Map<string, { at: number; roll: boolean }>();
  unconfirmedChat = '';

  private askGm(msg: SayMsg, uuid: string): boolean {
    const id = msg.from + ':' + msg.id;
    this.awaitingEcho.set(id, { at: Date.now(), roll: !!msg.roll });
    if (this.room.trySend(msg, uuid)) return true;
    this.awaitingEcho.delete(id);
    return false;
  }

  private checkEchoes(now: number, dismiss = false): void {
    let count = 0, roll = false;
    for (const [id, request] of this.awaitingEcho) {
      if (now - request.at < 5_000) continue;
      if (dismiss) this.awaitingEcho.delete(id);
      else { count++; roll ||= request.roll; }
    }
    const status = count ? `Waiting for the GM to confirm ${count} chat ${count === 1 ? 'request' : 'requests'}.`
      + (roll ? ' A roll may already have happened. Check before rolling again.' : '') : '';
    if (this.unconfirmedChat === status) return;
    this.unconfirmedChat = status;
    this.emit();
  }

  dismissChatWarning() {
    this.checkEchoes(Date.now(), true);
  }

  private received(items: ChatItem[]) {
    if (!this.awaitingEcho.size) return;
    for (const it of items) if (it.from === this.opts.id) this.awaitingEcho.delete(it.id);
    if (this.unconfirmedChat) this.checkEchoes(Date.now());
  }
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
    if (draft.kind === 'text' && to && !this.chatPeople().some(p => p.id === to)) return false;
    const body = {
      t: 'say' as const, period: this.clock.period,
      id: `${Date.now().toString(36)}${(this.said++).toString(36)}`,
      to: draft.kind === 'text' ? to || undefined : undefined,
      ...(draft.kind === 'text' ? { text: draft.text } : { roll: draft.expr, blind: draft.blind || undefined }),
      ...(draft.kind === 'text' ? this.gmReadsMark(to) : {}),
    };
    const msg = make<SayMsg>(this.opts.id, body);
    if (!this.canAskGm) return this.sayAtTable(msg);
    if (this.opts.gm) {
      void this.accept(msg);
      return true;
    }
    const uuid = this.opts.gmId ? this.room.peers.get(this.opts.gmId)?.uuid : undefined;
    if (!uuid) return false;
    // To the GM only; the GM's page passes it on (see chat.ts for why).
    return this.askGm(msg, uuid);
  }

  /** The GM is absent. Never broadcast a direct message or re-roll a received result. */
  private sayAtTable(msg: SayMsg): boolean {
    if (msg.blind || (!msg.text && !msg.roll)) return false;
    const period = this.clock.period;
    const item: ChatItem = { id: `${msg.from}:${msg.id}`, at: Date.now(), from: this.opts.id, name: this.selfName };
    const people = this.chatPeople().filter(p => !msg.to || msg.to === p.id);
    if (msg.to && !people.length) return false;
    if (msg.to) {
      item.to = msg.to;
      item.toName = people[0].name;
      item.peerOnly = true;
    }
    const publish = () => {
      if (period !== this.clock.period || this.phase !== 'in') return false;
      let sent = 0;
      const packet = make<TableChatMsg>(this.opts.id, { t: 'tableChat', period, items: [item] });
      if (!item.error) for (const p of people) {
        const uuid = this.copyConnection(p.id);
        if (uuid && this.delivery.live(p.id, uuid, packet)) sent++;
      }
      if (!sent && people.length && !item.error && !item.roll) return false;
      this.chat = upsert(this.chat, [item]);
      this.log({ type: 'chat', item });
      this.emit();
      return true;
    };
    if (msg.roll) {
      void rollDice(msg.roll).then(result => {
        item.roll = result;
        publish();
      }, e => {
        item.error = true;
        item.text = why(e);
        publish();
      });
      return true;
    }
    item.text = msg.text;
    return publish();
  }

  private readonly peerHistory = new Map<string, number>();

  /** Reconcile visible events for this play period only. Preserve recipient projection.
   * In particular, never accept a peer's rendition of a hidden result on the GM page. */
  private shareHistory(id: string, uuid: string): void {
    const period = this.startedAt;
    if (period === null || this.peerHistory.get(uuid) === period) return;
    this.peerHistory.set(uuid, period);
    this.delivery.history(id, uuid, this.historyPackets(id, period, this.chat));
  }

  private hearTableChat(msg: TableChatMsg, uuid: string): void {
    if (this.phase !== 'in' || msg.period !== this.clock.period || !this.gmId) return;
    if (this.isGm) {
      if (!msg.history || this.guests.has(msg.from) || this.admittedConnections.get(msg.from) !== uuid || !this.roster.has(msg.from)) return;
    } else if (this.copyConnection(msg.from) !== uuid || msg.from === this.gmId) return;
    if (msg.history && this.startedAt === null) return;
    const updates: ChatItem[] = [];
    const ids = new Set<string>();
    for (const item of msg.items) {
      if (item.error || item.boundary || !item.id.startsWith(item.from + ':') || ids.has(item.id)) continue;
      if (!msg.history && (item.from !== msg.from || item.roll?.blind || attached(item))) continue;
      if (this.isGm && (item.to || item.roll?.blind || attached(item))) continue;
      if (item.to && item.to !== this.opts.id && item.from !== this.opts.id) continue;
      if (item.roll?.blind && !item.roll.revealed && item.roll.total !== undefined) continue;
      const previous = this.chat.find(it => it.id === item.id);
      if (item.deleted) {
        // Only a direct copy from the original author can retract an existing row.
        if (msg.from !== item.from || previous?.deleted || previous?.roll || previous?.error
            || (previous && (previous.to !== item.to || previous.from !== item.from))) continue;
        this.clearAttachment(item.id);
      }
      if (!item.deleted && previous && !(previous.roll?.blind && !previous.roll.revealed && item.roll?.revealed)) continue;
      ids.add(item.id);
      if (this.isGm) {
        this.log({ type: 'chat', item, recovered: true });
        this.deliver(item);
      } else this.log({ type: 'chat', item, recovered: true });
      updates.push(item);
    }
    this.chat = upsert(this.chat, updates);
    this.received(updates);
    this.acknowledge(msg, uuid);
    if (updates.length) this.emit();
  }

  // --- pictures in the chat ---

  /**
   * Pictures and files this page has, or is fetching, by chat message ID. Only a picture
   * gets an object URL (for the lightbox); a file is kept as plain bytes and only ever
   * handed over as a download. On the GM's page an attachment saved with the game is not
   * kept here at all: it is read back from the folder when it is wanted.
   */
  private readonly media = new Map<string, MediaState & { blob?: Blob; parts?: string[]; got?: number; at?: number }>();
  /**
   * Player pages: what this page sent, by its own message number, until the GM's page
   * passes the message back; from then on it is fetched like anyone else's, so a long
   * session does not hold every sent file in memory.
   */
  private readonly sent = new Map<string, Blob>();

  // Only a connection that was offered an attachment may still open it after a divider.
  private readonly offered = new Map<string, { item: ChatItem; viewers: Set<string> }>();

  private rememberOffers(items: ChatItem[], uuid: string): void {
    for (const item of items) {
      if (!attached(item) || this.chat.some(row => row.id === item.id && row.deleted)) continue;
      const offer = this.offered.get(item.id) ?? { item, viewers: new Set<string>() };
      offer.viewers.add(uuid);
      this.offered.set(item.id, offer);
    }
  }
  /** Downloads asked for and not yet handed over, by chat message ID (see fetchFile). */
  private readonly downloads = new Map<string, (blob: Blob, name: string) => void>();
  /** GM: pictures being received from players, by sender. One at a time per person. */
  private readonly uploads = new Map<string, { msg: SayMsg; parts: string[]; got: number; gmOn: boolean }>();

  /**
   * Send a picture. It travels like any chat message, through the GM's page, in small
   * pieces. Returns false when it could not be sent.
   */
  sayImage(blob: Blob, image: ChatImage, to?: string, caption?: string): boolean {
    if (blob.size > MAX_IMAGE_BYTES) return false;
    return this.sayAttached(blob, { image: { ...image, bytes: blob.size, type: blob.type, file: undefined } }, to, caption);
  }

  /**
   * Send a file that is not a picture (N4): the same way as a picture, as a chip that
   * people download. Returns false when it could not be sent.
   */
  sayFile(blob: Blob, name: string, to?: string, caption?: string): boolean {
    if (blob.size === 0 || blob.size > MAX_FILE_BYTES) return false;
    // The type the sender's browser named only travels as a word on the chip; the bytes are
    // kept as plain bytes everywhere, so no page ever holds them as, say, text/html.
    const file = { name: safeFileName(name), type: safeType(blob.type), bytes: blob.size };
    return this.sayAttached(new Blob([blob], { type: OCTET }), { file }, to, caption);
  }

  private sayAttached(blob: Blob, what: { image: ChatImage } | { file: ChatFile }, to?: string, caption?: string): boolean {
    if (caption && caption.length > MAX_TEXT) return false;
    if (!this.canSay || !this.canAskGm || (to && !this.chatPeople().some(p => p.id === to))) return false;
    const id = `${Date.now().toString(36)}${(this.said++).toString(36)}`;
    const msg = make<SayMsg>(this.opts.id, { t: 'say', period: this.clock.period, id, to: to || undefined, caption, ...what, ...this.gmReadsMark(to) });
    if (this.opts.gm) {
      void this.accept(msg, blob);
      return true;
    }
    const uuid = this.opts.gmId ? this.room.peers.get(this.opts.gmId)?.uuid : undefined;
    if (!uuid) return false;
    this.sent.set(id, blob);
    if (!this.askGm(msg, uuid)) {
      this.sent.delete(id);
      return false;
    }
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

  /**
   * Someone clicked "Download" on a file: fetch it and hand it to `deliver` once it is
   * whole. Kept here rather than in the chat panel, so several downloads can run at once
   * and one still arrives when the panel is closed while it is fetched. The bytes are let
   * go once handed over; a second download fetches them again.
   */
  fetchFile(itemId: string, deliver: (blob: Blob, name: string) => void): void {
    const item = this.visibleAttachment(itemId);
    if (!item?.file) return;
    this.downloads.set(itemId, deliver);
    const have = this.media.get(itemId);
    if (have?.state === 'ready' && have.blob) return this.handOver(itemId, have.blob);
    // A fetch that went wrong earlier starts again.
    if (have && have.state !== 'loading') this.media.delete(itemId);
    this.openMedia(itemId);
  }

  private handOver(itemId: string, blob: Blob): void {
    const deliver = this.downloads.get(itemId);
    const item = this.visibleAttachment(itemId);
    this.downloads.delete(itemId);
    if (!deliver || !item?.file) return;
    deliver(blob, item.file.name);
    // Not on the GM's page when this memory is the only copy (log off, or saving failed).
    if (!this.opts.gm || item.file.file) {
      this.forget(itemId);
      this.emit();
    }
  }

  /**
   * The lightbox closed. On the GM's page a picture saved with the game is let go again:
   * it is read back from the folder if it is opened once more.
   */
  doneWith(itemId: string): void {
    const item = this.visibleAttachment(itemId);
    if (!this.opts.gm || !item || !attached(item)?.file) return;
    this.forget(itemId);
    this.emit();
  }

  /** Lets go of a chat attachment on this page, with its object URL. */
  private forget(itemId: string): void {
    const url = this.media.get(itemId)?.url;
    if (url) URL.revokeObjectURL(url);
    this.media.delete(itemId);
  }

  /**
   * The chat changed: let go of attachments whose message is no longer available, and
   * of what this page sent once the GM's page has passed the message back.
   */
  private tidyMedia(): void {
    if (this.media.size === 0 && this.sent.size === 0) return;
    const ids = new Set([...this.earlier, ...this.chat].map(it => it.id));
    for (const id of [...this.media.keys()]) if (!ids.has(id) && !this.offered.has(id)) this.forget(id);
    const mine = this.opts.id + ':';
    for (const id of ids) if (id.startsWith(mine)) this.sent.delete(id.slice(mine.length));
  }

  /** Someone opened a picture or downloads a file: fetch it from the GM's page unless it is already here. */
  openMedia(itemId: string): void {
    const have = this.media.get(itemId);
    if (have && (have.state === 'ready' || have.state === 'gone' || (have.state === 'loading' && Date.now() - (have.at ?? 0) < MEDIA_TIMEOUT_MS))) return;
    const item = this.visibleAttachment(itemId);
    const what = item && attached(item);
    if (!item || !what) return;
    // This page sent it: no need to fetch.
    // (Only between sending and the message coming back from the GM's page.)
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
    const item = this.visibleAttachment(itemId);
    if (!item || item.deleted) return;
    this.forget(itemId);
    if (item.image) {
      this.media.set(itemId, { state: 'ready', url: URL.createObjectURL(blob), blob });
    } else {
      // A file gets no address of this page's origin: it is only ever downloaded.
      const bytes = blob.type === OCTET ? blob : new Blob([blob], { type: OCTET });
      this.media.set(itemId, { state: 'ready', blob: bytes });
      if (this.downloads.has(itemId)) return this.handOver(itemId, bytes);
    }
    this.emit();
  }

  private failMedia(itemId: string, state: 'failed' | 'gone' = 'failed'): void {
    this.downloads.delete(itemId);
    this.forget(itemId);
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
        blob = base64ToBlob(up.parts.join(''), up.msg.image ? up.msg.image.type : OCTET);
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
    const item = this.visibleAttachment(msg.id);
    const what = item && attached(item);
    try {
      if (!what) throw new Error('no such message');
      this.haveMedia(msg.id, base64ToBlob(m.parts.join(''), item.image ? what.type : OCTET));
    } catch {
      this.failMedia(msg.id);
    }
  }

  /** GM: a page asks for the picture of a message. Only for messages that page may see. */
  private async serveMedia(msg: GetMsg, uuid: string): Promise<void> {
    const gm = this.opts.gm;
    if (!gm || !this.roster.has(msg.from)) return;
    const offer = this.offered.get(msg.id);
    const item = this.chat.find(it => it.id === msg.id) ?? (offer?.viewers.has(uuid) ? offer.item : undefined);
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
      if (this.visibleAttachment(item.id)?.deleted) return gone();
      this.room.send(make<PartMsg>(this.opts.id, { t: 'part', id: item.id, i, n, data: b64.slice(i * PART_CHARS, (i + 1) * PART_CHARS) }), uuid);
      if (i % 8 === 7) await new Promise((r) => setTimeout(r, 10));
    }
  }

  canDelete(item: ChatItem): boolean {
    return (this.canAskGm || (this.canSay && !item.spectators)) && item.from === this.opts.id && !item.deleted && !item.error && !item.roll &&
      (item.spectators ? this.commentary : this.chat).includes(item);
  }

  deleteMessage(item: ChatItem): boolean {
    if (!this.canDelete(item)) return false;
    if (this.isGm || !this.canAskGm || item.peerOnly) return this.erase(item.id, this.opts.id);
    return !!this.rosterUuid && this.room.trySend(make<DeleteMsg>(this.opts.id, {
      t:'deleteChat', period:this.clock.period, id:item.id,
    }), this.rosterUuid);
  }

  // The GM obtains author, audience and timestamp from the original message.
  // The requester never supplies replacement content or a list of recipients.
  private erase(id: string, author: string): boolean {
    const item = this.chat.find(it=>it.id === id) ?? this.commentary.find(it=>it.id === id);
    if (!item || item.from !== author || item.deleted || item.roll || item.error) return false;
    const next: ChatItem = {id, from:author, at:item.at, name:item.name, to:item.to, toName:item.toName,
      gmSees:item.gmSees, spectators:item.spectators, peerOnly:item.peerOnly, deleted:true, text:'Message deleted'};
    if (item.spectators) {
      this.commentary = upsert(this.commentary, [next]);
      for (const p of this.spectators()) this.sendComment(next,p.id);
      if (this.logsSpectators) this.log({type:'spectators',item:next});
    } else {
      this.clearAttachment(id);
      this.chat = upsert(this.chat, [next]);
      this.log({type:'chat',item:next});
      if (this.isGm) this.deliver(next);
      else {
        const packet = make<TableChatMsg>(author,{t:'tableChat',period:this.clock.period,items:[next]});
        for (const p of this.chatPeople()) {
          if (item.to && item.to !== p.id) continue;
          const uuid = this.copyConnection(p.id);
          if (uuid) this.delivery.live(p.id,uuid,packet);
        }
      }
    }
    this.emit();
    return true;
  }

  private clearAttachment(id: string) {
    this.offered.delete(id);
    this.downloads.delete(id);
    this.forget(id);
  }

  /** GM: show everyone the result of a blind or secret roll. */
  reveal(id: string): void {
    const gm = this.opts.gm;
    const item = this.chat.find((it) => it.id === id);
    if (!gm || !item?.roll?.blind || item.roll.revealed) return;
    const next = { ...item, roll: { ...item.roll, revealed: true } };
    this.chat = upsert(this.chat, [next]);
    this.log({ type: 'reveal', id, result: next });
    this.deliver(next);
    this.emit();
  }

  private readonly rolling = new Set<string>();

  /** GM: a message arrived (or the GM wrote one). Check it, roll if asked, log it, pass it on. */
  private async accept(msg: SayMsg, picture?: Blob, gmOnAtArrival?: boolean): Promise<void> {
    const gm = this.opts.gm;
    if (!gm) return;
    // Whether the GM reads private messages is decided when the message arrives (for a
    // picture: when it is announced), not when it is finished, so ticking the box while a
    // picture is still coming in does not show it to the GM (N9).
    const period = this.clock.period;
    const gmOn = gmOnAtArrival ?? !!gm.game()?.showPrivate;
    const me = this.opts.id;
    const nameOf = (id: string) => (id === me ? this.gmName : this.roster.get(id)?.name);
    const mayTalk = (id: string) => id === me || this.roster.get(id)?.role === 'player';
    // Spectator text has its own audience and never enters ordinary chat.
    if (!mayTalk(msg.from)) return;
    const id = `${msg.from}:${msg.id}`;
    if (this.rolling.has(id) || this.chat.some((it) => it.id === id)) return;
    let to = msg.to;
    if (to !== undefined && (to === msg.from || !mayTalk(to))) return;
    const what = attached(msg);
    if (what && !picture) {
      // A player announced a picture or a file: its pieces follow. The message appears when all are here.
      this.uploads.set(msg.from, { msg, parts: new Array<string>(partsFor(what.bytes)), got: 0, gmOn });
      return;
    }
    const item: ChatItem = { id, at: Date.now(), from: msg.from, name: nameOf(msg.from) ?? '?' };
    let held: (MediaState & { blob: Blob }) | undefined;
    if (msg.roll !== undefined) {
      // A roll never follows "To" (GM, 2026-12-17): /r is for everyone, /br for the GM's
      // eyes. Enforced here as well as in the input, so an old page cannot do otherwise.
      to = undefined;
      this.rolling.add(id);
      try {
        const r = await rollDice(msg.roll);
        item.roll = { expr: r.expr, detail: r.detail, total: r.total, ...(msg.blind ? { blind: true } : {}) };
      } catch (e) {
        // Told to the sender only, and not kept.
        if (period !== this.clock.period) return;
        const note: ChatItem = { ...item, to: msg.from, error: true, text: (e as Error).message };
        if (msg.from === me) this.chat = upsert(this.chat, [note]);
        else this.sendItems([note], msg.from);
        this.emit();
        return;
      } finally {
        this.rolling.delete(id);
      }
      item.at = Date.now();
    } else if (msg.image && picture) {
      // Kept as a file with the game; the log line names the file (DEV-PLAN, M4).
      const ext = picture.type.split('/')[1]?.replace('jpeg', 'jpg') ?? 'bin';
      const { file, held: h } = await this.keep(`${diskName(id)}.${ext}`, picture, true);
      held = h;
      item.image = { ...msg.image, type: picture.type, bytes: picture.size, file };
      item.at = Date.now();
    } else if (msg.file && picture) {
      // A file (N4): kept like a picture, but always ending in ".bin", so a double-click in
      // the game folder never runs or opens something a player sent ("map.exe" becomes
      // "<id>.exe.bin"). The plain extension of its own name stays in front, to tell what it is.
      const ext = safeExt(msg.file.name);
      const { file, held: h } = await this.keep(`${diskName(id)}${ext === 'bin' ? '' : `.${ext}`}.bin`, picture, false);
      held = h;
      item.file = { name: safeFileName(msg.file.name), type: safeType(msg.file.type), bytes: picture.size, file };
      item.at = Date.now();
    } else {
      item.text = msg.text;
    }
    if (period !== this.clock.period) {
      if (held?.url) URL.revokeObjectURL(held.url);
      return;
    }
    if (picture && msg.caption) item.text = msg.caption;
    if (to !== undefined) {
      item.to = to;
      item.toName = nameOf(to);
      // Between two players while the GM reads along (N9): the GM's chat shows it too.
      // Only when both agree: the GM's setting was on when it arrived, and the sender's
      // chat showed the notice when it was sent. Any race then keeps it private.
      if (msg.from !== me && to !== me && gmOn && msg.gmReads) item.gmSees = true;
    }
    this.chat = upsert(this.chat, [item]);
    if (held) this.media.set(id, held);
    this.tidyMedia();
    this.log({ type: 'chat', item });
    this.deliver(item);
    this.emit();
  }

  /**
   * GM: keep a chat attachment. With the log on it is saved with the game and not held in
   * memory: it is read back from the folder when someone asks for it. Without a log (N3),
   * or when saving failed, this page's memory is the only copy, which serves it to the
   * others. Returns the saved file's name, or what to hold in memory (put in place by
   * accept() once the message is in the chat, so tidyMedia() of another message that
   * finishes meanwhile does not drop it).
   */
  private async keep(name: string, blob: Blob, picture: boolean): Promise<{ file?: string; held?: MediaState & { blob: Blob } }> {
    const gm = this.opts.gm;
    if (this.saveLog && gm?.saveMedia && gm.loadMedia) {
      try {
        await gm.saveMedia(name, blob);
        return { file: name };
      } catch {
        /* it still reaches everyone now; it just will not survive a reload */
      }
    }
    return { held: picture ? { state: 'ready', url: URL.createObjectURL(blob), blob } : { state: 'ready', blob } };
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

  /** Live traffic need not wait for history to drain. */
  private sendItems(items: ChatItem[], id: string): void {
    const uuid = this.chatConnection(id);
    if (!uuid) return;
    this.delivery.live(id, uuid, make<ChatMsg>(this.opts.id, { t: 'chat', items, period: this.clock.period }));
  }

  private chatConnection(id: string): string | undefined {
    if (this.phase !== 'in') return;
    if (!this.isGm) return this.copyConnection(id);
    const entry = this.roster.get(id);
    const uuid = this.room.peers.get(id)?.uuid;
    if (entry && !entry.rec && uuid && this.admittedConnections.get(id) === uuid) return uuid;
  }

  private readonly delivery = new ChatDelivery({
    connection: id => this.chatConnection(id),
    buffered: uuid => this.room.buffered(uuid) ?? 0,
    send: (msg, uuid) => {
      if (!this.room.trySend(msg, uuid)) return false;
      if (this.isGm) this.rememberOffers(msg.items, uuid);
      return true;
    },
    name: id => this.roster.get(id)?.name ?? this.gmName,
    changed: () => this.emit(),
  });
  get delayedHistory() { return this.delivery.delayed; }

  private acknowledge(msg: ChatMsg | TableChatMsg, uuid: string) {
    if (msg.receipt && msg.period > 0) this.room.send(make<ChatAckMsg>(this.opts.id, {
      t: 'chatAck', period: msg.period, receipt: msg.receipt,
    }), uuid);
  }

  /** upsert replaces the array, so later live traffic cannot change this snapshot. */
  private *historyPackets(id: string, period: number, snapshot: ChatItem[]) {
    const gm = this.gmId!;
    const visible = id === gm ? snapshot.filter(it => !it.to && !it.roll?.blind && !attached(it)) : snapshot;
    for (const items of historyBatches(visible, id, gm)) {
      yield this.isGm ? make<ChatMsg>(this.opts.id, { t: 'chat', items, period })
        : make<TableChatMsg>(this.opts.id, { t: 'tableChat', items, period, history: true });
    }
  }

  /** How this page shows itself; both can change while the table is open. */
  selfName: string;
  selfAvatar: string | undefined;

  /** The large version of this page's own picture, if this browser has it (state/bigPicture.ts). */
  get selfAvatarLarge(): string | undefined {
    return largeFor(this.selfAvatar);
  }

  /** Large pictures of the others, fetched only for tiles drawn big. */
  private readonly pictures = new BigPictures({
    ask: (peerId, key) => {
      const uuid = this.room.peers.get(peerId)?.uuid;
      if (!uuid) return false;
      this.room.send(make<PicGetMsg>(this.opts.id, { t: 'pget', key }), uuid);
      return true;
    },
    piece: (peerId, key, i, n, data) => {
      const uuid = this.room.peers.get(peerId)?.uuid;
      if (uuid) this.room.send(make<PicPartMsg>(this.opts.id, { t: 'ppart', key, i, n, data }), uuid);
    },
    changed: () => this.emit(),
  });

  /** A person's large picture, once it is here and still the one they show. */
  bigPictureOf(peerId: string): string | undefined {
    return this.pictures.of(peerId, this.room.peers.get(peerId)?.pic);
  }

  /** A tile of this person's camera is drawn big, or no longer: their page is told (rtc/room.ts). */
  drawnBig(peerId: string, big: boolean): void {
    this.room.drawnBig(peerId, big);
  }

  /** A tile of this person is drawn bigger than the small picture: fetch the large one (once). */
  wantBigPicture(peerId: string): void {
    this.pictures.want(peerId, this.room.peers.get(peerId)?.pic);
  }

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
    this.room.setProfile(name, avatar, picOf(avatar));
    if (this.opts.gm) {
      this.gmName = name;
      this.sendRoster();
    } else if (renamed && this.phase === 'in') {
      this.sayHello();
    }
    this.emit();
  }

  private approvals = new GuestApproval();
  private readonly visit = crypto.randomUUID();
  awaitingApproval = false;
  get joinRequests() { return this.approvals.requests; }

  decideJoin(request: JoinRequest, allow: boolean) {
    const entry = this.approvals.decide(request, allow);
    if (!entry) return;
    this.onHello(entry.hello, entry.uuid);
    this.emit();
  }

  private onHello(msg: HelloMsg, uuid: string) {
    const gm = this.opts.gm;
    if (!gm || this.room.peers.get(msg.from)?.uuid !== uuid) return;
    const result = admit(gm.game(), this.removedIds, { from: msg.from, key: msg.key, name: msg.name, guest: msg.guest });
    if (!result.ok) {
      this.approvals.forget(msg.from);
      this.room.send(make<DeniedMsg>(this.opts.id, { t: 'denied', reason: result.reason }), uuid);
      return;
    }
    if (this.checking) {
      if (!result.playerId || msg.resume !== this.opts.startedAt) return;
      this.checkResume(true);
    }
    if (!result.playerId && this.startedAt === null) {
      // A temporary page may have missed End during a disconnect.
      if (msg.resume !== undefined) this.room.send(make<EndMsg>(this.opts.id, {
        t: 'end', startedAt: msg.resume, at: this.clock.closedAt || Date.now(),
      }), uuid);
      return;
    }
    if (msg.guest && !result.rec) {
      const status = this.approvals.check(msg, uuid, { id: msg.from, name: result.name, role: result.role }, !!gm.game().approveGuests);
      if (status === 'declined') {
        this.room.send(make<DeniedMsg>(this.opts.id, { t: 'denied', reason: 'declined' }), uuid);
        return;
      }
      if (status !== 'in') {
        this.room.send(make<ApprovalMsg>(this.opts.id, { t: 'approval', waiting: true }), uuid);
        if (status === 'new') this.emit();
        return;
      }
    }
    const newConnection = this.admittedConnections.get(msg.from) !== uuid;
    this.admittedConnections.set(msg.from, uuid);
    this.delivery.advertise(msg.from, uuid, msg.chatReceipts);
    const known = this.roster.get(msg.from);
    if (!newConnection && known && known.name === result.name && known.role === result.role) return this.sendRoster(uuid);
    if (!newConnection && known && known.role === result.role && this.keys.get(msg.from) === msg.key) {
      // Already at the table: they changed their name in Settings.
      this.roster.set(msg.from, { ...known, name: result.name });
      if (result.playerId) gm.seen(result.playerId, result.name, this.saveLog);
      this.log({ type: 'rename', id: msg.from, name: result.name, role: result.role });
      this.sendRoster();
      this.emit();
      return;
    }
    this.roster.set(msg.from, { id: msg.from, name: result.name, role: result.role, ...(msg.guest ? { guest: true as const } : {}), ...(result.rec ? { rec: true as const } : {}) });
    this.keys.set(msg.from, msg.key);
    if (msg.guest) this.guests.set(msg.from, msg.guest);
    else this.guests.delete(msg.from);
    if (result.playerId) gm.seen(result.playerId, result.name, this.saveLog);
    this.log({ type: 'join', id: msg.from, name: result.name, role: result.role });
    this.sendRoster();
    if (this.startedAt !== null && !result.rec) {
      if (result.role === 'watch') for (const item of this.commentary) this.sendComment(item, msg.from);
      this.delivery.history(msg.from, uuid, this.historyPackets(msg.from, this.startedAt, this.chat));
    }
    this.emit();
  }

  /** To the GM only: the key must not reach the other players. */
  private sayHello(): void {
    const gm = this.opts.gmId ? this.room.peers.get(this.opts.gmId) : undefined;
    if (!gm?.uuid) return;
    this.room.send(make<HelloMsg>(this.opts.id, {
      t: 'hello', visit: this.opts.guest ? this.visit : undefined, key: this.opts.key ?? '', name: this.selfName, guest: this.opts.guest, chatReceipts: true,
      ...(this.startedAt !== null ? { resume: this.startedAt } : {}),
    }), gm.uuid);
  }

  // --- ☕ Away, the bell, GM mutes (N5) ---

  /**
   * How many times the GM's bell rang on this page. The table plays the sound when it goes
   * up; a number rather than an event, so a test can count it and a render cannot lose it.
   */
  rang = 0;
  /** Whether the last ring was for everyone (true) or for this page only (false). */
  rangAll = false;
  /** How many times the GM turned this page's microphone off; the table acts when it goes up. */
  mutedByGm = 0;
  cameraStoppedByGm = 0;

  /**
   * GM: ring the bell for one person (by stream ID), or for everyone. The GM's own page
   * rings too, so the GM hears what was sent.
   */
  ring(id?: string): void {
    if (!this.opts.gm) return;
    const msg = make<RingMsg>(this.opts.id, id ? { t: 'ring' } : { t: 'ring', all: true });
    if (id) {
      const uuid = this.roster.has(id) ? this.room.peers.get(id)?.uuid : undefined;
      if (!uuid) return;
      this.room.send(msg, uuid);
    } else {
      this.room.send(msg);
    }
    this.rangAll = !id;
    this.rang++;
    this.emit();
  }

  /** GM: "Break's over": a chat line from the GM, through the chat like any other, and the bell for everyone. */
  callEveryoneBack(): void {
    if (!this.opts.gm) return;
    this.say({ kind: 'text', text: BELL_TEXT });
    this.ring();
  }

  /** GM: turn one person's microphone off. Their page does it, and they can turn it on again. */
  mute(id: string): void {
    if (!this.opts.gm || this.roster.get(id)?.role !== 'player') return;
    const uuid = this.room.peers.get(id)?.uuid;
    if (uuid) this.room.send(make<MuteMsg>(this.opts.id, { t: 'mute' }), uuid);
  }

  stopCamera(id: string): void {
    if (!this.isGm || this.roster.get(id)?.role !== 'player') return;
    const uuid = this.chatConnection(id);
    if (uuid) this.room.send(make<MuteMsg>(this.opts.id, {t:'cameraOff'}), uuid);
  }

  // --- GM actions ---

  /** Kick the current connection. The personal invitation remains valid. */
  remove(id: string): void {
    if (!this.opts.gm) return;
    if (this.roster.has(id)) this.room.relay?.stop();
    this.approvals.forget(id);
    this.removedIds.add(id);
    this.delivery.forget(id);
    const who = this.roster.get(id);
    if (who) this.log({ type: 'remove', id, name: who.name, role: who.role });
    const uuid = this.room.peers.get(id)?.uuid;
    this.roster.delete(id);
    if (uuid) this.room.send(make<DeniedMsg>(this.opts.id, { t: 'denied', reason: 'removed' }), uuid);
    this.sendRoster();
    this.emit();
  }

  /** Keep visible scrollback on this page. Only the new period can be replayed. */
  private divider(boundary: 'start' | 'end', at: number): void {
    this.feed.reset();
    this.archivePeriod = undefined;
    this.earlier = [...this.chatView(), { id: `boundary:${boundary}:${at}`, boundary, at, name: '', from: '' }];
    this.commentary = [];
    this.chat = [];
    this.awaitingEcho.clear();
    this.unconfirmedChat = '';
    this.delivery.reset();
    this.uploads.clear();
    this.sent.clear();
    this.peerHistory.clear();
    this.sentPresence.clear();
    this.tidyMedia();
  }

  start(): void {
    if (!this.opts.gm || this.phase !== 'in' || this.checking || this.startedAt !== null) return;
    const now = Math.max(Date.now(), this.clock.closed + 1);
    this.divider('start', now);
    this.clock.begin(now, now);
    this.saveLog = savesLog(this.opts.gm.game());
    this.log({ type: 'start', game: this.opts.gm.game().name });
    for (const entry of this.roster.values()) {
      this.log({ type: 'join', id: entry.id, name: entry.name, role: entry.role });
    }
    this.sendRoster();
    this.emit();
  }

  /** Only a currently valid permanent invitation can witness continued play. */
  private checkResume(witness: boolean): void {
    const { gm, startedAt, lastSeen } = this.opts;
    if (!gm || startedAt === undefined || lastSeen === undefined || !this.checking) return;
    this.checking = false;
    this.clock.begin(startedAt, Date.now());
    this.saveLog = this.opts.saveLog ?? savesLog(gm.game());
    if (witness && Date.now() - lastSeen < GM_AWAY_MS) {
      this.chat = this.opts.history ?? [];
      this.boardOn = !!this.opts.board;
      this.log({ type: 'resume', game: gm.game().name, lastSeen });
    } else {
      this.log({ type: 'end', game: gm.game().name });
      this.clock.finish(Math.min(Date.now(), lastSeen + EMPTY_MS));
      this.saveLog = false;
    }
    this.emit();
  }

  private finishPlay(at: number): void {
    this.room.relay?.stop();
    this.relayOffer = undefined;
    this.capture?.end();
    this.speech(new Set());
    if (this.startedAt === null) return;
    if (this.screenOn) this.log({ type: 'share', on: false });
    if (this.musicOn) this.log({ type: 'music', on: false });
    if (this.boardOn) this.log({ type: 'board', on: false });
    this.screenOn = this.musicOn = this.boardOn = this.gmWarning = false;
    this.musicSource = this.boardLoad = null;
    this.layer = emptyLayer();
    this.boardHost.reset();
    this.boardClient.reset();
    if (this.opts.gm) this.log({ type: 'end', game: this.opts.gm.game().name });
    this.divider('end', at);
    this.clock.finish(at);
    for (const { uuid } of this.approvals.waiting) {
      this.room.send(make<ApprovalMsg>(this.opts.id, { t: 'approval', waiting: false }), uuid);
    }
    this.approvals = new GuestApproval();
    this.awaitingApproval = false;
    this.saveLog = false;
    this.noLog = true;
    for (const [id, entry] of this.roster) {
      if (entry.guest || entry.role === 'watch' || this.guests.has(id)) {
        this.roster.delete(id);
        this.guests.delete(id);
        this.admittedConnections.delete(id);
        this.keys.delete(id);
      }
    }
    if (this.opts.guest || this.opts.watch) {
      this.room.setAdmitted?.(false);
      void this.close();
    } else this.syncScreen();
    this.emit();
  }

  /** End play but keep the GM and permanent seats at the table. */
  async end(): Promise<void> {
    if (!this.opts.gm || this.startedAt === null) return;
    const at = Date.now();
    const stopScreen = this.screenOn || !!this.room.localScreen;
    const stopMusic = this.musicOn || !!this.room.localMusic;
    const end = make<EndMsg>(this.opts.id, { t: 'end', at, startedAt: this.startedAt });
    const targets = [...this.roster.keys()].map(id => this.room.peers.get(id)?.uuid);
    this.finishPlay(at);
    for (const uuid of targets) if (uuid) this.room.send(end, uuid);
    this.sendRoster();
    await Promise.all([stopScreen && this.room.stopScreen(), stopMusic && this.room.stopMusic()]);
  }

  /** Leave the call. A transport disconnect alone never announces End. */
  async close(): Promise<void> {
    if (this.phase === 'ended') return;
    this.phase = 'ended';
    this.dispose();
    this.emit();
    await this.room.leave();
  }

  dispose(): void {
    this.room.relay?.stop();
    this.capture?.end();
    this.speech(new Set());
    this.delivery.reset();
    this.copies?.stop();
    this.sync?.stop();
    this.seatsOffline?.stop();
    this.peerHistory.clear();
    this.offered.clear();
    for (const id of this.media.keys()) this.forget(id);
  }

  private reject(reason: 'removed' | 'denied' | 'declined'): void {
    this.phase = reason;
    this.dispose();
    void this.room.leave();
    this.emit();
  }

  /** The game changed in Game settings: people whose link no longer holds are put out. */
  recheck(): void {
    const gm = this.opts.gm;
    if (!gm) return;
    const game = gm.game();
    const waiting = this.approvals.waiting;
    for (const { hello, uuid } of waiting) this.onHello(hello, uuid);
    let changed = waiting.length !== this.approvals.waiting.length;
    for (const [id, entry] of this.roster) {
      const guestId = this.guests.get(id);
      const stillThere = guestId
        ? game.guestLinks.some((g) => g.id === guestId && g.key === this.keys.get(id) && g.role === entry.role)
        : game.players.some((p) => p.id === id && p.key === this.keys.get(id));
      if (stillThere) continue;
      this.approvals.forget(id);
      this.room.relay?.stop();
      this.delivery.forget(id);
      const uuid = this.room.peers.get(id)?.uuid;
      if (uuid) this.room.send(make<DeniedMsg>(this.opts.id, { t: 'denied', reason: 'link' }), uuid);
      this.roster.delete(id);
      changed = true;
    }
    // The theme or a switch for everyone was changed in Game settings: tell the table now.
    const qualityChanged = priority(game.priority) !== this.room.priority || (game.quality ?? 'auto') !== this.quality
      || audioQuality(game.audioQuality) !== this.room.audioQuality || (game.recQuality === 'call') !== this.recCall;
    if (changed || qualityChanged || this.lastRules !== game.access?.rules || game.theme !== this.enforcedTheme || JSON.stringify(customOf(game)) !== JSON.stringify(this.customTheme) || !!game.bigAvatars !== this.bigAvatars || !!game.showPrivate !== this.showPrivate) {
      this.sendRoster();
      this.emit();
    }
  }

  // --- internals ---

  /** The key and guest link each admitted page came in with, for recheck(). */
  private readonly keys = new Map<string, string>();
  private readonly guests = new Map<string, string>();

  private readonly feed = new ArchiveFeed((id, uuid, line) => {
    if (!this.opts.gm || this.admittedConnections.get(id) !== uuid || this.guests.has(id)
      || this.room.peers.get(id)?.uuid !== uuid || !this.opts.gm.game().players.some(p => p.id === id)
      || (this.room.buffered(uuid) ?? 0) > 128_000) return false;
    return this.room.trySend(make(this.opts.id, { t: 'archive', line }), uuid);
  });

  private readonly talking = new Set<string>();

  /** One observer for all tracks. The active-speaker tile can only show one of them. */
  speech(active: ReadonlySet<string>): void {
    if (!this.opts.gm || !this.logSaved) return;
    for (const id of this.talking) {
      if (active.has(id)) continue;
      this.talking.delete(id);
      this.log({ type: 'speech', id, on: false });
    }
    for (const id of active) {
      if (this.talking.has(id) || (id !== this.opts.id && this.roster.get(id)?.role !== 'player')) continue;
      this.talking.add(id);
      this.log({ type: 'speech', id, on: true });
    }
  }

  private log(event: LogEvent): void {
    // With "Save full game log" off, nothing at all is written (N3): "off" must mean off,
    // or the folder would still hold private messages.
    if (this.startedAt === null || !this.logSaved) return;
    const line = recordLine(this.startedAt, 'role' in event || event.type === 'speech' ? event.id : this.opts.id, event);
    if (this.opts.gm) {
      this.opts.gm.log(this.startedAt, event, line);
      if (event.type !== 'spectators') this.feed.append(forSeat(line, this.opts.id));
    } else if (this.archivePeriod === this.startedAt) this.archive?.save(line);
  }

  private emit(): void {
    for (const fn of this.listeners) fn();
  }

  private sendRoster(uuid?: string): void {
    if (!this.opts.gm || this.checking || this.phase !== 'in') return;
    const theme = this.opts.gm.game()?.theme;
    const custom = customOf(this.opts.gm.game());
    const big = !!this.opts.gm.game()?.bigAvatars;
    const quality = this.opts.gm.game()?.quality;
    const showPrivate = !!this.opts.gm.game()?.showPrivate;
    this.showPrivate = showPrivate;
    this.enforcedTheme = theme;
    this.customTheme = custom;
    this.bigAvatars = big;
    this.quality = quality ?? 'auto';
    this.room.audioQuality = audioQuality(this.opts.gm.game()?.audioQuality);
    this.room.priority = priority(this.opts.gm.game()?.priority);
    this.recCall = this.opts.gm.game()?.recQuality === 'call';
    this.applyCaps();
    const roster = make<RosterMsg>(this.opts.id, {
      t: 'roster', chatReceipts: true, startedAt: this.startedAt, closed: this.clock.closed, closedAt: this.clock.closedAt, gmName: this.gmName, people: [...this.roster.values()],
      ...(this.screenOn ? { screen: true } : {}),
      ...(this.boardOn && !this.screenOn ? { board: true as const, ink:this.layer.scene ? this.ink : '' } : {}),
      ...(this.musicOn ? { music: true as const } : {}),
      ...(theme ? { theme } : {}),
      ...(custom ? { custom } : {}),
      ...(big ? { big: true } : {}),
      ...(quality ? { quality } : {}),
      ...(this.room.audioQuality !== 'auto' && { audioQuality: this.room.audioQuality }),
      ...(features.adaptiveBitrate && { priority: this.room.priority }),
      ...(this.recCall ? { recCall: true as const } : {}),
      ...(showPrivate ? { showPrivate: true as const } : {}),
      ...(this.saveLog ? {} : { noLog: true as const }),
      ...(this.logsSpectators ? { logSpectators: true as const } : {}),
    });
    // Waiting links receive no information about the people at an idle table.
    for (const id of this.roster.keys()) {
      const target = this.room.peers.get(id)?.uuid;
      if (target && this.admittedConnections.get(id) === target && (!uuid || uuid === target)) {
        const relay = this.room.relay;
        this.room.send(relay?.publishing && this.seatConnection(id) === target ? {...roster,relay:relay.channel} : roster, target);
      }
    }
    // Never broadcast the offline directory or include invitation keys.
    const seats = this.seats();
    const rules = this.opts.gm.game().access?.rules;
    this.lastRules = rules;
    const directory = make<SeatsMsg>(this.opts.id, { t: 'seats', seats });
    for (const seat of seats) {
      if (!seat.uuid || (uuid && uuid !== seat.uuid)) continue;
      this.room.send(directory, seat.uuid);
      if (this.logSaved) this.feed.follow(seat.id, seat.uuid);
      const sent = this.sentRules.get(seat.uuid);
      if (rules && (!sent || sent.rules !== rules || Date.now() - sent.at > 30_000)) {
        for (let i = 0; i < rules.length; i += 24) {
          this.room.send(make<AccessMsg>(this.opts.id, { t: 'rules', rules: rules.slice(i, i + 24) }), seat.uuid);
        }
        this.sentRules.set(seat.uuid, { at: Date.now(), rules });
      }
    }
  }

  /** GM: someone on the roster is no longer connected. */
  private prune(): void {
    this.approvals.prune(id => this.room.peers.get(id)?.uuid);
    // Drop any queued hello from the kicked connection, but allow a fresh join.
    for (const id of this.removedIds) {
      if (this.room.peers.get(id)?.uuid !== this.admittedConnections.get(id)) {
        this.removedIds.delete(id);
        this.admittedConnections.delete(id);
      }
    }
    let changed = false;
    for (const [id, entry] of this.roster) {
      if (this.room.peers.get(id)?.uuid !== this.admittedConnections.get(id)) {
        this.log({ type: 'leave', id, name: entry.name, role: entry.role });
        this.delivery.forget(id);
        this.roster.delete(id);
        const uuid = this.admittedConnections.get(id);
        if (uuid) this.sentRules.delete(uuid);
        this.admittedConnections.delete(id);
        this.guests.delete(id);
        this.keys.delete(id);
        changed = true;
      }
    }
    if (changed) this.sendRoster();
  }

  /** Use only authenticated permanent connections when there is no GM roster. */
  private syncPermanentPeers(): void {
    const seats = this.seatsOffline;
    if (!seats?.ready || this.gmPresent || (this.phase !== 'in' && this.phase !== 'waiting')) return;
    this.phase = 'in';
    this.roster.set(this.opts.id, { id: this.opts.id, name: this.selfName, role: 'player' });
    for (const [id, entry] of this.roster) {
      if (id === this.opts.id || entry.guest) continue;
      if (!this.room.peers.has(id) || seats.revoked(id) || !seats.peers.has(id)) this.roster.delete(id);
    }
    for (const [id, peer] of seats.peers) {
      if (this.room.peers.get(id)?.uuid === peer.uuid) this.roster.set(id, { id, role: 'player', name: peer.name });
    }
    this.openFiles();
    this.emit();
  }

  private presence(now: number): void {
    if (!this.personal || this.phase !== 'in' || this.gmPresent) return;
    for (const { id } of this.roster.values()) {
      const uuid = this.copyConnection(id);
      if (!uuid || now - (this.sentPresence.get(uuid) ?? 0) < 3_000) continue;
      this.sentPresence.set(uuid, now);
      this.room.send(make<PresenceMsg>(this.opts.id, {
        t: 'presence', chatReceipts: true, name: this.selfName, ...this.clock.state,
      }), uuid);
    }
  }

  private hearPresence(msg: PresenceMsg, uuid: string): void {
    if (this.gmPresent || !this.personal || this.copyConnection(msg.from) !== uuid) return;
    this.delivery.advertise(msg.from, uuid, msg.chatReceipts);
    const now = Date.now();
    const previous = this.startedAt;
    this.checking = false;
    const member = this.roster.get(msg.from);
    if (member) member.name = msg.name;
    if (previous !== null && msg.closed >= previous) this.finishPlay(now);
    this.clock.closed = Math.max(this.clock.closed, msg.closed);
    if (msg.startedAt !== null && msg.startedAt > this.clock.closed && now - msg.gmAt < GM_AWAY_MS) {
      if (msg.startedAt > (this.startedAt ?? 0)) {
        if (this.startedAt !== null) this.finishPlay(now);
        if (this.chat.length || this.earlier.length) this.divider('start', msg.startedAt);
        this.clock.begin(msg.startedAt, Math.min(now, msg.gmAt));
      } else if (msg.startedAt === this.startedAt) {
        this.clock.gmAt = Math.max(this.clock.gmAt, Math.min(now, msg.gmAt));
      }
    }
    if (previous !== this.startedAt) this.sentPresence.clear();
    // Never replay between-session conversation. Wait for a matching session ID.
    if (this.startedAt !== null && this.startedAt === msg.startedAt) this.shareHistory(msg.from, uuid);
    this.clock.remember(now);
    this.emit();
  }

  private tick(): void {
    this.ticks++;
    if (this.room.relay && !this.isGm && this.room.relay.state !== 'direct') {
      if (!this.canRelay) this.room.relay.stop();
      else if (this.room.relay.receiving) this.ackRelay();
    }
    const now = Date.now();
    if (this.ticks === 1) {
      this.checkSince = now;
      if (this.seatsOffline) void this.prepareSeat();
    }
    if (this.checking && now - this.checkSince >= CHECK_MS) {
      if (this.isGm) this.checkResume(false);
      else if (this.seatsOffline?.ready && !this.gmPresent) {
        this.checking = false;
        this.emit();
      }
    }
    this.seatsOffline?.tick([...this.room.peers.keys()].filter(id => id.startsWith('p_')));
    if (this.awaitingEcho.size) this.checkEchoes(now);
    this.openFiles();
    this.copies?.tick();
    this.sync?.tick();
    this.capture?.tick();
    if (this.opts.gm) {
      if (this.ticks % 2 === 0) this.sendRoster();
      return;
    }
    // Periodic temporary-link checks also recover from a missed End packet.
    const recheckTemporary = !this.personal && this.ticks % 5 === 0;
    if (this.gmPresent && (this.phase === 'waiting' || (this.phase === 'in' && (!this.admittedByGm || recheckTemporary)))) this.sayHello();
    if (this.phase === 'in') {
      const regular = !!this.personal || [...this.roster.values()].some(e =>
        e.role === 'player' && !e.guest && this.connected(e.id));
      const status = this.clock.observe(now, this.admittedByGm, regular);
      if (status === 'end') this.finishPlay(now);
      if (this.gmWarning !== (status === 'warn')) {
        this.gmWarning = status === 'warn';
        this.emit();
      }
      this.presence(now);
    }
    this.askBoard();
    this.syncScreen();
  }

  private receive(msg: Msg, uuid: string): void {
    // Large pictures go peer to peer, between any two pages (the small one does too); the
    // room has checked that the message came over the sender's own connection.
    if (msg.t === 'pget') return void this.pictures.serve(msg.from, msg.key, this.selfAvatar, uuid);
    if (msg.t === 'ppart') return this.pictures.take(msg.from, msg.key, msg.i, msg.n, msg.data);
    if (msg.t === 'rules' || msg.t === 'challenge' || msg.t === 'proof') {
      if (this.seatsOffline) void this.seatsOffline.receive(msg, uuid).catch(() => undefined);
      return;
    }
    if (msg.t === 'presence') return this.hearPresence(msg, uuid);
    if (msg.t === 'spectators') { this.hearComment(msg, uuid); return; }
    if (msg.t === 'chatAck') {
      if (msg.period === this.startedAt && this.chatConnection(msg.from) === uuid) this.delivery.confirm(msg, uuid);
      return;
    }
    if (msg.t === 'tableChat') return this.hearTableChat(msg, uuid);
    if (msg.t === 'capture') {
      if (this.seatConnection(msg.from) === uuid) this.capture?.receive(msg.from, msg);
      return;
    }
    if (msg.t === 'sync') {
      if (this.copyConnection(msg.from) === uuid) this.sync?.receive(msg.from, msg);
      return;
    }
    if (msg.t === 'copy') {
      if (this.copyConnection(msg.from) !== uuid) return;
      if (msg.op === 'offer' && !this.filesReachable && !this.waitingForStorage) {
        this.waitingForStorage = true;
        this.emit();
      }
      this.copies?.receive(msg);
      return;
    }
    const gm = this.opts.gm;
    if (gm) {
      if (msg.t === 'deleteChat') {
        if (msg.period === this.clock.period && this.chatConnection(msg.from) === uuid) this.erase(msg.id, msg.from);
        return;
      }
      if (msg.t === 'say') {
        if (msg.period !== this.clock.period || this.admittedConnections.get(msg.from) !== uuid) return;
        return void this.accept(msg);
      }
      if (msg.t === 'part') return this.takePart(msg);
      if (msg.t === 'get') return void this.serveMedia(msg, uuid);
      if (msg.t === 'freq') return this.takeFileReq(msg, uuid);
      if (msg.t === 'relay') {
        if (this.room.relay?.publishing && msg.channel === this.room.relay.channel && this.seatConnection(msg.from) === uuid)
          this.room.usingRelay(uuid,msg.ready);
        return;
      }
      if (msg.t === 'mark') {
        if (this.canAnnotate && msg.scene === this.layer.scene && this.seatConnection(msg.from) === uuid
          && this.boardHost.viewers().includes(uuid)) this.acceptMark(msg.from,msg.edit);
        return;
      }
      if (msg.t === 'mget') {
        if (features.boardAnnotations && this.boardOn && this.roster.has(msg.from)
          && this.room.peers.get(msg.from)?.uuid === uuid && this.boardHost.viewers().includes(uuid)) this.sendMarks(uuid);
        return;
      }
      if (msg.t === 'boardAck') {
        this.boardHost.ack(msg.from, uuid, msg.id);
        return;
      }
      if (msg.t === 'bget') {
        // Anyone let in may watch the board (spectators and recording pages too), on the connection they were let in on.
        if (this.boardOn && this.roster.has(msg.from) && this.room.peers.get(msg.from)?.uuid === uuid) {
          this.boardHost.subscribe(msg.from, uuid);
          if (features.boardAnnotations && this.layer.scene)
            this.sendMarks(uuid);
        }
        return;
      }
      if (msg.t !== 'hello') return;
      this.onHello(msg, uuid);
      return;
    }

    // A player's page listens to the GM only.
    if (!this.opts.gmId || msg.from !== this.opts.gmId) return;
    if (msg.t === 'approval') {
      if (!this.opts.guest || this.room.peers.get(msg.from)?.uuid !== uuid) return;
      if (this.phase === 'in' && msg.waiting && this.rosterUuid !== uuid) {
        this.phase = 'waiting';
        this.room.setAdmitted?.(false);
      }
      if (this.phase === 'waiting' && this.awaitingApproval !== msg.waiting) {
        this.awaitingApproval = msg.waiting;
        this.emit();
      }
      return;
    }
    if (msg.t === 'roster') {
      if (this.phase !== 'waiting' && this.phase !== 'in') return;
      const admitted = msg.people.some(e => e.id === this.opts.id);
      if (!admitted) {
        if (this.phase === 'in' && this.rosterUuid === uuid) {
          if (!this.personal && msg.startedAt === null) return void this.close();
          this.phase = 'waiting';
          this.emit();
        }
        return;
      }
      if (!this.personal && msg.startedAt === null) return;
      this.awaitingApproval = false;
      if (this.rosterUuid !== uuid) this.directory = [];
      const wasIn = this.phase === 'in';
      const wasChecking = this.checking;
      const old = this.startedAt;
      // A late roster on the same connection cannot undo a newer Start or End.
      if (this.rosterUuid === uuid) {
        const closed = msg.closed ?? 0;
        if (closed < this.clock.closed || (msg.startedAt !== null && msg.startedAt <= this.clock.closed)) return;
        if (old !== null && (msg.startedAt ?? closed) < old) return;
      }
      if (old !== null && old !== msg.startedAt) {
        this.finishPlay(msg.closedAt || Date.now());
        if (!this.personal) return;
      }
      // A live GM defines the idle chat period, including after a browser change.
      this.clock.closed = msg.closed ?? 0;
      if (msg.startedAt !== null && msg.startedAt !== old) {
        if (wasIn && (!wasChecking || this.chat.length)) this.divider('start', msg.startedAt);
        this.clock.begin(msg.startedAt, Date.now());
      }
      if (this.rosterUuid !== uuid || msg.relay !== this.relayOffer) this.room.relay?.stop();
      this.relayOffer = msg.relay;
      this.rosterUuid = uuid;
      this.delivery.advertise(msg.from, uuid, msg.chatReceipts);
      this.checking = this.gmWarning = false;
      this.clock.gmAt = Date.now();
      this.clock.remember(Date.now());
      this.gmName = msg.gmName;
      this.screenOn = !!msg.screen;
      this.musicOn = !!msg.music;
      const board = !!msg.board;
      if (this.boardOn && !board) this.boardClient.reset();
      if (!board || !this.boardOn) {
        this.layer = emptyLayer();
        this.ink = '';
      }
      this.boardOn = board;
      this.enforcedTheme = msg.theme;
      this.customTheme = msg.custom;
      this.bigAvatars = !!msg.big;
      this.quality = msg.quality ?? 'auto';
      this.room.audioQuality = audioQuality(msg.audioQuality);
      this.room.priority = priority(msg.priority);
      this.recCall = msg.recCall === true;
      this.showPrivate = !!msg.showPrivate;
      this.noLog = !!msg.noLog;
      this.spectatorLog = !!msg.logSpectators;
      this.archivePeriod = !msg.noLog && msg.startedAt !== null ? msg.startedAt : undefined;
      this.roster.clear();
      for (const e of msg.people) this.roster.set(e.id, e);
      this.applyCaps();
      this.phase = 'in';
      if (this.opts.guest || this.opts.watch) this.room.setAdmitted?.(true);
      if (this.personal && this.startedAt !== null) this.shareHistory(msg.from, uuid);
      this.openFiles();
      this.syncScreen();
      this.askBoard();
      // Recover a missed layer even when the map itself already arrived.
      if (features.boardAnnotations && board && this.boardWanted && msg.ink !== undefined && msg.ink !== this.ink)
        this.room.send(make<InkRequest>(this.opts.id, {t:'mget'}), uuid);
      this.emit();
    } else if (msg.t === 'archive') {
      if (this.phase === 'in' && this.archive && this.rosterUuid === uuid &&
          msg.line.period === this.startedAt && this.archivePeriod === this.startedAt && this.logSaved) {
        this.archive.save(forSeat(msg.line, msg.from));
      }
    } else if (msg.t === 'seats') {
      if (!this.personal || this.phase !== 'in' || uuid !== this.rosterUuid) return;
      this.directory = msg.seats;
      this.emit();
    } else if (msg.t === 'fres' || msg.t === 'fpart') {
      // Only from the GM page that let this page in.
      if (uuid !== this.rosterUuid) return;
      if (msg.t === 'fres') this.takeFileRes(msg);
      else this.takeFilePiece(msg);
    } else if (msg.t === 'marks') {
      if (!features.boardAnnotations || this.phase !== 'in' || uuid !== this.rosterUuid || !this.boardOn) return;
      const layer = this.inkReceiver.take(msg);
      if (!layer) return;
      this.ink = msg.ink;
      this.layer = layer;
      this.emit();
    } else if (msg.t === 'board' || msg.t === 'bview') {
      // Only from the GM page that let this page in, and only while it shows the board.
      if (this.phase !== 'in' || uuid !== this.rosterUuid || !this.boardOn) return;
      if (msg.t === 'board') {
        if (this.boardClient.take(msg)) this.room.send(make<BoardAckMsg>(this.opts.id, { t: 'boardAck', id: msg.id }), uuid);
      } else this.boardClient.takeView({ x: msg.x, y: msg.y, w: msg.w, h: msg.h });
    } else if (msg.t === 'chat') {
      if (this.phase !== 'in' || uuid !== this.rosterUuid || msg.period !== this.clock.period) return;
      for (const item of msg.items) if (item.deleted) this.clearAttachment(item.id);
      this.chat = upsert(this.chat, msg.items);
      this.received(msg.items);
      this.acknowledge(msg, uuid);
      this.tidyMedia();
      this.emit();
    } else if (msg.t === 'part') {
      this.takePart(msg);
    } else if (msg.t === 'gone') {
      if (this.media.get(msg.id)?.state === 'loading') this.failMedia(msg.id, 'gone');
    } else if (msg.t === 'ring' || msg.t === 'mute' || msg.t === 'cameraOff') {
      // Only the GM page that let this page in may ring it or mute it: the connection the
      // roster came over (the room already checks that "from" matches the connection).
      if (this.phase !== 'in' || uuid !== this.rosterUuid) return;
      if (msg.t === 'ring') {
        this.rangAll = msg.all === true;
        this.rang++;
      } else if (!this.opts.watch) {
        if (msg.t === 'cameraOff') this.cameraStoppedByGm++;
        else this.mutedByGm++;
      }
      this.emit();
    } else if (msg.t === 'denied') {
      this.reject(msg.reason === 'link' ? 'denied' : msg.reason);
    } else if (msg.t === 'end') {
      if (msg.startedAt === this.startedAt && this.room.peers.get(msg.from)?.uuid === uuid) this.finishPlay(msg.at);
    }
  }
}
