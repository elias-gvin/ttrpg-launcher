import { LocalData } from './localData';
import { Segments, type Segment, type Streams } from './segments';
import { Transfers, digest, validBlock, type Block } from './transfer';

const MAX_CLIP = 12_000_000;
const LIMIT = 4_000_000_000;
interface Request { run: string; period: number }
interface Clip extends Segment, Request {
  id: string;
  owner: string;
  offset: number;
  bytes: number;
  hash: string;
}
export interface SavedClip extends Clip { blob: Blob; sent?: boolean }
type Action = Block | { op: 'invite'; at: number; finishing?: boolean } | { op: 'end' }
  | { op: 'offer'; clip: Clip; token: string } | { op: 'ack'; id: string }
  | { op: 'state'; state: 'local' | 'sending' | 'finishing' | 'stopped' | 'declined' | 'failed' };
export type CaptureBody = Request & Action;

const uuid = (id: unknown) => typeof id === 'string' && /^[a-f0-9-]{36}$/.test(id);
const time = (n: unknown) => typeof n === 'number' && Number.isSafeInteger(n) && n > 0;
export function validCapture(m: CaptureBody) {
  if (!uuid(m.run) || !time(m.period)) return false;
  switch (m.op) {
    case 'invite': return time(m.at) && (m.finishing === undefined || typeof m.finishing === 'boolean');
    case 'end': return true;
    case 'state': return ['local','sending','finishing','stopped','declined','failed'].includes(m.state);
    case 'ack': return uuid(m.id);
    case 'data': case 'read': return validBlock(m);
    case 'offer': {
      const c = m.clip;
      return uuid(m.token) && !!c && Object.keys(c).length === 12 && uuid(c.id) && uuid(c.run)
        && c.period === m.period && c.source === 'personal' && typeof c.owner === 'string'
        && time(c.start) && time(c.duration) && Number.isSafeInteger(c.offset)
        && time(c.bytes) && c.bytes <= MAX_CLIP && typeof c.hash === 'string' && /^[a-f0-9]{64}$/.test(c.hash)
        && ['audio','video','audio+video'].includes(c.tracks)
        && ['video/webm','audio/webm','video/mp4','audio/mp4'].includes(c.type);
    }
    default: return false;
  }
}

interface IO {
  period(): number | null;
  peers(): string[];
  streams(): Streams;
  saveData(): boolean;
  congested?(): boolean;
  send(to: string, msg: CaptureBody): boolean;
  changed(): void;
}

export function clipName(c: Clip) {
  return [c.start, c.source, c.id].join('-') + '.' + c.type.split('/')[1];
}
function metadata({ blob: _blob, sent: _sent, ...clip }: SavedClip): Clip { return clip; }
export function manifest(clips: SavedClip[]) {
  const ends = new Map<string, number>();
  const entries = clips.slice().sort((a,b) => a.start - b.start).map(c => {
    const key = JSON.stringify([c.run, c.owner, c.source]);
    const gap = c.offset - (ends.get(key) ?? 0);
    ends.set(key, c.offset + c.duration);
    return { ...metadata(c), file: clipName(c), gapBeforeMs: Math.max(0, gap), sent: c.sent };
  });
  return new Blob([JSON.stringify({ version: 1, unit: 'ms', offsetFrom: 'session start (estimated)', clips: entries }, null, 2)],
    { type: 'application/json' });
}

/** Only an admitted GM may request a recording. Permission to record and
 * permission to send belong to one request and never survive a reload. */
export class Capture {
  readonly gm: boolean;
  private store: LocalData<SavedClip>;
  private loaded?: Promise<void>;
  private transfers: Transfers;
  private recorder?: Segments;
  private lastContact = 0;
  private clockCorrection = 0;
  private closedRun = '';
  private decision?: Extract<Action, { op: 'state' }>['state'];
  private incoming = new Set<string>();
  private queue: SavedClip[] = [];
  private offeredAt = 0;
  private sharing = false;
  private permission = 0;
  private closing = 0;
  finishing = false;
  private reserved = 0;
  private saving = 0;
  private board?: MediaStream;
  includeShared = false;
  request?: Request;
  clips: SavedClip[] = [];
  readonly responses = new Map<string, string>();
  error = '';
  get recording() { return !!this.recorder; }
  get pending() { return this.queue.length; }
  get uploading() { return this.sharing && this.recording; }
  get writing() { return !!this.saving || !!this.incoming.size || !!this.closing; }
  get invited() { return !!this.request && !this.gm && !this.decision && !this.finishing; }
  get bytes() { return this.clips.reduce((n, c) => n + c.bytes, 0); }
  get sources() { return this.recorder?.sources ?? []; }
  get canStart() { return !!this.io.period() && typeof MediaRecorder !== 'undefined'; }

