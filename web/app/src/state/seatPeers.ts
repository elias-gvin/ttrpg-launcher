import { randomId } from '../protocol/link';
import { make, type AccessMsg } from '../protocol/messages';
import { matchesKey, signChallenge, validRule, verifyChallenge, verifyRule, type SeatRule } from './access';

interface Options {
  room: string;
  password: string;
  gmId: string;
  id: string;
  key: string;
  pin: string;
  proof: SeatRule;
  seatSecret: string;
}
interface IO {
  name(): string;
  uuid(id: string): string | undefined;
  send(msg: AccessMsg, uuid: string): void;
  changed(): void;
  denied(): void;
}

const challenge = (room: string, gm: string, verifier: string, owner: string, nonce: string, name: string) =>
  JSON.stringify([room, gm, verifier, owner, nonce, name]);

/** Offline admission for permanent players. Only signed public policy goes into the cache. */
export class SeatPeers {
  ready = false;
  readonly peers = new Map<string, { uuid: string; name: string }>();
  private readonly pending = new Map<string, { uuid: string; nonce: string; tick: number }>();
  private readonly rules = new Map<string, SeatRule>();
  private readonly prefix: string;
  private ticks = 0;
  private stopped = false;

  constructor(private readonly opts: Options, private readonly io: IO) {
    this.prefix = 'table.seats.v1:' + JSON.stringify([opts.room, opts.gmId, opts.pin]) + ':';
  }

