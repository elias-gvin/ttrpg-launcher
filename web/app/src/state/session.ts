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

import { make, type ChatMsg, type DeniedMsg, type EndMsg, type HelloMsg, type Msg, type RosterEntry, type RosterMsg, type SayMsg } from '../protocol/messages';
import { Room, type Peer } from '../rtc/room';
import { HISTORY, upsert, viewFor, type ChatItem, type Draft, type LogEvent } from './chat';
import { roll as rollDice } from './dice';
import { admit, type Game } from './game';

/** What the GM's page brings to a session. */
export interface GmSide {
  /** The game as it is now; Game settings can change it while the table is open. */
  game(): Game;
  /** A player was let in: remember the name they use and when. */
  seen(playerId: string, name: string): void;
  /** Something happened that belongs in the session log. */
  log(startedAt: number, event: LogEvent): void;
}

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

  private readonly listeners = new Set<() => void>();
  private readonly removedIds = new Set<string>();
  private ticks = 0;

  constructor(private readonly opts: SessionOptions) {
    this.room = new Room({ room: opts.room, password: opts.password, id: opts.id, name: opts.name, avatar: opts.avatar, watch: opts.watch });
    this.phase = opts.gm ? 'in' : opts.gmId ? 'waiting' : 'free';
    this.selfName = opts.name;
    this.selfAvatar = opts.avatar;
    if (opts.gm) {
      this.startedAt = opts.startedAt ?? Date.now();
      this.gmName = opts.name;
      this.chat = opts.history ?? [];
      this.log({ type: opts.startedAt ? 'resume' : 'start', game: opts.gm.game().name });
    }
    this.room.onChange = () => {
      if (this.opts.gm) this.prune();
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
    for (const e of this.roster.values()) if (e.role === 'watch' && this.room.peers.has(e.id)) n++;
    return n;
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
  /** Send a message or ask for a roll. Returns false when it could not be sent. */
  say(draft: Draft, to?: string): boolean {
    if (draft.kind !== 'text' && draft.kind !== 'roll') return false;
    if (!this.canSay) return false;
    const body = {
      t: 'say' as const,
      id: `${Date.now().toString(36)}${(this.said++).toString(36)}`,
      to: to || undefined,
      ...(draft.kind === 'text' ? { text: draft.text } : { roll: draft.expr, blind: draft.blind || undefined }),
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
  private async accept(msg: SayMsg): Promise<void> {
    const gm = this.opts.gm;
    if (!gm) return;
    const me = this.opts.id;
    const nameOf = (id: string) => (id === me ? this.gmName : this.roster.get(id)?.name);
    const mayTalk = (id: string) => id === me || this.roster.get(id)?.role === 'player';
    // Spectators only read (see DEV-PLAN, M3), and a private message needs a real person.
    if (!mayTalk(msg.from)) return;
    const id = `${msg.from}:${msg.id}`;
    if (this.chat.some((it) => it.id === id)) return;
    let to = msg.to;
    if (to !== undefined && (to === msg.from || !mayTalk(to))) return;
    const item: ChatItem = { id, at: Date.now(), from: msg.from, name: nameOf(msg.from) ?? '?' };
    if (msg.roll !== undefined) {
      // A blind roll is for the GM's eyes; a "To" on it would only confuse.
      if (msg.blind) to = undefined;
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
    } else {
      item.text = msg.text;
    }
    if (to !== undefined) {
      item.to = to;
      item.toName = nameOf(to);
    }
    this.chat = upsert(this.chat, [item]);
    this.log({ type: 'chat', item });
    this.deliver(item);
    this.emit();
  }

  /** GM: pass a message on to every admitted page that may see it. */
  private deliver(item: ChatItem): void {
    const me = this.opts.id;
    for (const id of this.roster.keys()) {
      const view = viewFor(item, id, me);
      if (view) this.sendItems([view], id);
    }
  }

  private sendItems(items: ChatItem[], id: string): void {
    const uuid = this.room.peers.get(id)?.uuid;
    if (!uuid) return;
    // In small batches: one data-channel message has a size limit.
    for (let i = 0; i < items.length; i += 20) {
      this.room.send(make<ChatMsg>(this.opts.id, { t: 'chat', items: items.slice(i, i + 20) }), uuid);
    }
  }

  /** GM: someone was just let in; give them the chat so far. */
  private sendHistory(id: string): void {
    const me = this.opts.id;
    const items = this.chat.filter((it) => !it.error).flatMap((it) => viewFor(it, id, me) ?? []);
    this.sendItems(items.slice(-HISTORY), id);
  }

  /** How this page shows itself: the GM can change both in Game settings while the table is open. */
  selfName: string;
  selfAvatar: string | undefined;

  /**
   * GM: the name or picture was changed in Game settings during the session. Everyone
   * sees it at once (GM, 2026-12-17); messages already in the chat keep the old name.
   */
  setProfile(name: string, avatar: string | undefined): void {
    if (!this.opts.gm || (name === this.selfName && avatar === this.selfAvatar)) return;
    this.selfName = name;
    this.selfAvatar = avatar;
    this.gmName = name;
    this.room.setProfile(name, avatar);
    this.sendRoster();
    this.emit();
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
    if (changed) {
      this.sendRoster();
      this.emit();
    }
  }

  // --- internals ---

  /** The key and guest link each admitted page came in with, for recheck(). */
  private readonly keys = new Map<string, string>();
  private readonly guests = new Map<string, string>();

  private log(event: LogEvent): void {
    if (this.opts.gm && this.startedAt !== null) this.opts.gm.log(this.startedAt, event);
  }

  private emit(): void {
    for (const fn of this.listeners) fn();
  }

  private sendRoster(uuid?: string): void {
    if (!this.opts.gm || this.startedAt === null) return;
    this.room.send(make<RosterMsg>(this.opts.id, {
      t: 'roster', startedAt: this.startedAt, gmName: this.gmName, people: [...this.roster.values()],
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
    if (this.phase === 'waiting' && this.opts.gmId) {
      const gm = this.room.peers.get(this.opts.gmId);
      if (gm?.uuid) {
        // To the GM only: the key must not reach the other players.
        this.room.send(make<HelloMsg>(this.opts.id, {
          t: 'hello', key: this.opts.key ?? '', name: this.opts.name, guest: this.opts.guest,
        }), gm.uuid);
      }
    }
  }

  private receive(msg: Msg, uuid: string): void {
    const gm = this.opts.gm;
    if (gm) {
      if (msg.t === 'say') return void this.accept(msg);
      if (msg.t !== 'hello') return;
      const result = admit(gm.game(), this.removedIds, { from: msg.from, key: msg.key, name: msg.name, guest: msg.guest });
      if (!result.ok) {
        this.room.send(make<DeniedMsg>(this.opts.id, { t: 'denied', reason: result.reason }), uuid);
        return;
      }
      const known = this.roster.get(msg.from);
      if (known && known.name === result.name && known.role === result.role) return this.sendRoster(uuid);
      this.roster.set(msg.from, { id: msg.from, name: result.name, role: result.role });
      this.keys.set(msg.from, msg.key);
      if (msg.guest) this.guests.set(msg.from, msg.guest);
      else this.guests.delete(msg.from);
      if (result.playerId) gm.seen(result.playerId, result.name);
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
      this.roster.clear();
      for (const e of msg.people) this.roster.set(e.id, e);
      if (this.phase === 'waiting' || this.phase === 'in') {
        this.phase = this.roster.has(this.opts.id) ? 'in' : 'waiting';
      }
      this.emit();
    } else if (msg.t === 'chat') {
      this.chat = upsert(this.chat, msg.items);
      this.emit();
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
