import { trackFields, type NowPlaying, type TrackDetails } from '../protocol/nowPlaying';

const states = ['playing', 'paused', 'ended', 'stopped', 'unknown'] as const;
const movements = ['seek', 'jump', 'item'] as const;
type Snapshot = {
  state: typeof states[number];
  track: TrackDetails | null;
  positionMs?: number;
  movement?: typeof movements[number];
  previousPositionMs?: number;
};

export type MusicEvent = { type: 'music'; version: 2 } & (
  | { action: 'start' | 'switch'; source: 'device' | 'tab' }
  | { action: 'end' }
  | ({ action: 'observe' } & Snapshot)
);

const position = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;

/** Validate the music payload separately from the common JSONL envelope. */
export function validMusic(row: MusicEvent): boolean {
  if (row.version !== 2) return false;
  const fields = new Set(['type', 'version', 'action', 'schema', 'period', 'eventId', 'actor', 'at', 'offsetMs', 'audience']);
  if (row.action === 'start' || row.action === 'switch') {
    fields.add('source');
    if (row.source !== 'tab' && row.source !== 'device') return false;
  } else if (row.action === 'observe') {
    for (const key of ['state','track','positionMs','movement','previousPositionMs']) fields.add(key);
    if (!states.includes(row.state) || (row.positionMs !== undefined && !position(row.positionMs)) ||
        (row.movement !== undefined && !movements.includes(row.movement)) ||
        (row.previousPositionMs !== undefined && (!row.movement || !position(row.previousPositionMs)))) return false;
    if (row.track !== null) {
      if (!row.track || typeof row.track !== 'object' || !Object.keys(row.track).length) return false;
      if (!Object.entries(row.track).every(([key, text]) => trackFields.some(field => key === field) &&
          typeof text === 'string' && text.trim().length && text.length <= 160)) return false;
    }
  } else if (row.action !== 'end') return false;
  return Object.keys(row).every(key => fields.has(key));
}

/** Record state changes, not a row per poll. A player signal can accompany a
 * metadata change. Neither a seek nor a new player item proves a replay. */
export class MusicTimeline {
  private last?: Snapshot;
  private signal?: string;

  observe(input: unknown, current?: NowPlaying): MusicEvent | undefined {
    const raw = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
    const state = states.find(s => s === raw.state) ?? 'unknown';
    const track: TrackDetails = {};
    for (const key of trackFields) if (current?.[key]) track[key] = current[key];
    const next: Snapshot = { state, track: Object.keys(track).length ? track : null };
    if (position(raw.positionMs)) next.positionMs = raw.positionMs;
    const movement = movements.find(m => m === raw.movement);
    if (movement && typeof raw.signal === 'string' && raw.signal.length <= 80 && raw.signal && raw.signal !== this.signal) {
      this.signal = raw.signal;
      next.movement = movement;
      if (position(raw.previousPositionMs)) next.previousPositionMs = raw.previousPositionMs;
    }
    const last = this.last;
    this.last = next;
    if (!next.movement && (last?.state ?? 'unknown') === state &&
        trackFields.every(k => next.track?.[k] === last?.track?.[k])) return;
    return { type: 'music', version: 2, action: 'observe', ...next };
  }
}
