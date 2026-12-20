import { make, type GetMsg, type GoneMsg, type PartMsg, type SayMsg } from '../protocol/messages';
import { BlobParts, sendBlobParts } from './blobParts';
import { safeExt, safeFileName, safeType, viewFor, type ChatItem } from './chat';

export const MEDIA_TIMEOUT_MS = 20_000;
export const OCTET = 'application/octet-stream';
export interface MediaState { state: 'loading' | 'ready' | 'failed' | 'gone'; url?: string }
type Deliver = (blob: Blob, name: string) => void;
type Loading = { state: 'loading'; uuid?: string; parts?: BlobParts; timer?: ReturnType<typeof setTimeout>; deliver?: Deliver };
type Entry = Loading | { state: 'ready'; blob: Blob; url?: string } | { state: 'gone' | 'failed' };
type Upload = { msg: SayMsg; parts: BlobParts; gmOn: boolean };
interface AttachmentIO {
  gm?: {
    saveMedia?(file: string, blob: Blob): Promise<void>;
    loadMedia?(file: string): Promise<Blob | null>;
  };
  current(): readonly ChatItem[];
  earlier(): readonly ChatItem[];
  connection(id: string): string | undefined;
  gmConnection(): string | undefined;
  send(msg: PartMsg | GetMsg | GoneMsg, uuid: string): void;
  changed(): void;
}

/** The chat owns messages and their audience. This page owns transfers, downloads
 * and temporary URLs. A message on disk needs no in-memory copy until opened. */
export class ChatAttachments {
  private readonly media = new Map<string, Entry>();
  private readonly uploads = new Map<string, Upload>();
  private readonly offered = new Map<string, { item: ChatItem; viewers: Set<string> }>();
  private stopped = false;

  constructor(private readonly me: string, private readonly io: AttachmentIO) {}

  find(id: string) {
    return this.io.current().find(it => it.id === id) ?? this.io.earlier().find(it => it.id === id);
  }

  state(id: string): MediaState | undefined { return this.media.get(id); }
  blob(id: string) {
    const entry = this.media.get(id);
    return entry?.state === 'ready' ? entry.blob : undefined;
  }

  // One unfinished upload per connection. Keep the GM privacy setting from
  // announcement time even when it changes between the first and last piece.
  announce(msg: SayMsg, gmOn: boolean) {
    const uuid = this.io.connection(msg.from);
    const what = msg.image ?? msg.file;
    if (uuid && what) this.uploads.set(uuid, { msg, parts: new BlobParts(what.bytes), gmOn });
  }

  takeUpload(piece: PartMsg, uuid: string) {
    const up = this.uploads.get(uuid);
    if (!up || up.msg.from !== piece.from || up.msg.id !== piece.id || !up.parts.add(piece) || !up.parts.complete) return;
    this.uploads.delete(uuid);
    try {
      return { msg: up.msg, gmOn: up.gmOn, blob: up.parts.finish(up.msg.image?.type ?? OCTET) };
    } catch { return; }
  }

  upload(id: string, blob: Blob, uuid: string) {
    return this.send(id, blob, uuid, () => this.io.gmConnection() === uuid);
  }

  private send(id: string, blob: Blob, uuid: string, allowed: () => boolean) {
    return sendBlobParts(blob, part => {
      if (this.stopped || !allowed()) return false;
      this.io.send(make<PartMsg>(this.me, { t: 'part', id, ...part }), uuid);
      return true;
    });
  }

  /** Prepare metadata before logging. Arbitrary downloads always end in .bin on disk. */
  async prepare(item: ChatItem, msg: SayMsg, blob: Blob, save: boolean) {
    const base = item.id.replace(/[^A-Za-z0-9_-]/g, '_');
    let name: string;
    if (msg.image) {
      const ext = blob.type.split('/')[1]?.replace('jpeg', 'jpg') ?? 'bin';
      name = base + '.' + ext;
    } else if (msg.file) {
      const ext = safeExt(msg.file.name);
      name = base + (ext === 'bin' ? '' : '.' + ext) + '.bin';
    } else return;
    const gm = this.io.gm;
    let file: string | undefined;
    if (save && gm?.saveMedia && gm.loadMedia) {
      try {
        await gm.saveMedia(name, blob);
        file = name;
      } catch { /* Serve from memory for the rest of this page's lifetime. */ }
    }
    if (msg.image) item.image = { ...msg.image, type: blob.type, bytes: blob.size, file };
    else if (msg.file) item.file = { name: safeFileName(msg.file.name), type: safeType(msg.file.type), bytes: blob.size, file };
  }

  /** Only allocate a URL after the chat has accepted the message into this period. */
  commit(item: ChatItem, blob: Blob) {
    if (!this.stopped && !(item.image ?? item.file)?.file) this.hold(item, blob);
  }

  private hold(item: ChatItem, blob: Blob) {
    this.forget(item.id);
    // Only pictures get a URL on the app's origin. Other files are downloads only.
    if (!item.image && blob.type !== OCTET) blob = new Blob([blob], { type: OCTET });
    this.media.set(item.id, { state: 'ready', blob, url: item.image ? URL.createObjectURL(blob) : undefined });
    return blob;
  }

