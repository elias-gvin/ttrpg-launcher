import { make, type CopyBody, type CopyMsg } from '../protocol/messages';
import { base64ToBlob, blobToBase64, PART_CHARS } from './chat';
import type { CopyQueue, PendingCopy } from './copyQueue';
import { typeOf } from './files';

type Queue = Pick<CopyQueue, 'enqueue' | 'pending' | 'remove' | 'received' | 'confirm'>;
interface IO {
  send(to: string, msg: CopyMsg): boolean;
  online(id: string): boolean;
  ready(): boolean;
  saveData?(): boolean;
  save(name: string, blob: Blob): Promise<void>;
  changed(): void;
}

const CHUNK = PART_CHARS / 4 * 3; // whole base64 groups
const RETRY_MS = 8_000;
const EXPIRE_MS = 120_000;
interface Incoming {
  approved?: boolean;
  paused?: boolean;
  id: string;
  name: string;
  bytes: number;
  parts: Blob[];
  at: number;
  busy: boolean;
  saved: boolean;
}

/** One chunk per round trip. A repeated offer resumes at the first missing chunk.
 * Session validates membership and connection identity in both directions. */
export class Copies {
  pending: PendingCopy[] = [];
  error = '';
  readonly waiting = new Map<string, 'setup' | 'save'>();
  private stopped = false;
  private refresh = 0;
  private incoming = new Map<string, Incoming>();
  get paused() {
    return [...this.incoming].filter(([, job]) => job.paused).map(([from, job]) => ({
      from, id: job.id, name: job.name, bytes: job.bytes,
    }));
  }
  approve(from: string, id: string) {
    const job = this.incoming.get(from);
    if (!job?.paused || job.id !== id || !this.io.online(from)) return;
    job.approved = true;
    job.paused = false;
    this.send(from, id, { op: 'get', i: job.parts.length });
    this.io.changed();
  }
  private offered = new Map<string, number>();
  private sending = new Set<string>();

  constructor(private self: string, private queue: Queue, private io: IO) {}

  async start(): Promise<void> {
    const refresh = ++this.refresh;
    try {
      const items = await this.queue.pending();
      if (this.stopped || refresh !== this.refresh) return;
      this.pending = items;
      this.io.changed();
      this.tick();
    } catch (e) {
      this.fail(e);
    }
  }

  async enqueue(name: string, blob: Blob, to: string[]): Promise<void> {
    if (this.stopped || to.includes(this.self)) throw new Error('Choose another participant.');
    await this.queue.enqueue(name, blob, to);
    await this.start();
  }

  async cancel(id: string): Promise<void> {
    await this.queue.remove(id);
    this.offered.delete(id);
    this.waiting.delete(id);
    await this.start();
  }

  stop(): void {
    this.stopped = true;
    this.incoming.clear();
    this.offered.clear();
    this.waiting.clear();
    this.pending = [];
  }

  private send(to: string, id: string, body: CopyBody): boolean {
    return !this.stopped && this.io.online(to) && this.io.send(to, make<CopyMsg>(this.self, { t: 'copy', id, ...body }));
  }

  private fail(e: unknown): void {
    if (this.stopped) return;
    this.error = e instanceof Error ? e.message : 'File transfer failed.';
    this.io.changed();
  }

  tick(): void {
    if (this.stopped) return;
    const now = Date.now();
    for (const [from, job] of this.incoming) {
      if (!job.busy && now - job.at > EXPIRE_MS) this.incoming.delete(from);
    }
    const seen = new Set<string>();
    for (const { id, to, name, blob } of this.pending) {
      if (seen.has(to)) continue;
      seen.add(to);
      if (!this.io.online(to)) {
        this.offered.delete(id);
        continue;
      }
      if ((this.offered.get(id) ?? 0) > now) continue;
      this.offered.set(id, now + RETRY_MS);
      if (!this.send(to, id, { op: 'offer', name, bytes: blob.size })) this.offered.delete(id);
    }
  }

  receive(msg: CopyMsg): void {
    if (this.stopped || msg.from === this.self || !this.io.online(msg.from)) return;
    if (msg.op === 'offer' || msg.op === 'part') {
      void this.take(msg).catch(e => {
        this.fail(e);
        this.send(msg.from, msg.id, { op: 'wait', reason: 'save' });
      });
    } else void this.reply(msg).catch(e => this.fail(e));
  }

  private async reply(msg: CopyMsg & { op: 'get' | 'ack' | 'wait' }): Promise<void> {
    const { id, from } = msg;
    const copy = this.pending.find(item => item.id === id && item.to === from);
    if (!copy || !this.offered.has(id)) return;
    if (msg.op === 'wait') {
      this.waiting.set(id, msg.reason);
      this.io.changed();
      return;
    }
    if (this.waiting.delete(id)) this.io.changed();
    if (msg.op === 'ack') {
      await this.cancel(id);
      return;
    }
    const begin = msg.i * CHUNK;
    if (this.sending.has(id) || begin >= copy.blob.size) return;
    this.sending.add(id);
    this.offered.set(id, Date.now() + RETRY_MS);
    let data: string;
    try {
      data = await blobToBase64(copy.blob.slice(begin, begin + CHUNK));
    } finally {
      this.sending.delete(id);
    }
    if (this.offered.has(id)) this.send(from, id, { op: 'part', i: msg.i, data });
  }

  private async take(msg: CopyMsg & { op: 'offer' | 'part' }): Promise<void> {
    const { from, id } = msg;
    if (!this.io.ready()) {
      if (msg.op === 'offer') this.send(from, id, { op: 'wait', reason: 'setup' });
      return;
    }
    let job = this.incoming.get(from);
    if (job?.busy) return;
    if (msg.op === 'offer') {
      if (!job && this.incoming.size >= 4) return;
      if (job?.id !== id) {
        job = { id, name: msg.name, bytes: msg.bytes, parts: [], at: Date.now(), busy: false, saved: false };
        this.incoming.set(from, job);
      }
    } else {
      if (!job || job.id !== id || msg.i !== job.parts.length) return;
      const piece = base64ToBlob(msg.data, typeOf(job.name));
      if (piece.size !== Math.min(CHUNK, job.bytes - msg.i * CHUNK)) return;
      job.parts.push(piece);
    }
    job.at = Date.now();
    job.busy = true;
    try {
      if (msg.op === 'offer' && await this.queue.received(from, id)) {
        this.incoming.delete(from);
        this.send(from, id, { op: 'ack' });
        return;
      }
      if (this.stopped || !this.io.online(from) || !this.io.ready()) return;
      if (job.parts.length * CHUNK < job.bytes) {
        if (this.io.saveData?.() && !job.approved) {
          job.paused = true;
          this.io.changed();
          return;
        }
        job.paused = false;
        this.send(from, id, { op: 'get', i: job.parts.length });
        return;
      }
      if (!job.saved) {
        await this.io.save(job.name, new Blob(job.parts, { type: typeOf(job.name) }));
        job.saved = true;
      }
      await this.queue.confirm(from, id);
      this.incoming.delete(from);
      this.error = '';
      this.send(from, id, { op: 'ack' });
      this.io.changed();
    } finally {
      job.busy = false;
    }
  }
}
