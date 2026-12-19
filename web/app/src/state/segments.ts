/** Each clip has its own container header. MediaRecorder timeslices alone
 * would need the start of the recording to play after a lost segment. */
import { loadPrefs } from './prefs';

export type Source = 'personal' | 'music' | 'screen' | 'board';
export type Streams = Partial<Record<Source, MediaStream | null>>;
export interface Segment {
  source: Source;
  start: number;
  duration: number;
  tracks: string;
  type: string;
}
const WINDOW_MS = 15_000;
type Recorder = { recorder: MediaRecorder; tracks: MediaStreamTrack[]; at: number; stop(): void };
export function clipBitrate(rate = loadPrefs().clipRate) {
  return rate === 500 || rate === 2000 ? rate * 1000 : 950_000;
}

export class Segments {
  private readonly videoRate = clipBitrate();
  private live = new Map<Source, Recorder>();
  private closing = new Set<Promise<void>>();
  private timer?: ReturnType<typeof setInterval>;
  private closed = false;
  constructor(private streams: () => Streams, private save: (part: Segment, blob: Blob) => void,
    private fail: (reason: string) => void) {}

  start() {
    this.timer = setInterval(() => this.check(), 500);
    this.check();
  }
  stop() {
    this.closed = true;
    clearInterval(this.timer);
    for (const active of this.live.values()) active.stop();
    this.live.clear();
    return Promise.all(this.closing);
  }
  get sources() { return [...this.live.keys()]; }
  private check() {
    try {
      const current = this.streams();
      for (const key of ['personal', 'music', 'screen', 'board'] as const) {
        const tracks = current[key]?.getTracks().filter(t => t.readyState === 'live') ?? [];
        const old = this.live.get(key);
        if (old) {
          if (old.recorder.state === 'recording' && performance.now() - old.at < WINDOW_MS &&
              tracks.length === old.tracks.length && tracks.every(t => old.tracks.includes(t))) continue;
          old.stop();
          this.live.delete(key);
        }
        if (tracks.length && !this.closed) this.begin(key, tracks);
      }
    } catch { this.fail('Recording unavailable. Check your browser, media sources and free space.'); }
  }
  private begin(source: Source, tracks: MediaStreamTrack[]) {
    const video = tracks.some(t => t.kind === 'video');
    const mimeType = ['webm', 'mp4'].map(t => (video ? 'video/' : 'audio/') + t)
      .find(t => MediaRecorder.isTypeSupported(t));
    if (!mimeType) throw new Error('Unsupported media format.');
    // Use the very same tracks the call uses. Muting and disabling still apply.
    const recorder = new MediaRecorder(new MediaStream(tracks), {
      mimeType, videoBitsPerSecond: this.videoRate, audioBitsPerSecond: 80_000,
    });
    const chunks: Blob[] = [];
    const start = Date.now(), at = performance.now();
    let end: number | undefined;
    recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
    recorder.onerror = () => this.fail('Encoder stopped. The latest clip may be incomplete.');
    let finish!: () => void;
    const closed = new Promise<void>(resolve => { finish = resolve; });
    recorder.onstop = () => {
      this.closing.delete(closed);
      finish();
      const duration = Math.max(1, Math.round((end ?? performance.now()) - at));
      if (!chunks.length) {
        if (duration > 500) this.fail('The browser returned an empty clip.');
        return;
      }
      const blob = new Blob(chunks, { type: mimeType });
      this.save({ start, source, duration, type: mimeType, tracks: tracks.map(t => t.kind).sort().join('+') }, blob);
    };
    recorder.start();
    this.closing.add(closed);
    this.live.set(source, { recorder, tracks, at, stop() {
      end = performance.now();
      if (recorder.state !== 'inactive') recorder.stop();
    } });
  }
}
