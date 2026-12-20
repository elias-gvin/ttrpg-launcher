import type { HelloMsg, RosterEntry } from '../protocol/messages';
import { admit, type Admission, type Game } from './game';
import { GuestApproval } from './guestApproval';

type Grant = { uuid: string; key: string; guest?: string; source?: Pick<HelloMsg, 'show' | 'who'> };
type Accepted = Extract<Admission, { ok: true }>;

/** The public roster may go on the wire. Invitations and transport IDs stay
 * private. A reconnect always needs its own grant, even for the same seat. */
export class Membership {
  readonly roster = new Map<string, RosterEntry>();
  private readonly grants = new Map<string, Grant>();
  private readonly kicked = new Map<string, string>();
  approvals = new GuestApproval();

  constructor(
    private connected: (id: string) => string | null | undefined,
    private released: (id: string, uuid: string) => void,
  ) {}

  connection(id: string) {
    const uuid = this.grants.get(id)?.uuid;
    return uuid && this.connected(id) === uuid ? uuid : undefined;
  }

  recordingSource(id: string) {
    return this.grants.get(id)?.source;
  }

  permanent(id: string) {
    const entry = this.roster.get(id);
    if (entry?.role === 'player' && !entry.guest) return this.connection(id);
  }

  check(game: Game, hello: HelloMsg, uuid: string) {
    if (this.connected(hello.from) !== uuid) return;
    if (this.kicked.get(hello.from) !== uuid) this.kicked.delete(hello.from);
    const result = admit(game, this.kicked, hello);
    if (!result.ok) this.approvals.forget(hello.from);
    return result;
  }

  join(msg: HelloMsg, uuid: string, result: Accepted) {
    const id = msg.from;
    const grant = this.grants.get(id);
    const old = this.roster.get(id);
    if (grant?.uuid === uuid && grant.key === msg.key && grant.guest === msg.guest && old?.role === result.role) {
      if (old.name === result.name) return 'present';
      this.roster.set(id, { ...old, name: result.name });
      return 'rename';
    }
    if (grant) this.drop(id);
    const source = result.rec && msg.show ? { show: msg.show, who: msg.who } : undefined;
    this.grants.set(id, { uuid, key: msg.key, guest: msg.guest, source });
    this.roster.set(id, { id, name: result.name, role: result.role,
      ...(msg.guest && { guest: true as const }), ...(result.rec && { rec: true as const }) });
    return 'join';
  }

  stillInvited(id: string, game: Game) {
    const grant = this.grants.get(id);
    const person = this.roster.get(id);
    if (!grant || !person) return false;
    const result = admit(game, this.kicked, { from: id, name: person.name, key: grant.key, guest: grant.guest });
    return result.ok && result.role === person.role && result.rec === person.rec;
  }

  remove(id: string, kick = false) {
    const uuid = this.connection(id);
    if (kick && uuid) this.kicked.set(id, uuid);
    this.approvals.forget(id);
    this.drop(id);
    return uuid;
  }

  private drop(id: string) {
    const grant = this.grants.get(id);
    this.grants.delete(id);
    this.roster.delete(id);
    if (grant) this.released(id, grant.uuid);
  }

  prune() {
    this.approvals.prune(this.connected);
    for (const [id, uuid] of this.kicked) if (this.connected(id) !== uuid) this.kicked.delete(id);
    const left: RosterEntry[] = [];
    for (const [id, entry] of this.roster) {
      if (this.connection(id)) continue;
      left.push(entry);
      this.drop(id);
    }
    return left;
  }

  endPlay() {
    this.approvals = new GuestApproval();
    for (const [id, entry] of this.roster) if (entry.guest || entry.role === 'watch') this.drop(id);
  }
}
