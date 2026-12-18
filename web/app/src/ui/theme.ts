// Dark or light, and the size of the interface. The choice belongs to the device (GM, 2026-12-17, OPEN-QUESTIONS 60);
// a GM can set one theme for everyone at a table, which then wins while the person is
// at that table (item 64).

import { loadPrefs } from '../state/prefs';

export type ThemePref = 'system' | 'dark' | 'light';

let enforced: 'dark' | 'light' | undefined;
const system = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: light)') : null;

function apply(): void {
  const own = loadPrefs().theme ?? 'system';
  const theme = enforced ?? (own === 'system' ? (system?.matches ? 'light' : 'dark') : own);
  document.documentElement.dataset.theme = theme;
  // The size of the whole interface (GM, 2026-12-17), also a choice of this device.
  const scale = clampScale(loadPrefs().scale ?? 1);
  document.documentElement.style.setProperty('zoom', scale === 1 ? '' : String(scale));
}

export const SCALE_MIN = 0.8;
export const SCALE_MAX = 1.5;
export const clampScale = (v: number) => Math.round(Math.max(SCALE_MIN, Math.min(SCALE_MAX, Number.isFinite(v) ? v : 1)) * 10) / 10;

/** Call once when the page starts, and again after the person changes their choice. */
export function applyTheme(): void {
  apply();
}

/** The theme the GM set for the table this page is at; undefined when leaving or when there is none. */
export function enforceTheme(theme: 'dark' | 'light' | undefined): void {
  if (theme === enforced) return;
  enforced = theme;
  apply();
}

system?.addEventListener('change', apply);