  constructor(scope: string, readonly me: string, private host: string, private io: IO) {
    this.gm = me === host;
    this.store = new LocalData('recordings', scope);
    this.transfers = new Transfers((to, block) => this.send(to, block), io.congested);
  }
  load() {
    return this.loaded ??= this.store.list().then(clips => {
      this.clips = clips.sort((a,b) => a.start - b.start);
      this.io.changed();
    }).catch(() => {
      this.loaded = undefined;
      this.error = 'Could not open browser storage for recordings.';
      this.io.changed();
    });
  }
  async remove(clips: SavedClip[]) {
    if (this.request || this.writing) return;
    try {
      for (const clip of clips) {
        await this.store.remove(clip.id);
        this.clips = this.clips.filter(c => c !== clip);
      }
    } catch { this.error = 'Some clips could not be deleted.'; }
    this.io.changed();
  }
  private send(to: string, action: Action) {
    const r = this.request;
    return !!r && r.period === this.io.period() && this.io.peers().includes(to)
      && this.io.send(to, { ...r, ...action });
  }
  private announce() {
    this.lastContact = Date.now();
    for (const id of this.io.peers()) this.send(id, { op: 'invite', at: this.lastContact, finishing: this.finishing });
  }
  ask() {
    const period = this.io.period();
    if (!this.gm || !period || this.request) return;
    this.request = { run: crypto.randomUUID(), period };
    this.responses.clear();
    this.error = '';
    this.announce();
    this.io.changed();
  }
  private state(value: typeof this.decision) {
    this.decision = value;
    if (value && !this.gm) this.send(this.host, { op: 'state', state: value });
    this.io.changed();
  }
  decline() { if (this.invited) this.state('declined'); }

  record(send: boolean, extras = false) {
    const r = this.request;
    if (!r || r.period !== this.io.period() || this.recorder || this.finishing || this.closing || !this.canStart ||
        (send && (this.gm || this.io.saveData()))) return;
    if (!this.io.streams().personal?.getTracks().some(t => t.readyState === 'live') && !(this.gm && extras)) {
      this.fail('No microphone or camera track is available.');
      return;
    }
    this.error = '';
    const permission = ++this.permission;
    this.sharing = send;
    this.includeShared = this.gm && extras;
    const correction = this.clockCorrection;
    const recorder = new Segments(() => {
      const { personal, screen, music } = this.io.streams();
      if (!this.gm || !extras) return { personal };
      return { personal, screen, music, board: this.board };
    }, (part, blob) => {
      const clip = { ...part, ...r, id: crypto.randomUUID(), owner: this.me, blob,
        bytes: blob.size, hash: '', offset: part.start + correction - r.period };
      void this.save(clip).then(() => {
        if (send && this.request === r && permission === this.permission && this.sharing && !this.io.saveData()) this.enqueue([clip]);
        this.settled();
      }).catch(() => this.fail('Could not save the latest clip. Check space and export saved clips.'));
    }, reason => { if (this.recorder === recorder) this.fail(reason); });
    this.recorder = recorder;
    this.state(send ? 'sending' : 'local');
    recorder.start();
    this.io.changed();
  }
  setBoard(stream?: MediaStream) { this.board = stream; }
  private fail(reason: string) {
    this.error = reason;
    this.stop();
    this.state('failed');
  }
  stop(flush = false) {
    this.includeShared = false;
    if (this.recorder) {
      this.closing++;
      void this.recorder.stop().then(() => { this.closing--; this.settled(); });
    }
    this.recorder = undefined;
    if (!flush) this.pauseUpload();
    this.state(flush && (this.writing || this.pending) ? 'finishing' : 'stopped');
  }
  private settled() {
    if (this.decision === 'finishing' && !this.writing && !this.pending) this.state('stopped');
    else this.io.changed();
  }
  finish() {
    if (!this.request || this.finishing) return;
    this.finishing = true;
    if (this.gm) this.announce();
    if (this.recording) this.stop(true);
    this.io.changed();
  }
  pauseUpload() {
    this.permission++;
    this.queue = [];
    this.sharing = false;
    this.offeredAt = 0;
    if (!this.gm) {
      this.transfers.reset();
      if (this.decision === 'sending') this.state(this.recording ? 'local' : 'stopped');
    }
    this.settled();
  }
  end(lostContact = false) {
    const r = this.request;
    if (!r) return;
    if (this.gm) for (const id of this.io.peers()) this.send(id, { op: 'end' });
    if (!lostContact) this.closedRun = r.run;
    this.request = undefined;
    this.finishing = false;
    this.stop();
    this.transfers.reset();
    this.responses.clear();
    this.decision = undefined;
    this.io.changed();
  }
  tick(now = Date.now()) {
    if (!this.request) return;
    if (this.io.period() !== this.request.period || (!this.gm &&
        (!this.io.peers().includes(this.host) || now - this.lastContact > 15_000))) {
      if (this.recording) this.error = 'Recording stopped. Lost contact with the GM.';
      this.end(this.io.period() === this.request.period);
      return;
    }
    if (this.gm && now - this.lastContact >= 4000) this.announce();
    if (this.io.saveData() && (this.sharing || this.queue.length)) this.pauseUpload();
    this.transfers.tick(now);
    this.offer();
  }

