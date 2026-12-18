// Who is shown big in the "Speaker big" layout (N6).
//
// The big place changes only after someone else has spoken for SWITCH_MS without a break,
// so a cough or a "yes" does not make the screen jump. This page's own person is never
// made big here: nobody needs to watch themselves talk (and they are not in "others").
// The choice itself is a pure function, so it is unit-tested; the hook only keeps its
// state and wakes the page when a switch is due.

import { useEffect, useRef, useState } from 'react';

export const SWITCH_MS = 1500;

export interface SpeakerState {
  /** Shown big now. */
  big: string | null;
  /** Speaking while someone else is big, since "since": becomes big after SWITCH_MS. */
  candidate: string | null;
  since: number;
}

export const NO_SPEAKER: SpeakerState = { big: null, candidate: null, since: 0 };

export interface SpeakerInput {
  /** The people who can be big: everyone shown except this page's own person, in the order shown. */
  others: string[];
  /** Who is speaking now (Voices). May hold this page's own ID too: it is ignored. */
  speaking: ReadonlySet<string>;
  /** Big before anyone has spoken, and when the big person leaves: the GM, if shown. */
  first?: string;
  now: number;
  hold?: number;
}

export function nextSpeaker(s: SpeakerState, { others, speaking, first, now, hold = SWITCH_MS }: SpeakerInput): SpeakerState {
  if (others.length === 0) return NO_SPEAKER;
  // Keep the last person who spoke, also while only this page's own person talks.
  const big = s.big && others.includes(s.big) ? s.big : first && others.includes(first) ? first : others[0];
  const talking = others.filter((id) => speaking.has(id));
  // Nobody else talks, or the big person still does: no change.
  if (talking.length === 0 || talking.includes(big)) return { big, candidate: null, since: 0 };
  // The one already waiting keeps their place as long as they keep talking.
  const keep = s.candidate !== null && s.candidate !== big && talking.includes(s.candidate);
  const candidate = keep ? s.candidate! : talking[0];
  const since = keep ? s.since : now;
  if (now - since >= hold) return { big: candidate, candidate: null, since: 0 };
  return { big, candidate, since };
}

/** The ID to show big, or undefined while "Speaker big" is not in use. */
export function useSpeaker(on: boolean, others: string[], speaking: ReadonlySet<string>, first?: string): string | undefined {
  const state = useRef<SpeakerState>(NO_SPEAKER);
  const [, wake] = useState(0);
  const next = on ? nextSpeaker(state.current, { others, speaking, first, now: Date.now() }) : NO_SPEAKER;
  // Same input, same answer: safe to keep during render, also when React renders twice.
  state.current = next;
  // Voices tells the page only when someone starts or stops: a person who keeps talking
  // changes nothing, so the page is woken when their SWITCH_MS are up.
  const due = next.candidate ? next.since + SWITCH_MS : 0;
  useEffect(() => {
    if (!due) return;
    const t = setTimeout(() => wake((n) => n + 1), Math.max(0, due - Date.now()) + 20);
    return () => clearTimeout(t);
  }, [due]);
  return next.big ?? undefined;
}
