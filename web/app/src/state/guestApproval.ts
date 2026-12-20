import type { HelloMsg } from '../protocol/messages';

export interface JoinRequest {
  id: string;
  role: 'player' | 'watch';
  name: string;
}

type Visit = { hello: HelloMsg; uuid: string };
type Pending = Visit & { request: JoinRequest };

function sameVisit(a: HelloMsg, b: HelloMsg) {
  return a.key === b.key && a.guest === b.guest && a.visit === b.visit;
}

/** GM only. The public UI sees the request, never the invitation or page token.
 * A new tab needs a decision even if it uses the same shared invitation. */
export class GuestApproval {
  private pending = new Map<string, Pending>();
  private accepted = new Map<string, Visit & { until?: number }>();
  private declined = new Map<string, string>();

  get requests() { return Array.from(this.pending.values(), p => p.request); }
  get waiting() { return Array.from(this.pending.values()); }

  check(hello: HelloMsg, uuid: string, request: JoinRequest, required: boolean) {
    const id = hello.from;
    if (this.declined.get(id) === uuid) return 'declined';
    const old = this.accepted.get(id);
    if (!required || (old && sameVisit(old.hello, hello) &&
      (old.uuid === uuid && !old.until || hello.visit && (old.until ?? Infinity) > Date.now()))) {
      this.accept(hello, uuid);
      return 'in';
    }
    const last = this.pending.get(id);
    if (last && last.uuid === uuid && sameVisit(last.hello, hello) && last.request.name === request.name
      && last.request.role === request.role) return 'waiting';
    this.pending.set(id, { hello, uuid, request });
    return 'new';
  }

  decide(request: JoinRequest, allow: boolean) {
    const entry = this.pending.get(request.id);
    // Stale render, e.g. the participant changed their name or reconnected.
    if (!entry || entry.request !== request) return;
    this.pending.delete(request.id);
    if (allow) this.accept(entry.hello, entry.uuid);
    else this.declined.set(request.id, entry.uuid);
    return entry;
  }

  private accept(hello: HelloMsg, uuid: string) {
    this.pending.delete(hello.from);
    this.accepted.set(hello.from, { hello, uuid });
  }

  forget(id: string) {
    this.pending.delete(id);
    this.accepted.delete(id);
  }

  prune(current: (id: string) => string | null | undefined) {
    for (const [id, p] of this.pending) if (current(id) !== p.uuid) this.pending.delete(id);
    for (const [id, uuid] of this.declined) if (current(id) !== uuid) this.declined.delete(id);
    // Keep approval for the same page across a short loss of the data channel.
    for (const [id, entry] of this.accepted) {
      if (current(id) !== entry.uuid) entry.until ??= Date.now() + 30_000;
      if (entry.until && entry.until <= Date.now()) this.accepted.delete(id);
    }
  }
}