  private async save(c: SavedClip) {
    this.saving++;
    this.reserved += c.bytes;
    try {
      await this.load();
      if (!this.loaded || c.bytes > MAX_CLIP || this.bytes + this.reserved > LIMIT) throw new Error('Storage limit');
      if (!c.hash) c.hash = await digest(c.blob);
      await this.store.put(c.id, c);
      this.clips.push(c);
    } finally {
      this.reserved -= c.bytes;
      this.saving--;
      this.io.changed();
    }
  }
  get unsent() {
    return this.clips.filter(c => c.owner === this.me && !c.sent && c.period === this.request?.period);
  }
  sendSaved() {
    if (!this.request || this.gm || this.io.saveData()) return;
    this.enqueue(this.unsent);
    if (this.pending && !this.recording) this.state('finishing');
  }
  private enqueue(clips: SavedClip[]) {
    for (const clip of clips) if (!this.queue.includes(clip)) this.queue.push(clip);
    this.offer();
    this.io.changed();
  }
  private offer() {
    const clip = this.queue[0];
    if (!clip || this.io.saveData() || Date.now() - this.offeredAt < 30_000) return;
    this.offeredAt = Date.now();
    this.send(this.host, { op: 'offer', clip: metadata(clip), token: this.transfers.offer(this.host, clip.blob) });
  }
  receive(id: string, msg: CaptureBody) {
    if (msg.period !== this.io.period() || !this.io.peers().includes(id)) return;
    if (msg.op === 'invite' && !this.gm && id === this.host && this.closedRun !== msg.run) {
      this.lastContact = Date.now();
      if (this.request?.run !== msg.run) {
        this.end();
        this.request = { run: msg.run, period: msg.period };
        this.clockCorrection = msg.at - this.lastContact;
        this.io.changed();
      }
      if (msg.finishing) this.finish();
      if (this.decision) this.send(id, { op: 'state', state: this.decision });
      return;
    }
    const r = this.request;
    if (!r || r.run !== msg.run) return;
    if (this.gm) {
      if (msg.op === 'state') { this.responses.set(id, msg.state); this.io.changed(); }
      if (msg.op === 'offer' && msg.clip.owner === id && !this.incoming.has(id)) void this.collect(id, r, msg);
      if (msg.op === 'data') void this.transfers.receive(id, msg).catch(() => this.transfers.reset());
    } else if (id === this.host) {
      if (msg.op === 'end') this.end();
      if (msg.op === 'read' && this.queue.length && !this.io.saveData()) {
        this.offeredAt = Date.now();
        void this.transfers.receive(id, msg).catch(() => this.pauseUpload());
      }
      if (msg.op === 'ack' && this.queue[0]?.id === msg.id) {
        const c = this.queue.shift()!;
        c.sent = true;
        void this.store.put(c.id, c).catch(() => { this.error = 'Delivery confirmed but could not save the receipt.'; this.io.changed(); });
        this.offeredAt = 0;
        this.offer();
        this.settled();
      }
    }
  }
  private async collect(id: string, r: Request, msg: Extract<Action, { op: 'offer' }>) {
    const c = msg.clip;
    this.incoming.add(id);
    try {
      await this.load();
      if (this.request !== r || !this.loaded) return;
      const existing = this.clips.find(x => x.id === c.id);
      if (existing && (existing.hash !== c.hash || existing.owner !== id)) return;
      if (!existing) {
        if (this.bytes + this.reserved + c.bytes > LIMIT) throw new Error('Storage limit');
        const blob = await this.transfers.fetch(id, msg.token, c.bytes, c.hash);
        if (this.request !== r || !this.io.peers().includes(id)) return;
        await this.save({ ...c, blob: blob.slice(0, blob.size, c.type) });
      }
      if (this.request === r) this.send(id, { op: 'ack', id: c.id });
    } catch {
      if (this.request === r) this.error = 'Clip not received. Check space and connection. Sender will retry.';
    } finally { this.incoming.delete(id); this.io.changed(); }
  }
}
