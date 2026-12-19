import { base64ToBlob, blobToBase64, PART_CHARS } from './chat';

export const BLOCK = PART_CHARS / 4 * 3;
export type Block = { op: 'read'; token: string; i: number } | { op: 'data'; token: string; i: number; data: string };
export function validBlock(b: Block) {
  return typeof b.token === 'string' && b.token.length <= 64 && !!b.token && Number.isSafeInteger(b.i)
    && b.i >= 0 && b.i < 4096 && (b.op === 'read' || (b.op === 'data' && typeof b.data === 'string'
      && b.data.length <= PART_CHARS && /^[A-Za-z0-9+/]+=*$/.test(b.data)));
}
export async function digest(blob: Blob) {
  const values = new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()));
  return Array.from(values, v => v.toString(16).padStart(2, '0')).join('');
}

type Download = {
  token: string; bytes: number; parts: Blob[]; time: number; tries: number;
  resolve(blob: Blob): void; reject(e: Error): void;
};

/** The receiver must ask for each block. Tokens are local to one purpose and peer.
 * Callers check current membership and consent again at send and commit time. */
export class Transfers {
  private sending = new Map<string, { token: string; blob: Blob; expires: number }>();
  private getting = new Map<string, Download>();
  constructor(private send: (id: string, body: Block) => boolean, private congested?: () => boolean) {}

  offer(peer: string, blob: Blob) {
    const token = crypto.randomUUID();
    this.sending.set(peer, { token, blob, expires: Date.now() + 60_000 });
    return token;
  }
  async fetch(peer: string, token: string, bytes: number, hash: string): Promise<Blob> {
    if (this.getting.has(peer)) throw new Error('Already receiving a file from this peer.');
    const blob = bytes === 0 ? new Blob() : await new Promise<Blob>((resolve, reject) => {
      const job = { token, bytes, parts: [], time: Date.now(), tries: 0, resolve, reject };
      this.getting.set(peer, job);
      this.ask(peer, job);
    });
    if (await digest(blob) !== hash) throw new Error('Received data did not match. Retry the transfer.');
    return blob;
  }
  private ask(peer: string, job: Download) {
    job.time = Date.now();
    this.send(peer, { op: 'read', token: job.token, i: job.parts.length });
  }
  async receive(peer: string, b: Block) {
    if (b.op === 'read') {
      const file = this.sending.get(peer);
      if (file?.token !== b.token || b.i * BLOCK >= file.blob.size || file.expires < Date.now()) return;
      file.expires = Date.now() + 60_000;
      if (this.congested?.()) await new Promise(resolve => setTimeout(resolve, 750));
      const data = await blobToBase64(file.blob.slice(b.i * BLOCK, (b.i + 1) * BLOCK));
      if (this.sending.get(peer) === file) this.send(peer, { op: 'data', token: b.token, i: b.i, data });
      return;
    }
    const job = this.getting.get(peer);
    if (!job || job.token !== b.token || job.parts.length !== b.i) return;
    const piece = base64ToBlob(b.data, 'application/octet-stream');
    if (piece.size !== Math.min(BLOCK, job.bytes - b.i * BLOCK)) return;
    job.parts.push(piece);
    job.tries = 0;
    if (job.parts.length * BLOCK < job.bytes) this.ask(peer, job);
    else {
      this.getting.delete(peer);
      job.resolve(new Blob(job.parts));
    }
  }
  tick(now: number) {
    for (const [peer, file] of this.sending) if (now > file.expires) this.sending.delete(peer);
    for (const [peer, job] of this.getting) if (now - job.time > 4000) {
      if (++job.tries <= 4) this.ask(peer, job);
      else {
        this.getting.delete(peer);
        job.reject(new Error('Peer unavailable. Retry when connected.'));
      }
    }
  }
  reset() {
    this.sending.clear();
    for (const job of this.getting.values()) job.reject(new Error('Transfer paused.'));
    this.getting.clear();
  }
}
