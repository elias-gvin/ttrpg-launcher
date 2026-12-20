// Camera, microphone and speaker handling. No SDK code here.

import { loadPrefs } from '../state/prefs';

export interface Devices {
  cameras: MediaDeviceInfo[];
  mics: MediaDeviceInfo[];
  speakers: MediaDeviceInfo[];
}

export async function listDevices(): Promise<Devices> {
  const all = await navigator.mediaDevices.enumerateDevices();
  return {
    cameras: all.filter((d) => d.kind === 'videoinput'),
    mics: all.filter((d) => d.kind === 'audioinput'),
    speakers: all.filter((d) => d.kind === 'audiooutput'),
  };
}

export interface Capture {
  stream: MediaStream;
  /** Set when one of the two could not be opened; the other still works. */
  problem?: string;
}

export function explainMediaError(err: unknown, what: string): string {
  const name = (err as DOMException)?.name;
  if (name === 'NotAllowedError') {
    return `The browser blocked the ${what}. Click the camera icon in the address bar, allow it, and reload.`;
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return `No ${what} was found.`;
  if (name === 'NotReadableError') return `The ${what} is in use by another program.`;
  return `The ${what} could not be opened (${name ?? 'unknown error'}).`;
}

/** cleanup: the browser's echo cancelling, noise suppression and automatic volume. */
const audioConstraints = (id?: string, cleanup = true): MediaTrackConstraints => ({
  deviceId: id ? { exact: id } : undefined,
  echoCancellation: cleanup,
  noiseSuppression: cleanup,
  autoGainControl: cleanup,
});
export function videoConstraints(id?: string, preferred = loadPrefs().cameraHeight): MediaTrackConstraints {
  const height = preferred === 360 || preferred === 1080 ? preferred : 720;
  return { deviceId: id ? { exact: id } : undefined, width: { ideal: height * 16 / 9 }, height: { ideal: height } };
}

async function open(constraints: MediaStreamConstraints, id?: string): Promise<MediaStream> {
  try {
    return await navigator.mediaDevices.getUserMedia(constraints);
  } catch (err) {
    // A remembered device that is unplugged today: fall back to the default one.
    if (id && (err as DOMException).name === 'OverconstrainedError') {
      const kind = constraints.video ? 'video' : 'audio';
      return navigator.mediaDevices.getUserMedia({ [kind]: true });
    }
    throw err;
  }
}

/**
 * Opens microphone and camera separately, so that a missing or blocked camera does not
 * take the microphone down with it (and the other way round).
 */
export async function capture(micId?: string, camId?: string, cleanup = true, video = true): Promise<Capture> {
  const stream = new MediaStream();
  const problems: string[] = [];
  try {
    const a = await open({ audio: audioConstraints(micId, cleanup) }, micId);
    a.getAudioTracks().forEach((t) => stream.addTrack(t));
  } catch (err) {
    problems.push(explainMediaError(err, 'microphone'));
  }
  if (!video) return { stream, problem: problems.join(' ') || undefined };
  try {
    const v = await open({ video: videoConstraints(camId) }, camId);
    v.getVideoTracks().forEach((t) => stream.addTrack(t));
  } catch (err) {
    problems.push(explainMediaError(err, 'camera'));
  }
  return { stream, problem: problems.join(' ') || undefined };
}

export async function openTrack(kind: 'audio' | 'video', id: string | undefined, cleanup = true): Promise<MediaStreamTrack> {
  const s = await navigator.mediaDevices.getUserMedia(
    kind === 'audio' ? { audio: audioConstraints(id, cleanup) } : { video: videoConstraints(id) },
  );
  return s.getTracks()[0];
}

/** Calls back with the microphone level, 0 to 1, about 15 times a second. */
export function watchLevel(stream: MediaStream, onLevel: (level: number) => void): () => void {
  if (!stream.getAudioTracks().length) return () => undefined;
  const ctx = new AudioContext();
  const source = ctx.createMediaStreamSource(new MediaStream(stream.getAudioTracks()));
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 512;
  source.connect(analyser);
  const buf = new Float32Array(analyser.fftSize);
  const timer = setInterval(() => {
    analyser.getFloatTimeDomainData(buf);
    let peak = 0;
    for (const s of buf) peak = Math.max(peak, Math.abs(s));
    onLevel(Math.min(1, peak * METER_GAIN));
  }, 66);
  return () => {
    clearInterval(timer);
    source.disconnect();
    void ctx.close();
  };
}

/** A moving picture and a quiet tone, for testing without a camera (link flag fake=1). */
export function fakeCapture(label: string): Capture {
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 360;
  const ctx = canvas.getContext('2d')!;
  const hue = Math.floor(Math.random() * 360);
  let t = 0;
  setInterval(() => {
    t++;
    ctx.fillStyle = `hsl(${hue} 35% 22%)`;
    ctx.fillRect(0, 0, 640, 360);
    ctx.fillStyle = `hsl(${hue} 70% 60%)`;
    ctx.fillRect(((t * 6) % 700) - 60, 150, 60, 60);
    ctx.fillStyle = '#fff';
    ctx.font = '32px sans-serif';
    ctx.fillText(`${label}  ${t}`, 20, 50);
  }, 66);
  const stream = canvas.captureStream(15);
  const ac = new AudioContext();
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  gain.gain.value = 0.02;
  osc.frequency.value = 200 + Math.random() * 400;
  const dest = ac.createMediaStreamDestination();
  osc.connect(gain).connect(dest);
  osc.start();
  stream.addTrack(dest.stream.getAudioTracks()[0]);
  return { stream };
}

/**
 * Ask the browser for a screen, a window or a tab, with the tab's sound when it offers
 * it. fake: a drawn picture, for automated tests (a test browser has no picker to click).
 */
export async function captureScreen(fake = false): Promise<MediaStream> {
  if (fake) {
    const canvas = document.createElement('canvas');
    canvas.width = 1280;
    canvas.height = 720;
    const ctx = canvas.getContext('2d')!;
    let t = 0;
    const draw = () => {
      t++;
      ctx.fillStyle = '#f4f1ea';
      ctx.fillRect(0, 0, 1280, 720);
      ctx.fillStyle = '#c0392b';
      ctx.fillRect(((t * 9) % 1400) - 120, 300, 120, 120);
      ctx.fillStyle = '#222';
      ctx.font = '48px sans-serif';
      ctx.fillText(`Shared screen  ${t}`, 40, 80);
    };
    draw();
    const timer = setInterval(draw, 100);
    const stream = canvas.captureStream(10);
    stream.getVideoTracks()[0].addEventListener('ended', () => clearInterval(timer));
    return stream;
  }
  const stream = await navigator.mediaDevices.getDisplayMedia({
    video: true,
    audio: true,
    // Hints the browser may ignore: do not offer this very tab (it would show a picture
    // in a picture), let the GM switch tabs without stopping, offer the computer's sound.
    selfBrowserSurface: 'exclude',
    surfaceSwitching: 'include',
    systemAudio: 'include',
  } as DisplayMediaStreamOptions);
  // Tell the encoder this is text and lines, not a face: keep it sharp before smooth.
  for (const t of stream.getVideoTracks()) t.contentHint = 'detail';
  return stream;
}

export type SoundTest = 'Left' | 'Right' | 'error' | undefined;

/** Send a short tone to each output channel in turn, after the selected sink is ready. */
export function playTestSound(speakerId: string | undefined, report: (state: SoundTest) => void): () => void {
  const ctx = new AudioContext();
  const out = ctx.createMediaStreamDestination();
  const stereo = ctx.createChannelMerger(2);
  stereo.connect(out);
  const el = new Audio();
  el.srcObject = out.stream;
  let closed = false;
  function stop() {
    if (closed) return;
    closed = true;
    el.pause();
    el.srcObject = null;
    out.stream.getTracks().forEach(t => t.stop());
    void ctx.close();
  }
  async function start() {
    await ctx.resume();
    if (closed) return;
    if (speakerId) await el.setSinkId(speakerId);
    if (closed) return;
    await el.play();
    if (closed) return;

    const now = ctx.currentTime;
    report('Left');
    for (const channel of [0, 1]) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const at = now + channel * 0.85;
      osc.frequency.value = 660;
      gain.gain.setValueAtTime(0, at);
      gain.gain.linearRampToValueAtTime(0.18, at + 0.03);
      gain.gain.linearRampToValueAtTime(0, at + 0.65);
      osc.connect(gain).connect(stereo, 0, channel);
      osc.onended = () => {
        if (closed) return;
        if (channel === 0) report('Right');
        else { stop(); report(undefined); }
      };
      osc.start(at);
      osc.stop(at + 0.85);
    }
  }
  void start().catch(() => {
    if (closed) return;
    stop();
    report('error');
  });
  return stop;
}

