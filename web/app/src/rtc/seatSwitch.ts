import { signChallenge, verifyChallenge, type SeatRule } from '../state/access';

export interface SeatIdentity {
  proof: SeatRule;
  secret: string;
}

type Send = (data: object, uuid: string) => boolean;
const value = (nonce: string) => 'table/switch/1/' + nonce;
const token = (x: unknown): x is string => typeof x === 'string' && /^[a-f0-9-]{36}$/.test(x);

// This channel is opened by a viewer which cannot publish under the occupied ID.
// Unlike a regular table message it cannot rely on a roster entry for the sender.
export class SeatSwitch {
  private issued = new Map<string, { nonce: string; until: number }>();
  private released = false;
  constructor(private seat: SeatIdentity) {}

  async receive(data: unknown, uuid: string, send: Send, release: () => void) {
    if (this.released || !data || typeof data !== 'object' || !('move' in data)) return;
    if (data.move === 'request') {
      for (const [id, c] of this.issued) if (c.until < Date.now()) this.issued.delete(id);
      if (this.issued.size >= 16) return;
      const nonce = crypto.randomUUID();
      this.issued.set(uuid, {nonce, until: Date.now() + 15000});
      send({move:'challenge', nonce}, uuid);
    } else if (data.move === 'confirm' && 'signature' in data && typeof data.signature === 'string' && data.signature.length === 86) {
      const c = this.issued.get(uuid);
      if (!c || c.until < Date.now()) return;
      this.issued.delete(uuid);
      const ok = await verifyChallenge(this.seat.proof, value(c.nonce), data.signature);
      if (!ok || this.released || c.until < Date.now()) return;
      this.released = true;
      send({move:'released', nonce:c.nonce}, uuid);
      release();
    }
  }

  async confirm(data: unknown) {
    if (!data || typeof data !== 'object' || !('move' in data) || data.move !== 'challenge' ||
        !('nonce' in data) || !token(data.nonce)) return;
    return {move:'confirm', nonce:data.nonce, signature:await signChallenge(this.seat.secret, value(data.nonce))};
  }
}
