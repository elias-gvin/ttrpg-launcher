// Dark or light, and the size of the interface. The choice belongs to the device (GM, 2026-12-17, OPEN-QUESTIONS 60);
// a GM can set one theme for everyone at a table, which then wins while the person is
// at that table (item 64). N7: the GM's theme can be custom (a base, an accent colour and
// a background tint), and each person can pick their own accent colour, which the GM's
// theme overrides while it is set.

import { loadPrefs } from '../state/prefs';
import { accentVars, BASES, customVars, isHex, VAR_NAMES, type ThemeVars } from './colors';

export type ThemePref = 'system' | 'dark' | 'light';
export type ThemeBase = 'dark' | 'light';
/** The custom part of the GM's theme (N7); the base travels as the plain theme. */
export interface CustomTheme { accent: string; tint: string }
/** The theme the GM set for everyone: a base, and for a custom theme its two colours. */
export interface Enforced { base: ThemeBase; custom?: CustomTheme }

let enforced: Enforced | undefined;
const system = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: light)') : null;

/** The variables to set over the base: the GM's custom colours, else the person's own accent, else none. */
export function themeVars(base: ThemeBase, gm: Enforced | undefined, ownAccent: string | undefined): ThemeVars {
  if (gm?.custom && isHex(gm.custom.accent) && isHex(gm.custom.tint)) return customVars(BASES[base], gm.custom.accent, gm.custom.tint);
  if (!gm && isHex(ownAccent)) return accentVars(BASES[base], ownAccent);
  return {};
}

function apply(): void {
  const prefs = loadPrefs();
  const own = prefs.theme ?? 'system';
  const theme = enforced?.base ?? (own === 'system' ? (system?.matches ? 'light' : 'dark') : own);
  const root = document.documentElement;
  root.dataset.theme = theme;
  // For tests and for CSS: "custom" while the GM's custom theme is on, "accent" for the person's own accent.
  const mark = enforced?.custom ? 'custom' : isHex(prefs.accent) && !enforced ? 'accent' : '';
  if (mark) root.dataset.themeCustom = mark;
  else delete root.dataset.themeCustom;
  const vars = themeVars(theme, enforced, prefs.accent);
  for (const name of VAR_NAMES) {
    if (vars[name]) root.style.setProperty(name, vars[name]);
    else root.style.removeProperty(name);
  }
  // The size of the whole interface (GM, 2026-12-17), also a choice of this device.
  const scale = clampScale(prefs.scale ?? 1);
  root.style.setProperty('zoom', scale === 1 ? '' : String(scale));
}

export const SCALE_MIN = 0.8;
export const SCALE_MAX = 1.5;
export const clampScale = (v: number) => Math.round(Math.max(SCALE_MIN, Math.min(SCALE_MAX, Number.isFinite(v) ? v : 1)) * 10) / 10;

/** Call once when the page starts, and again after the person changes their choice. */
export function applyTheme(): void {
  apply();
}

/** The theme the GM set for the table this page is at; undefined when leaving or when there is none. */
export function enforceTheme(theme: ThemeBase | undefined, custom?: CustomTheme): void {
  const next = theme ? { base: theme, ...(custom ? { custom } : {}) } : undefined;
  if (JSON.stringify(next) === JSON.stringify(enforced)) return;
  enforced = next;
  apply();
}

system?.addEventListener('change', apply);
