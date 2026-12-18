// The GM's bell (N5): a short two-tone chime made by the page itself, no sound file.
//
// It plays through its own sound engine, not through the tiles, so it is heard on a page
// that is away (where every tile is muted), and on the speakers the person chose in
// Settings where the browser lets a page pick them (Chrome, Edge).

/** The two notes: a falling major third, soft and short, like a doorbell (ding, dong). */
export const BELL_NOTES: readonly { hz: number; at: number; length: number }[] = [
  { hz: 880, at: 0, length: 1.2 },
  { hz: 698.46, at: 0.32, length: 1.6 },
];
/** Loudness of one note at its peak (0..1). Two notes overlap, so they stay well below 1. */
export const BELL_LEVEL = 0.3;

type Ctx = AudioContext & { setSinkId?: (id: string) => Promise<void> };
let ctx: Ctx | null = null;
let sink: string | undefined;

/** How long a ring waits for a suspended sound engine to start before it gives up on the sound. */
export const RESUME_WAIT_MS = 300;

/**
 * Start the sound engine if the browser lets it. `resume()` on a page that has not been
 * clicked since it was loaded (a reload) may never settle, so it is raced with a short wait;
 * a ring must not hang, and rings must not pile up behind it.
 */
async function running(c: Ctx): Promise<boolean> {
  if (c.state === 'suspended') {
    await Promise.race([
      c.resume().catch(() => undefined),
      new Promise((r) => setTimeout(r, RESUME_WAIT_MS)),
    ]);
  }
  return c.state === 'running';
}

/**
 * Play the bell once. `speakerId` is the output chosen in Settings, if any. Never throws:
 * a page that cannot make sound just stays quiet. Resolves true when the sound was played;
 * false when the page could not make sound (e.g. not clicked since a reload: the table then
 * shows the bell banner, and a click on it starts the sound engine for the next ring).
 */
export async function playBell(speakerId?: string): Promise<boolean> {
  try {
    ctx ??= new AudioContext() as Ctx;
    const c = ctx;
    if (speakerId && speakerId !== sink && c.setSinkId) {
      // Remembered only when it worked, so a failed choice is tried again next time.
      try {
        await c.setSinkId(speakerId);
        sink = speakerId;
      } catch {
        /* stays on the speakers it had */
      }
    }
    if (!(await running(c))) return false;
    const start = c.currentTime + 0.02;
    for (const n of BELL_NOTES) note(c, n.hz, start + n.at, n.length);
    return true;
  } catch {
    /* no sound engine here */
    return false;
  }
}

/** Call from a click: lets the sound engine start, so the next ring is heard. Never throws. */
export function wakeBell(): void {
  try {
    ctx ??= new AudioContext() as Ctx;
    if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
  } catch {
    /* no sound engine here */
  }
}

/** One bell note: the tone and a quiet overtone, struck at once and fading away. */
function note(c: AudioContext, hz: number, at: number, length: number): void {
  const out = c.createGain();
  out.gain.setValueAtTime(0.0001, at);
  out.gain.exponentialRampToValueAtTime(BELL_LEVEL, at + 0.01);
  out.gain.exponentialRampToValueAtTime(0.0001, at + length);
  out.connect(c.destination);
  for (const [mult, level] of [[1, 1], [2.76, 0.18]] as const) {
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = 'sine';
    osc.frequency.value = hz * mult;
    g.gain.value = level;
    osc.connect(g).connect(out);
    osc.start(at);
    osc.stop(at + length + 0.05);
  }
}
