// Camera, microphone and speaker handling. No SDK code here.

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

function explain(err: unknown, what: string): string {
  const name = (err as DOMException)?.name;
  if (name === 'NotAllowedError') {
    return `The browser blocked the ${what}. Click the camera icon in the address bar, allow it, and reload.`;
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return `No ${what} was found.`;
  if (name === 'NotReadableError') return `The ${what} is in use by another program.`;
  return `The ${what} could not be opened (${name ?? 'unknown error'}).`;
}

const audioConstraints = (id?: string): MediaTrackConstraints => ({
  deviceId: id ? { exact: id } : undefined,
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
});
const videoConstraints = (id?: string): MediaTrackConstraints => ({
  deviceId: id ? { exact: id } : undefined,
  width: { ideal: 1280 },
  height: { ideal: 720 },
});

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
export async function capture(micId?: string, camId?: string): Promise<Capture> {
  const stream = new MediaStream();
  const problems: string[] = [];
  try {
    const a = await open({ audio: audioConstraints(micId) }, micId);
    a.getAudioTracks().forEach((t) => stream.addTrack(t));
  } catch (err) {
    problems.push(explain(err, 'microphone'));
  }
  try {
    const v = await open({ video: videoConstraints(camId) }, camId);
    v.getVideoTracks().forEach((t) => stream.addTrack(t));
  } catch (err) {
    problems.push(explain(err, 'camera'));
  }
  return { stream, problem: problems.join(' ') || undefined };
}

export async function openTrack(kind: 'audio' | 'video', id: string): Promise<MediaStreamTrack> {
  const s = await navigator.mediaDevices.getUserMedia(
    kind === 'audio' ? { audio: audioConstraints(id) } : { video: videoConstraints(id) },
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
    onLevel(Math.min(1, peak * 1.6));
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

export const canPickSpeakers = typeof HTMLMediaElement !== 'undefined'
  && 'setSinkId' in HTMLMediaElement.prototype;
