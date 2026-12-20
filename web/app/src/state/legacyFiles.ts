import { make, type FilePartMsg, type FileReqMsg, type FileResMsg } from '../protocol/messages';
import { BlobParts, sendBlobParts } from './blobParts';
import { kindOf, sentMax, typeOf, type FileEntry, type FileReq, type FileResult, type FilesHost } from './files';

export const MAX_QUEUED = 20;
export const FILE_TIMEOUT_MS = 20_000;

type Request = Extract<FileReq, { op: 'list' | 'read' }>;
type Reply = Omit<FileResMsg, 'app' | 'v' | 'from' | 't' | 'id'>;
interface Pending {
  uuid: string;
  request: Request;
  read?: { entry: FileEntry; parts: BlobParts };
  progress(): void;
  done(result: FileResult): void;
}

interface LegacyIO {
  gm(): string | undefined;
  source(player: string, uuid: string): FilesHost | undefined;
  send(msg: FileReqMsg | FilePartMsg | FileResMsg, uuid: string): void;
}

/** One-way import from a seat's former folder. No writes or destination
 * selection on the wire. The local workspace handles saving a new copy. */
export class LegacyFiles {
  private readonly pending = new Map<string, Pending>();
  private readonly queues = new Map<string, { tail: Promise<void>; waiting: number }>();
  private stopped = false;

  constructor(private readonly me: string, private readonly io: LegacyIO) {}

  async request(request: Request): Promise<FileResult> {
    const uuid = this.io.gm();
    if (this.stopped || !uuid) return { ok: false, error: 'away' };
    const id = crypto.randomUUID();
    return new Promise(resolve => {
      let timer: ReturnType<typeof setTimeout>;
      const job: Pending = {
        uuid, request,
        progress: () => {
          clearTimeout(timer);
          timer = setTimeout(() => job.done({ ok: false, error: 'timeout' }), FILE_TIMEOUT_MS);
        },
        done: result => {
          clearTimeout(timer);
          this.pending.delete(id);
          resolve(result);
        },
      };
      this.pending.set(id, job);
      job.progress();
      this.io.send(make<FileReqMsg>(this.me, { t: 'freq', id, ...request }), uuid);
    });
  }

  connectionChanged() {
    const current = this.io.gm();
    for (const job of this.pending.values()) {
      if (this.stopped || job.uuid !== current) job.done({ ok: false, error: 'away' });
    }
  }

  stop() {
    this.stopped = true;
    this.connectionChanged();
  }

  receive(msg: FileResMsg | FilePartMsg, uuid: string) {
    const job = this.pending.get(msg.id);
    if (!job || job.uuid !== uuid || uuid !== this.io.gm()) return;
    if (msg.t === 'fres') {
      if (job.read) return;
      if (!msg.ok) return job.done({ ok: false, error: msg.error ?? 'failed', entry: msg.entry });
      if (job.request.op === 'list') return job.done({ ok: true, files: msg.files, more: msg.more });
      const { name } = job.request;
      if (!msg.entry || msg.entry.name !== name || msg.entry.bytes > sentMax(kindOf(name)!)) {
        return job.done({ ok: false, error: 'failed' });
      }
      job.read = { entry: msg.entry, parts: new BlobParts(msg.entry.bytes) };
    } else if (!job.read?.parts.add(msg)) return;

    const { entry, parts } = job.read;
    if (!parts.complete) return job.progress();
    try {
      job.done({ ok: true, entry, blob: parts.finish(typeOf(entry.name)) });
    } catch {
      job.done({ ok: false, error: 'failed' });
    }
  }

  /** The GM serializes reads per player. Recheck access after disk I/O and
   * between batches so removal or a device switch also ends an active read. */
  serve(msg: FileReqMsg, uuid: string) {
    if (this.stopped) return;
    const { from, id } = msg;
    const reply = (result: Reply) => this.io.send(make<FileResMsg>(this.me, { t: 'fres', id, ...result }), uuid);
    const host = this.io.source(from, uuid);
    if (!host || (msg.op !== 'list' && msg.op !== 'read')) return reply({ ok: false, error: 'denied' });
    const current = () => !this.stopped && this.io.source(from, uuid) === host;
    const queue = this.queues.get(from) ?? { tail: Promise.resolve(), waiting: 0 };
    if (queue.waiting >= MAX_QUEUED) return reply({ ok: false, error: 'busy' });
    this.queues.set(from, queue);
    queue.waiting++;
    queue.tail = queue.tail.then(async () => {
      if (!current()) return;
      const req: Request = msg.op === 'list' ? { op: 'list' } : { op: 'read', name: msg.name! };
      const result = await host.serve(from, false, req);
      if (!current()) return;
      if (!result.ok) return reply(result);
      const { files, entry, more, blob } = result;
      reply({ ok: true, files, entry, more });
      if (blob?.size) await sendBlobParts(blob, part => {
        if (!current()) return false;
        this.io.send(make<FilePartMsg>(this.me, { t: 'fpart', id, ...part }), uuid);
        return true;
      });
    }).catch(() => {
      if (current()) reply({ ok: false, error: 'failed' });
    }).finally(() => {
      if (--queue.waiting === 0) this.queues.delete(from);
    });
  }
}
