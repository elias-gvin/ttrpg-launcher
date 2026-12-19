// A name or picture changed but not saved yet (GM, 2026-12-18 14:43: "you prob need some
// save/cancel button"). Kept here, outside any panel, for as long as the page is open: a
// panel closed with a draft shows it again, with its mark, when it is opened again. Never
// kept over a reload. One draft per person: the GM's panel at the table and the "You" card
// in Game settings show the same one.

export interface Profile {
  name: string;
  avatar?: string;
}

/** What was changed. `avatar: null` means the picture is to be removed. */
export interface Draft {
  name?: string;
  avatar?: string | null;
}

export const NAME_MAX = 40;

/** The name as it would be saved. */
export const cleanProfileName = (name: string) => name.trim().slice(0, NAME_MAX);

/** The draft without the parts that equal what is saved; undefined when nothing is left. */
export function tidy(saved: Profile, d: Draft | undefined): Draft | undefined {
  if (!d) return undefined;
  const out: Draft = {};
  // Compared as typed, so a space typed between two words is not taken away mid-word.
  if (d.name !== undefined && d.name !== saved.name) out.name = d.name;
  if (d.avatar !== undefined && (d.avatar ?? undefined) !== saved.avatar) out.avatar = d.avatar;
  return out.name === undefined && out.avatar === undefined ? undefined : out;
}

/** What the person sees in the block: the draft over what is saved. */
export function shown(saved: Profile, d: Draft | undefined): Profile {
  return {
    name: d?.name ?? saved.name,
    avatar: d?.avatar === undefined ? saved.avatar : d.avatar ?? undefined,
  };
}

/** What Save sends, or null when it cannot be saved (an empty name). */
export function toSave(saved: Profile, d: Draft | undefined): Profile | null {
  const s = shown(saved, d);
  const name = cleanProfileName(s.name);
  return name ? { name, avatar: s.avatar } : null;
}

const drafts = new Map<string, Draft>();
const listeners = new Set<() => void>();

export function getDraft(key: string): Draft | undefined {
  return drafts.get(key);
}

export function setDraft(key: string, d: Draft | undefined): void {
  if (d) drafts.set(key, d);
  else drafts.delete(key);
  for (const l of listeners) l();
}

export function subscribeDrafts(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}
