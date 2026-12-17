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

import { make, type DeniedMsg, type EndMsg, type HelloMsg, type Msg, type RosterEntry, type RosterMsg } from '../protocol/messages';
import { Room, type Peer } from '../rtc/room';
import { admit, type Game } from './game';

/** What the GM's page brings to a session. */
export interface GmSide {
  /** The game as it is now; Game settings can change it while the table is open. */
  game(): Game;
  /** A player was let in: remember the name they use and when. */
  seen(playerId: string, name: string): void;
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

  private readonly listeners = new Set<() => void>();
  private readonly removedIds = new Set<string>();
  private ticks = 0;

  constructor(private readonly opts: SessionOptions) {
    this.room = new Room({ room: opts.room, password: opts.password, id: opts.id, name: opts.name, avatar: opts.avatar, watch: opts.watch });
    this.phase = opts.gm ? 'in' : opts.gmId ? 'waiting' : 'free';
    if (opts.gm) {
      this.startedAt = opts.startedAt ?? Date.now();
      this.gmName = opts.name;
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

  // --- GM actions ---

  /** Remove someone for the rest of this session. */
  remove(id: string): void {
    if (!this.opts.gm) return;
    this.removedIds.add(id);
    const uuid = this.room.peers.get(id)?.uuid;
    if (uuid) this.room.send(make<DeniedMsg>(this.opts.id, { t: 'denied', reason: 'removed' }), uuid);
    if (this.roster.delete(id)) this.sendRoster();
    this.emit();
  }

  /** End the session for everyone. */
  async end(): Promise<void> {
    if (this.opts.gm) this.room.send(make<EndMsg>(this.opts.id, { t: 'end' }));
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
    for (const id of this.roster.keys()) {
      if (!this.room.peers.has(id)) {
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
      this.sendRoster();
      this.emit();
      return;
    }

    // A player's page listens to the GM only.
    if (!this.opts.gmId || msg.from !== this.opts.gmId) return;
    if (msg.t === 'roster') {
      this.startedAt = msg.startedAt;
      this.gmName = msg.gmName;
      this.roster.clear();
      for (const e of msg.people) this.roster.set(e.id, e);
      if (this.phase === 'waiting' || this.phase === 'in') {
        this.phase = this.roster.has(this.opts.id) ? 'in' : 'waiting';
      }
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
