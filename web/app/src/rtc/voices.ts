// Who is speaking right now, worked out from the sound this page receives (and from its
// own microphone for its own tile).
//
// Why the listener measures it instead of the speaker announcing it: a browser slows the
// timers of a tab that is not in front, and the GM often talks from another tab (the one
// being shared), so an "I am speaking" message would come up to a second late. The
// listener's page is the one in front.

/** Louder than this (peak, 0 to 1) counts as speaking; a quiet room stays below it. */
const LOUD = 0.03;
/** The outline stays this long after the last loud moment, so it does not flicker between words. */
const HOLD_MS = 500;
const EVERY_MS = 100;

interface Voice {
  track: MediaStreamTrack;
  source: MediaStreamAudioSourceNode;
  analyser: AnalyserNode;
  until: number;
}

export class Voices {
  /** IDs of the people speaking now. */
  speaking = new Set<string>();
  /** Called when the set above changed. */
  onChange: () => void = () => undefined;

  private ctx: AudioContext | null = null;
  private readonly voices = new Map<string, Voice>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private readonly buf = new Float32Array(2048);
  // A freshly reloaded page gets no sound engine until the first click.
  private readonly wake = () => void this.ctx?.resume().catch(() => undefined);

  /** The audio track of every person to listen to, by their ID. Call as often as you like. */
  sync(tracks: Map<string, MediaStreamTrack>): void {
    for (const [id, v] of this.voices) {
      if (tracks.get(id) !== v.track) {
        v.source.disconnect();
        this.voices.delete(id);
      }
    }
    for (const [id, track] of tracks) {
      if (this.voices.has(id) || track.readyState !== 'live') continue;
      try {
        const ctx = this.context();
        const source = ctx.createMediaStreamSource(new MediaStream([track]));
        const analyser = ctx.createAnalyser();
        analyser.fftSize = this.buf.length;
        source.connect(analyser);
        this.voices.set(id, { track, source, analyser, until: 0 });
      } catch {
        /* no sound engine in this browser: nobody gets an outline, nothing else breaks */
      }
    }
    if (this.voices.size > 0 && !this.timer) this.timer = setInterval(() => this.measure(), EVERY_MS);
  }

  close(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    for (const v of this.voices.values()) v.source.disconnect();
    this.voices.clear();
    window.removeEventListener('pointerdown', this.wake);
    void this.ctx?.close().catch(() => undefined);
    this.ctx = null;
  }

  private context(): AudioContext {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      window.addEventListener('pointerdown', this.wake);
    }
    return this.ctx;
  }

  private measure(): void {
    const now = Date.now();
    const next = new Set<string>();
    for (const [id, v] of this.voices) {
      if (v.track.enabled && v.track.readyState === 'live') {
        v.analyser.getFloatTimeDomainData(this.buf);
        let peak = 0;
        for (const s of this.buf) {
          const a = s < 0 ? -s : s;
          if (a > peak) peak = a;
        }
        if (peak > LOUD) v.until = now + HOLD_MS;
      }
      if (v.until > now) next.add(id);
    }
    if (next.size !== this.speaking.size || [...next].some((id) => !this.speaking.has(id))) {
      this.speaking = next;
      this.onChange();
    }
  }
}
