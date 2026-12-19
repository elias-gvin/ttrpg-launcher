// Music (N12, decided in OPEN-QUESTIONS 75): the app does not play music itself. The GM
// plays it in any player program routed to a virtual sound device ("TTRPG Music", a
// PipeWire null sink whose monitor the browser lists as an input), and this page sends
// that one input to everyone as its own stream. A browser tab's sound is the fallback
// for a machine without the device. No SDK code here (room.ts publishes the stream).

/** The name the GM's music device is looked for by, in the browser's list of inputs. */
export const MUSIC_DEVICE = 'TTRPG Music';
/** What the music stream asks the encoder for: Opus at this many kbps, in stereo. */
export const MUSIC_KBPS = 128;

/**
 * The input to offer first: the one used last (when it is still there), else the first
 * whose name holds "TTRPG Music" (the browser calls the sink's monitor "Monitor of TTRPG
 * Music"), else none (the GM picks).
 */
export function pickMusicDevice(inputs: readonly { deviceId: string; label: string }[], last?: string): string | undefined {
  if (last && inputs.some((d) => d.deviceId === last)) return last;
  const want = MUSIC_DEVICE.toLowerCase();
  return inputs.find((d) => d.label.toLowerCase().includes(want))?.deviceId;
}

/** True when this input looks like the GM's music device. */
export const isMusicDevice = (label: string) => label.toLowerCase().includes(MUSIC_DEVICE.toLowerCase());

/**
 * True for an input that is the sound of a real output ("Monitor of Built-in Audio"):
 * it carries everything the computer plays, the players' voices included, so they would
 * hear themselves. The music device's own monitor is the one that is meant.
 */
export const isOutputMonitor = (label: string) => /^monitor of /i.test(label.trim()) && !isMusicDevice(label);

/**
 * Ask for stereo Opus at MUSIC_KBPS in a session description. Used on the answer that
 * comes back to the music's sending page: what the receiver says it wants is what the
 * browser's Opus encoder follows (without it, Chrome sends mono at about 32 kbps, which
 * is fine for a voice and poor for music). Other codecs and lines stay as they are.
 */
export function musicSdp(sdp: string): string {
  const nl = sdp.includes('\r\n') ? '\r\n' : '\n';
  const lines = sdp.split(nl);
  const opus = new Set<string>();
  for (const l of lines) {
    const m = /^a=rtpmap:(\d+) opus\/48000/i.exec(l);
    if (m) opus.add(m[1]);
  }
  if (!opus.size) return sdp;
  const want: Record<string, string> = { stereo: '1', 'sprop-stereo': '1', maxaveragebitrate: String(MUSIC_KBPS * 1000) };
  const seen = new Set<string>();
  const out = lines.map((l) => {
    const m = /^a=fmtp:(\d+) (.*)$/.exec(l);
    if (!m || !opus.has(m[1])) return l;
    seen.add(m[1]);
    const params = m[2].split(';').map((p) => p.trim()).filter(Boolean);
    const kept = params.filter((p) => !(p.split('=')[0].trim().toLowerCase() in want));
    return `a=fmtp:${m[1]} ${[...kept, ...Object.entries(want).map(([k, v]) => `${k}=${v}`)].join(';')}`;
  });
  // An Opus payload without an fmtp line: add one right after its rtpmap.
  for (const pt of opus) {
    if (seen.has(pt)) continue;
    const at = out.findIndex((l) => l.toLowerCase().startsWith(`a=rtpmap:${pt} opus/`));
    out.splice(at + 1, 0, `a=fmtp:${pt} ${Object.entries(want).map(([k, v]) => `${k}=${v}`).join(';')}`);
  }
  return out.join(nl);
}

/** The level sent to everyone: 0 to 1, a plain number from a slider. */
export const clampLevel = (v: number) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 1);

/** Where the music comes from: an input device, or a browser tab. */
export type MusicSource = { kind: 'device'; deviceId: string } | { kind: 'tab' };

/**
 * Open the music source. A device is opened with every voice clean-up off (they would
 * cut and pump the music) and two channels; a tab through the browser's share picker,
 * which needs a picture too in Chrome: the picture is stopped at once and only the sound
 * is kept. fake: a quiet stereo tone instead of a tab (tests have no picker to click).
 */
