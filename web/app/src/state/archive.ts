import { trackFields } from '../protocol/nowPlaying';
import { validItem, viewFor, type LogEvent } from './chat';
import { LocalData } from './localData';

export type RecordLine = LogEvent & {
  schema: 1;
  period: number;
  eventId: string;
  actor: string;
  at: string;
  offsetMs: number;
  audience: 'table' | 'direct' | 'gm' | 'spectators';
};

export function recordLine(period: number, actor: string, event: LogEvent, now = Date.now()): RecordLine {
  const item = event.type === 'chat' || event.type === 'spectators' ? event.item : undefined;
  const time = item && Math.abs(item.at) <= 8.64e15 ? item.at : now;
  return { ...event, schema: 1, period, actor: item?.from ?? actor,
    eventId: item ? (item.deleted ? 'delete:' : 'chat:') + item.id : crypto.randomUUID(),
    at: new Date(time).toISOString(), offsetMs: time - period,
    audience: item?.spectators ? 'spectators' : item?.to ? 'direct' : item?.roll?.blind && !item.roll.revealed ? 'gm' : 'table' };
}

export function validRecord(value: unknown): value is RecordLine {
  if (!value || typeof value !== 'object') return false;
  const row = value as RecordLine;
  if (row.schema !== 1 || !Number.isSafeInteger(row.period) || row.period <= 0 ||
      typeof row.eventId !== 'string' || row.eventId.length > 160 || !row.eventId ||
      typeof row.actor !== 'string' || typeof row.at !== 'string' || !Number.isFinite(Date.parse(row.at)) ||
      !Number.isFinite(row.offsetMs) || !['direct', 'gm', 'table'].includes(row.audience)) return false;
  switch (row.type) {
    case 'chat': return validItem(row.item);
    case 'scene': return typeof row.name === 'string' && row.name.length <= 255;
    case 'speech': return typeof row.on === 'boolean' && row.actor === row.id;
    case 'music-track': {
      if (row.track === null) return !('repeat' in row) && (row.stopped === undefined || row.stopped === true);
      if (!row.track || typeof row.track !== 'object' || 'stopped' in row ||
          (row.repeat !== undefined && row.repeat !== true)) return false;
      const fields = Object.keys(row.track);
      return fields.length > 0 && fields.every(key => trackFields.some(field => {
        const value = row.track?.[field];
        return key === field && typeof value === 'string' && value.length > 0 && value.length <= 160;
      }));
    }
    case 'music-source': return row.source === 'device' || row.source === 'tab';
    case 'join': case 'leave': case 'remove': case 'rename': return typeof row.name === 'string' && typeof row.id === 'string';
    case 'share': case 'music': case 'board': return typeof row.on === 'boolean';
    case 'start': case 'end': case 'resume': return typeof row.game === 'string';
    case 'reveal': return typeof row.id === 'string' && (!row.result || validItem(row.result));
    default: return false;
  }
}

export function readArchive(text: string): RecordLine[] {
  return text.split('\n').flatMap(line => {
    try {
      const row = JSON.parse(line);
      return validRecord(row) ? [row] : [];
    } catch { return []; }
  });
}

/** Archive visibility never modifies chat visibility. Blind totals stay on the GM until Reveal. */
export function forSeat(line: RecordLine, gm: string): RecordLine {
  if (line.type !== 'chat' || !line.item.roll?.blind || line.item.roll.revealed) return line;
  return { ...line, item: viewFor(line.item, line.item.to ?? '', gm) ?? { ...line.item, roll: { blind: true } } };
}

export class SeatArchive {
  private queue = Promise.resolve();
  private failed = new Map<string, RecordLine>();
  private readonly data: LocalData<RecordLine>;
  constructor(scope: string, private changed: () => void) {
    this.data = new LocalData('session-logs', scope);
  }
  get missing() { return this.failed.size; }
  save(line: RecordLine) {
    const key = line.period + '/' + line.eventId;
    this.queue = this.queue.then(async () => {
      try {
        await this.data.put(key, line);
        if (this.failed.delete(key)) this.changed();
      } catch {
        this.failed.set(key, line);
        this.changed();
      }
    });
  }
  retry() { for (const row of this.failed.values()) this.save(row); }
  async export() {
    await this.queue;
    const all = await this.data.list();
    const rows = new Map(all.map(line => [line.period + '/' + line.eventId, line]));
    for (const [key, line] of this.failed) rows.set(key, line);
    return new Blob([...rows.values()].sort((a,b) => a.period - b.period || a.offsetMs - b.offsetMs ||
      a.eventId.localeCompare(b.eventId)).map(row => JSON.stringify(row) + '\n'), { type: 'application/x-ndjson' });
  }
}

/** A slow seat catches up a few events at a time. Always recheck admission before sending. */
export class ArchiveFeed {
  private history: RecordLine[] = [];
  private cursors = new Map<string, { uuid: string; next: number }>();
  constructor(private readonly send: (id: string, uuid: string, line: RecordLine) => boolean) {}
  reset(lines: RecordLine[] = []) { this.history = lines; this.cursors.clear(); }
  follow(id: string, uuid: string) {
    if (this.cursors.get(id)?.uuid !== uuid) this.cursors.set(id, { uuid, next: 0 });
    this.pump(id);
  }
  append(line: RecordLine) {
    this.history.push(line);
    for (const id of this.cursors.keys()) this.pump(id);
  }
  private pump(id: string) {
    const cursor = this.cursors.get(id)!;
    for (let n = 0; n < 32 && cursor.next < this.history.length; n++) {
      if (!this.send(id, cursor.uuid, this.history[cursor.next])) break;
      cursor.next++;
    }
  }
}
