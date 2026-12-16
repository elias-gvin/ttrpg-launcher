// Every message the pages send each other over the peer-to-peer data channels.
// Nothing here ever goes through the signalling server (its usage rules, PRD §5.2).
//
// PROTOCOL is raised when a message changes in a way older pages cannot read, so that
// pages on different versions of the site can warn instead of failing silently
// (PRD §12, "version mismatch").

export const PROTOCOL = 1;

interface Base {
  /** Marks the message as ours; other SDK traffic on the channel is ignored. */
  app: 'table';
  v: number;
  /** Stream ID of the sender. */
  from: string;
}

/** Microphone and camera state, so others can show the avatar and the muted badge. */
export interface MediaMsg extends Base { t: 'media'; mic: boolean; cam: boolean; name: string }
/** "I am leaving": lets others drop the tile at once instead of after a timeout. */
export interface ByeMsg extends Base { t: 'bye' }
/** Heartbeat, so a vanished peer is noticed in seconds. */
export interface PingMsg extends Base { t: 'ping' }

export type Msg = MediaMsg | ByeMsg | PingMsg;
type Body<M extends Msg> = Omit<M, 'app' | 'v' | 'from'>;

export function make<M extends Msg>(from: string, body: Body<M>): M {
  return { app: 'table', v: PROTOCOL, from, ...body } as M;
}

export type Parsed =
  | { ok: true; msg: Msg }
  | { ok: false; reason: 'not-ours' | 'newer-version' | 'malformed' };

export function parse(data: unknown): Parsed {
  if (!data || typeof data !== 'object') return { ok: false, reason: 'not-ours' };
  const d = data as Record<string, unknown>;
  if (d.app !== 'table') return { ok: false, reason: 'not-ours' };
  if (typeof d.v !== 'number' || typeof d.from !== 'string' || typeof d.t !== 'string') {
    return { ok: false, reason: 'malformed' };
  }
  if (d.v > PROTOCOL) return { ok: false, reason: 'newer-version' };
  switch (d.t) {
    case 'media':
      if (typeof d.mic !== 'boolean' || typeof d.cam !== 'boolean' || typeof d.name !== 'string') {
        return { ok: false, reason: 'malformed' };
      }
      return { ok: true, msg: d as unknown as MediaMsg };
    case 'bye':
    case 'ping':
      return { ok: true, msg: d as unknown as Msg };
    default:
      return { ok: false, reason: 'malformed' };
  }
}