export async function captureMusic(source: MusicSource, fake = false): Promise<MediaStream> {
  if (source.kind === 'device') {
    const s = await navigator.mediaDevices.getUserMedia({
      audio: {
        // No ID: the browser has not named its inputs to this page yet (no microphone was
        // opened); the default input then, and the menu lists them by name next time.
        deviceId: source.deviceId ? { exact: source.deviceId } : undefined,
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
        channelCount: { ideal: 2 },
      },
    });
    return new MediaStream(s.getAudioTracks());
  }
  if (fake) return fakeMusic();
  const s = await navigator.mediaDevices.getDisplayMedia({
    video: true,
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: { ideal: 2 } },
    // Hints: offer tabs first, never this tab, and let the GM switch tabs without stopping.
    // No whole-system sound: it holds the players' voices too, which would come back to them.
    preferCurrentTab: false,
    selfBrowserSurface: 'exclude',
    surfaceSwitching: 'include',
    systemAudio: 'exclude',
  } as DisplayMediaStreamOptions);
  // A window or a whole screen may still bring the system's sound (Chrome on Windows): only
  // a tab is taken. A browser that does not say what was picked is trusted.
  const surface = (s.getVideoTracks()[0]?.getSettings() as { displaySurface?: string } | undefined)?.displaySurface;
  if (surface && surface !== 'browser') {
    for (const t of s.getTracks()) t.stop();
    throw new Error('Pick a browser tab, not a window or a screen.');
  }
  for (const t of s.getVideoTracks()) t.stop();
  const audio = s.getAudioTracks();
  if (!audio.length) throw new Error('No sound came with it. Pick a tab and tick "Share tab audio".');
  return new MediaStream(audio);
}

/** Two tones, one per ear, so a test can tell stereo from mono. */
function fakeMusic(): MediaStream {
  const ctx = new AudioContext();
  const out = ctx.createMediaStreamDestination();
  out.channelCount = 2;
  const merge = ctx.createChannelMerger(2);
  [330, 495].forEach((f, ch) => {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.frequency.value = f;
    g.gain.value = 0.05;
    osc.connect(g).connect(merge, 0, ch);
    osc.start();
  });
  merge.connect(out);
  const track = out.stream.getAudioTracks()[0];
  track.addEventListener('ended', () => void ctx.close());
  return out.stream;
}

/**
 * The level sent to everyone: the source goes through a gain before it is sent, so the
 * GM can turn the music down for the table without touching the player program. The
 * output track is what is published; it stays the same track when the level changes.
 */
export class MusicMix {
  readonly output: MediaStream;
  private readonly ctx: AudioContext;
  private readonly gain: GainNode;
  private readonly src: MediaStreamAudioSourceNode;

  constructor(readonly input: MediaStream, level: number) {
    this.ctx = new AudioContext({ latencyHint: 'playback', sampleRate: 48000 });
    this.src = this.ctx.createMediaStreamSource(input);
    this.gain = this.ctx.createGain();
    this.gain.gain.value = clampLevel(level);
    const dest = this.ctx.createMediaStreamDestination();
    // Keep two channels all the way: a mono source is spread to both, stereo stays stereo.
    dest.channelCount = 2;
    dest.channelCountMode = 'explicit';
    this.src.connect(this.gain).connect(dest);
    this.output = dest.stream;
    // Opened from a click, so it may run; a page that has not been clicked yet waits for one
    // (music started again by itself after the GM's page was opened again, 2026-12-19):
    // the first click or key on the page lets it run.
    void this.ctx.resume().catch(() => undefined);
    this.ctx.onstatechange = () => this.onState?.();
    if (typeof window !== 'undefined' && this.ctx.state !== 'running') {
      const wake = () => {
        void this.ctx.resume().then(() => {
          if (this.ctx.state === 'running' || this.ctx.state === 'closed') {
            window.removeEventListener('pointerdown', wake);
            window.removeEventListener('keydown', wake);
          }
        }, () => undefined);
      };
      window.addEventListener('pointerdown', wake);
      window.addEventListener('keydown', wake);
    }
  }

  /** False while the browser holds the sound back until a click on the page: the players then get silence. */
  get running(): boolean {
    return this.ctx.state === 'running';
  }

  /** Called when `running` may have changed. */
  onState?: () => void;

  setLevel(v: number): void {
    // A short ramp: a jump in level clicks.
    const now = this.ctx.currentTime;
    this.gain.gain.cancelScheduledValues(now);
    this.gain.gain.setTargetAtTime(clampLevel(v), now, 0.03);
  }

  /** Pause what is sent (the GM is away), without stopping the source. */
  setPaused(paused: boolean): void {
    for (const t of this.output.getAudioTracks()) t.enabled = !paused;
  }

  close(): void {
    this.src.disconnect();
    for (const t of this.input.getTracks()) t.stop();
    for (const t of this.output.getTracks()) t.stop();
    void this.ctx.close().catch(() => undefined);
  }
}