export const canPickSpeakers = typeof HTMLMediaElement !== 'undefined'
  && 'setSinkId' in HTMLMediaElement.prototype;

/** The level bar shows the peak times this; the sensitivity threshold uses the same scale. */
const METER_GAIN = 1.6;

/**
 * Microphone sensitivity set by hand: a second track that carries the microphone's
 * sound only while it is louder than the threshold.
 *
 * The gate owns the microphone track it listens to ("feed") and stops it when it is
 * closed or given another. Why its own: when the gate's track takes the place of the
 * plain microphone in the call, the SDK stops the track that was sent before, and a
 * gate listening to that one would go silent. So the caller hands over a clone.
 */
export class MicGate {
  readonly track: MediaStreamTrack;
  /** The microphone as the device gives it; also what the level bar should show. */
  feed: MediaStreamTrack;
  private source: MediaStreamAudioSourceNode;

  private constructor(private readonly ctx: AudioContext, private readonly node: AudioWorkletNode, raw: MediaStreamTrack) {
    this.feed = raw;
    this.source = ctx.createMediaStreamSource(new MediaStream([raw]));
    const out = ctx.createMediaStreamDestination();
    this.source.connect(node);
    node.connect(out);
    this.track = out.stream.getAudioTracks()[0];
  }

  /** "raw" becomes the gate's own: pass a clone if the original is used elsewhere. */
  static async create(raw: MediaStreamTrack, threshold: number): Promise<MicGate> {
    const ctx = new AudioContext();
    await ctx.audioWorklet.addModule(new URL('./gate-worklet.js', import.meta.url));
    const gate = new MicGate(ctx, new AudioWorkletNode(ctx, 'table-gate'), raw);
    gate.setThreshold(threshold);
    return gate;
  }

  /**
   * False while the browser holds the sound engine back (it does until the first click
   * on a freshly loaded page). The gate's track is silent until then, so the caller
   * keeps sending the plain microphone.
   */
  get running(): boolean {
    return this.ctx.state === 'running';
  }

  async resume(): Promise<boolean> {
    await this.ctx.resume().catch(() => undefined);
    return this.running;
  }

  /** threshold: 0 to 1 on the level bar. */
  setThreshold(threshold: number): void {
    this.node.port.postMessage({ threshold: threshold / METER_GAIN });
  }

  /** Another microphone was chosen. It becomes the gate's own; the one before is stopped. */
  setSource(raw: MediaStreamTrack): void {
    this.source.disconnect();
    if (this.feed !== raw) this.feed.stop();
    this.feed = raw;
    this.source = this.ctx.createMediaStreamSource(new MediaStream([raw]));
    this.source.connect(this.node);
  }

  close(): void {
    this.source.disconnect();
    this.feed.stop();
    this.track.stop();
    void this.ctx.close();
  }
}
