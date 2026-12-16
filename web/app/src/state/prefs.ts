// What stays in this browser only: device choices and the listener's own volume levels
// (PRD §5.10: device IDs mean something on this machine only, and volumes depend on
// this person's speakers). Everything else about a player will live with the game on
// the GM's side (M2).

export interface Prefs {
  /** The name last used in a room without personal links. */
  name: string;
  /** The name used with each personal or guest link, keyed by room and link ID. */
  names: Record<string, string>;
  /** This person's picture for when the camera is off (a small data URL). */
  avatar?: string;
  micId?: string;
  camId?: string;
  speakerId?: string;
  micOn: boolean;
  camOn: boolean;
  /** Volume per person, 0 to 1, keyed by their stream ID. */
  volumes: Record<string, number>;
}

const KEY = 'table.prefs.v1';
const defaults: Prefs = { name: '', names: {}, micOn: true, camOn: true, volumes: {} };

export function loadPrefs(): Prefs {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...defaults };
    return { ...defaults, ...(JSON.parse(raw) as Partial<Prefs>) };
  } catch {
    return { ...defaults };
  }
}

export function savePrefs(change: Partial<Prefs>): Prefs {
  const next = { ...loadPrefs(), ...change };
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* private browsing or full storage: the settings just do not persist */
  }
  return next;
}