  /** Only a connection that received the message can still open it after a divider. */
  offeredTo(items: ChatItem[], uuid: string) {
    for (const item of items) {
      if (!(item.image || item.file) || this.find(item.id)?.deleted) continue;
      const offer = this.offered.get(item.id) ?? { item, viewers: new Set<string>() };
      offer.viewers.add(uuid);
      this.offered.set(item.id, offer);
    }
  }

  async serve({ from, id }: GetMsg, uuid: string) {
    const active = () => !this.stopped && this.io.connection(from) === uuid;
    if (!active()) return;
    const offer = this.offered.get(id);
    const item = this.io.current().find(it => it.id === id) ?? (offer?.viewers.has(uuid) ? offer.item : undefined);
    // Same answer for missing, private and unavailable attachments.
    const gone = () => this.io.send(make<GoneMsg>(this.me, { t: 'gone', id }), uuid);
    const what = item?.image ?? item?.file;
    if (!item || !what || !viewFor(item, from, this.me)) return gone();
    let blob = this.blob(id);
    if (!blob && what.file) blob = await this.io.gm?.loadMedia?.(what.file).catch(() => null) ?? undefined;
    if (!active()) return;
    if (!blob) return gone();
    await this.send(id, blob, uuid, () => {
      if (!active()) return false;
      if (!this.find(id)?.deleted) return true;
      gone();
      return false;
    });
  }

  /** A download can finish even after the chat panel closes. */
  open(id: string, deliver?: Deliver) {
    const item = this.find(id);
    const what = item?.image ?? item?.file;
    if (this.stopped || !item || !what || (deliver && !item.file)) return;
    const entry = this.media.get(id);
    if (entry?.state === 'ready') {
      if (deliver) this.handOver(item, entry.blob, deliver);
      return;
    }
    if (entry?.state === 'loading') {
      if (deliver) entry.deliver = deliver;
      return;
    }
    if (entry?.state === 'gone' && !deliver) return;
    const request: Loading = { state: 'loading', deliver };
    this.media.set(id, request);
    this.io.changed();
    if (this.io.gm) {
      const read = what.file && this.io.gm.loadMedia ? this.io.gm.loadMedia(what.file) : Promise.resolve(null);
      void read.then(blob => {
        if (blob) this.complete(item, request, blob);
        else this.fail(id, request, 'gone');
      }, () => this.fail(id, request));
      return;
    }
    request.uuid = this.io.gmConnection();
    if (!request.uuid) return this.fail(id, request);
    request.parts = new BlobParts(what.bytes);
    this.watch(id, request);
    this.io.send(make<GetMsg>(this.me, { t: 'get', id }), request.uuid);
  }

  private watch(id: string, request: Loading) {
    clearTimeout(request.timer);
    request.timer = setTimeout(() => this.fail(id, request), MEDIA_TIMEOUT_MS);
  }

  receive(msg: PartMsg | GoneMsg, uuid: string) {
    const request = this.media.get(msg.id);
    if (request?.state !== 'loading' || request.uuid !== uuid) return;
    if (msg.t === 'gone') return this.fail(msg.id, request, 'gone');
    if (!request.parts?.add(msg)) return;
    if (!request.parts.complete) return this.watch(msg.id, request);
    const item = this.find(msg.id);
    if (!item || item.deleted) return this.forget(msg.id);
    let blob: Blob;
    try { blob = request.parts.finish(item.image?.type ?? OCTET); }
    catch { return this.fail(msg.id, request); }
    this.complete(item, request, blob);
  }

  private complete(item: ChatItem, request: Loading, blob: Blob) {
    if (this.media.get(item.id) !== request) return;
    const held = this.hold(item, blob);
    if (request.deliver) this.handOver(item, held, request.deliver);
    else this.io.changed();
  }

  private handOver(item: ChatItem, blob: Blob, deliver: Deliver) {
    if (!item.file) return;
    deliver(blob, item.file.name);
    // With no saved file the GM holds the only copy.
    if (!this.io.gm || item.file.file) this.forget(item.id);
    this.io.changed();
  }

  private fail(id: string, request: Loading, state: 'failed' | 'gone' = 'failed') {
    if (this.media.get(id) !== request) return;
    this.forget(id);
    this.media.set(id, { state });
    this.io.changed();
  }

  closePicture(id: string) {
    if (!this.io.gm || !this.find(id)?.image?.file) return;
    this.forget(id);
    this.io.changed();
  }

  private forget(id: string) {
    const entry = this.media.get(id);
    if (entry?.state === 'ready' && entry.url) URL.revokeObjectURL(entry.url);
    if (entry?.state === 'loading') clearTimeout(entry.timer);
    this.media.delete(id);
  }

  clear(id: string) {
    this.offered.delete(id);
    this.forget(id);
  }

  release(uuid: string) {
    if (!this.io.gm) {
      for (const [id, entry] of this.media) {
        if (entry.state === 'loading' && entry.uuid === uuid) this.fail(id, entry);
      }
      return;
    }
    this.uploads.delete(uuid);
    for (const [id, offer] of this.offered) {
      offer.viewers.delete(uuid);
      if (!offer.viewers.size) this.offered.delete(id);
    }
  }

  divider() {
    this.uploads.clear();
    const visible = new Set(this.io.earlier().map(it => it.id));
    for (const id of this.media.keys()) if (!visible.has(id) && !this.offered.has(id)) this.forget(id);
  }

  stop() {
    this.stopped = true;
    this.uploads.clear();
    this.offered.clear();
    for (const id of this.media.keys()) this.forget(id);
  }
}