  async start(): Promise<void> {
    const { proof, id, key, seatSecret, pin, room, gmId } = this.opts;
    if (this.stopped || this.ready) return;
    try {
      const probe = randomId(24);
      if (proof.id !== id || !await verifyRule(pin, room, gmId, proof)
        || !await matchesKey(proof, key, this.opts.password)
        || !await verifyChallenge(proof, probe, await signChallenge(seatSecret, probe))) {
        return this.deny();
      }
    } catch {
      return this.deny();
    }
    if (this.stopped) return;
    if (typeof window !== 'undefined') window.addEventListener('storage', this.storageChanged);
    const cached: SeatRule[] = [];
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!k?.startsWith(this.prefix)) continue;
        try {
          const r: unknown = JSON.parse(localStorage.getItem(k) ?? 'null');
          if (validRule(r) && k === this.prefix + r.id) cached.push(r);
        } catch { /* ignore a damaged entry independently of the rest */ }
      }
    } catch { /* storage disabled, use verified in-memory policy */ }
    await this.learn(cached);
    if (this.stopped) return;
    if (!this.rules.has(id) || this.rules.get(id)!.revision < proof.revision) this.remember(proof);
    if (this.rules.get(id)?.publicKey !== proof.publicKey) return this.deny();
    this.ready = true;
    this.io.changed();
  }

  private readonly storageChanged = (e: StorageEvent) => {
    if (!e.key?.startsWith(this.prefix) || !e.newValue) return;
    try {
      const rule: unknown = JSON.parse(e.newValue);
      if (validRule(rule) && e.key === this.prefix + rule.id) void this.learn([rule]);
    } catch { /* ignore malformed cache writes */ }
  };

  stop(): void {
    if (typeof window !== 'undefined') window.removeEventListener('storage', this.storageChanged);
    this.stopped = true;
    this.ready = false;
    this.pending.clear();
    this.peers.clear();
  }

  private deny(): void {
    if (this.stopped) return;
    this.stop();
    this.io.denied();
  }

  revoked(id: string): boolean {
    return this.rules.get(id)?.keyHash === null;
  }

  private remember(rule: SeatRule): void {
    this.rules.set(rule.id, rule);
    this.peers.delete(rule.id);
    try {
      const key = this.prefix + rule.id;
      const value = JSON.stringify(rule);
      if (localStorage.getItem(key) !== value) localStorage.setItem(key, value);
    } catch { /* still enforce this rule for the lifetime of the page */ }
  }

  /** Recheck after each async verification. A newer batch may have finished first. */
  private async learn(batch: SeatRule[]): Promise<void> {
    const { room, gmId, pin, id, proof } = this.opts;
    let changed = false;
    for (const rule of batch) {
      if (this.stopped || !validRule(rule) || rule.revision <= (this.rules.get(rule.id)?.revision ?? 0)) continue;
      if (!await verifyRule(pin, room, gmId, rule)) continue;
      if (this.stopped || rule.revision <= (this.rules.get(rule.id)?.revision ?? 0)) continue;
      const peer = this.peers.get(rule.id);
      if (peer && this.io.uuid(rule.id) === peer.uuid) this.sendRules(peer.uuid, [rule]);
      this.remember(rule);
      changed = true;
    }
    if (!changed || this.stopped) return;
    for (const peer of this.peers.values()) this.sendRules(peer.uuid);
    if ((this.rules.get(id)?.revision ?? 0) > proof.revision) return this.deny();
    if (this.ready) this.io.changed();
  }

  private sendRules(uuid: string, rules = [...this.rules.values()]): void {
    for (let i = 0; i < rules.length; i += 24) {
      this.io.send(make<AccessMsg>(this.opts.id, { t: 'rules', rules: rules.slice(i, i + 24) }), uuid);
    }
  }

  tick(ids: Iterable<string>): void {
    if (!this.ready) return;
    this.ticks++;
    const connected = new Set(ids);
    let changed = false;
    for (const [id, peer] of this.peers) {
      if (!connected.has(id) || this.io.uuid(id) !== peer.uuid) {
        this.peers.delete(id);
        changed = true;
      }
    }
    for (const id of this.pending.keys()) if (!connected.has(id)) this.pending.delete(id);
    for (const id of connected) {
      const uuid = this.io.uuid(id);
      if (!uuid || id === this.opts.id || id === this.opts.gmId) continue;
      const known = this.peers.has(id);
      if (known && this.ticks % 15 !== 0) continue;
      if (known) this.sendRules(uuid);
      let request = this.pending.get(id);
      if (!request || request.uuid !== uuid || this.ticks - request.tick >= 3) {
        request = { uuid, nonce: randomId(24), tick: this.ticks };
        this.pending.set(id, request);
      }
      this.io.send(make<AccessMsg>(this.opts.id, { t: 'challenge', nonce: request.nonce }), uuid);
    }
    if (changed) this.io.changed();
  }

  async receive(msg: AccessMsg, uuid: string): Promise<void> {
    const { room, gmId, id, seatSecret, proof } = this.opts;
    const from = msg.from;
    if (this.stopped || from === id || this.io.uuid(from) !== uuid) return;
    // The pinned GM signature is authoritative even when a relay is not yet admitted.
    if (msg.t === 'rules') return this.learn(msg.rules);
    if (!this.ready || from === gmId) return;
    const { nonce } = msg;
    if (msg.t === 'challenge') {
      const name = this.io.name().slice(0, 120);
      const signature = await signChallenge(seatSecret, challenge(room, gmId, from, id, nonce, name));
      if (!this.ready || this.io.uuid(from) !== uuid) return;
      this.io.send(make<AccessMsg>(id, { t: 'proof', nonce, signature, name, rule: proof }), uuid);
      return;
    }
    const request = this.pending.get(from);
    if (!request || request.uuid !== uuid || request.nonce !== nonce || from !== msg.rule.id) return;
    if (!await verifyChallenge(msg.rule, challenge(room, gmId, id, from, nonce, msg.name), msg.signature)) return;
    await this.learn([msg.rule]);
    if (!this.ready || this.pending.get(from) !== request || this.io.uuid(from) !== uuid) return;
    const current = this.rules.get(from);
    if (!current) return;
    if (current.revision !== msg.rule.revision || current.publicKey !== msg.rule.publicKey
      || current.keyHash !== msg.rule.keyHash || current.signature !== msg.rule.signature) {
      this.sendRules(uuid, [current]);
      return;
    }
    this.pending.delete(from);
    const previous = this.peers.get(from);
    const name = msg.name.trim().slice(0, 40) || 'Player';
    this.peers.set(from, { uuid, name });
    if (!previous) this.sendRules(uuid);
    if (!previous || previous.name !== name) this.io.changed();
  }
}
