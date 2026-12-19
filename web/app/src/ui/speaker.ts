// Who is shown big in the "Speaker big" layout (N6).
//
// The big place changes only after someone else has TALKED for SWITCH_MS in all, so a
// cough or a "yes" does not make the screen jump. Pauses between phrases do not start the
// count again (GM, 2026-12-19: measured, a person who paused for half a second never got
// the big place): the talking time adds up as long as no pause is longer than PAUSE_MS.
// While nobody talks the last speaker stays big (GM, same day). This page's own person is
// never made big here: nobody needs to watch themselves talk (and they are not in "others").
// The choice itself is a pure function, so it is unit-tested; the hook only keeps its
// state and wakes the page when a switch is due.

import { useEffect, useRef, useState } from 'react';

/** Talking time, in all, before someone takes the big place. */
export const SWITCH_MS = 1500;
/** A silence this long and the waiting person starts from nothing again. */
export const PAUSE_MS = 2500;

export interface SpeakerState {
  /** Shown big now. */
  big: string | null;
  /** Talked while someone else is big: becomes big once "talked" reaches SWITCH_MS. */
  candidate: string | null;
  /** How long the candidate has talked in all, up to "at". */
  talked: number;
  /** When this state was worked out. */
  at: number;
  /** Whether the candidate was talking at "at" (the time since then counts). */
  on: boolean;
  /** When the candidate was last heard. */
  heard: number;
}

export const NO_SPEAKER: SpeakerState = { big: null, candidate: null, talked: 0, at: 0, on: false, heard: 0 };

export interface SpeakerInput {
  /** The people who can be big: everyone shown except this page's own person, in the order shown. */
  others: string[];
  /** Who is speaking now (Voices). May hold this page's own ID too: it is ignored. */
  speaking: ReadonlySet<string>;
  /** Big before anyone has spoken, and when the big person leaves: the GM, if shown. */
  first?: string;
  now: number;
  hold?: number;
  pause?: number;
}

export function nextSpeaker(s: SpeakerState, { others, speaking, first, now, hold = SWITCH_MS, pause = PAUSE_MS }: SpeakerInput): SpeakerState {
  if (others.length === 0) return NO_SPEAKER;
  // Keep the last person who spoke, also while nobody talks or only this page's own person does.
  const big = s.big && others.includes(s.big) ? s.big : first && others.includes(first) ? first : others[0];
  const none = { big, candidate: null, talked: 0, at: now, on: false, heard: 0 };
  const talking = others.filter((id) => speaking.has(id));
  // The big person still talks: no change, and whoever talked over them starts again.
  if (talking.includes(big)) return none;
  // The one already waiting: their talking time since the last look is added.
  let c = s.candidate !== null && s.candidate !== big && others.includes(s.candidate) ? s.candidate : null;
  // Back after too long a silence: from nothing again.
  if (c && !s.on && now - s.heard > pause) c = null;
  let talked = c ? s.talked + (s.on ? Math.max(0, now - s.at) : 0) : 0;
  let heard = c ? (s.on ? now : s.heard) : 0;
  if (c && talked >= hold) return { ...none, big: c };
  if (c && !talking.includes(c)) {
    // Quiet now. Someone else talks, or the pause got too long: they lose their place.
    if (talking.length > 0 || now - heard > pause) c = null;
    else return { big, candidate: c, talked, at: now, on: false, heard };
  }
  if (!c) {
    if (talking.length === 0) return none;
    c = talking[0];
    talked = 0;
  }
  return { big, candidate: c, talked, at: now, on: true, heard: now };
}

/** The ID to show big, or undefined while "Speaker big" is not in use. */
export function useSpeaker(on: boolean, others: string[], speaking: ReadonlySet<string>, first?: string): string | undefined {
  const state = useRef<SpeakerState>(NO_SPEAKER);
  const [, wake] = useState(0);
  const next = on ? nextSpeaker(state.current, { others, speaking, first, now: Date.now() }) : NO_SPEAKER;
  // Same input, same answer: safe to keep during render, also when React renders twice.
  state.current = next;
  // Voices tells the page only when someone starts or stops: a person who keeps talking
  // changes nothing, so the page is woken when their talking time is up.
  const due = next.candidate && next.on ? next.at + (SWITCH_MS - next.talked) : 0;
  useEffect(() => {
    if (!due) return;
    const t = setTimeout(() => wake((n) => n + 1), Math.max(0, due - Date.now()) + 20);
    return () => clearTimeout(t);
  }, [due]);
  return next.big ?? undefined;
}
