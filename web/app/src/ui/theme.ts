// Dark or light, and the size of the interface. The choice belongs to the device (GM, 2026-12-17, OPEN-QUESTIONS 60);
// a GM can set one theme for everyone at a table, which then wins while the person is
// at that table (item 64). N7: the GM's theme can be custom (a base, an accent colour and
// a background tint), and each person can pick their own accent colour, which the GM's
// theme overrides while it is set. 2026-12-19: each person can also pick a font and a
// background of their own. The GM's theme for everyone fixes theme, accent and background;
// font and size stay the person's, because they are about reading comfort.

import { loadPrefs } from '../state/prefs';
import { accentVars, BASES, customVars, isHex, tintOf, VAR_NAMES, type ThemeVars } from './colors';

export type ThemePref = 'system' | 'dark' | 'light';
export type ThemeBase = 'dark' | 'light';
/** The custom part of the GM's theme (N7); the base travels as the plain theme. */
export interface CustomTheme { accent: string; tint: string }
/** The theme the GM set for everyone: a base, and for a custom theme its two colours. */
export interface Enforced { base: ThemeBase; custom?: CustomTheme; /** The recording page: the plain look, without this browser's own font either. */ plain?: boolean }

let enforced: Enforced | undefined;
const system = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: light)') : null;

/**
 * The variables to set over the base: the GM's custom colours, else the person's own
 * accent and background, else none. Any theme the GM sets for everyone, plain or custom,
 * puts the person's own colours aside while it is on.
 */
export function themeVars(base: ThemeBase, gm: Enforced | undefined, ownAccent: string | undefined, ownTint?: string): ThemeVars {
  if (gm?.custom && isHex(gm.custom.accent) && isHex(gm.custom.tint)) return customVars(BASES[base], gm.custom.accent, gm.custom.tint);
  if (gm) return {};
  if (isHex(ownTint)) return customVars(BASES[base], isHex(ownAccent) ? ownAccent : BASES[base].accent, ownTint);
  if (isHex(ownAccent)) return accentVars(BASES[base], ownAccent);
  return {};
}

/** The theme's own face: the same stack as body in styles.css. */
export const DEFAULT_FONT = 'Inter, system-ui, -apple-system, "Segoe UI", sans-serif';

/**
 * Interface fonts (2026-12-19): only faces already on people's computers, nothing is
 * downloaded. Each stack ends in a generic family, so a computer with none of the named
 * faces still gets a face of that kind.
 */
export const FONTS = [
  { id: 'default', label: 'Default', what: "The theme's own", stack: DEFAULT_FONT },
  { id: 'sans', label: 'Sans', what: "Your system's own face", stack: 'system-ui, -apple-system, "Segoe UI", Roboto, Ubuntu, Cantarell, "Noto Sans", "Helvetica Neue", Arial, sans-serif' },
  { id: 'serif', label: 'Serif', what: 'A book face', stack: 'Charter, "Bitstream Charter", "Sitka Text", Cambria, Georgia, "Noto Serif", "DejaVu Serif", serif' },
  { id: 'rounded', label: 'Rounded', what: 'Soft round letters, where the computer has such a face', stack: 'ui-rounded, "SF Pro Rounded", "Hiragino Maru Gothic ProN", Quicksand, Comfortaa, Manjari, "Arial Rounded MT", "Arial Rounded MT Bold", Calibri, sans-serif' },
  { id: 'mono', label: 'Mono', what: 'Every letter the same width', stack: 'ui-monospace, "Cascadia Code", "Source Code Pro", Menlo, Consolas, "DejaVu Sans Mono", monospace' },
] as const;
export type FontId = (typeof FONTS)[number]['id'];
/** A stored font as one of FONTS; anything else is the default. */
export const fontOf = (v: unknown): FontId => (FONTS.find((f) => f.id === v)?.id ?? 'default');

/** A person's own background for one base, kept per base (prefs.background), as a stored value. */
export const ownBackground = (bg: { dark?: string; light?: string } | undefined, base: ThemeBase): string | undefined => {
  const v = bg?.[base];
  return isHex(v) || tintOf(base, v) ? v : undefined;
};

/** The base shown when the person's own choice is in force. */
export const baseFor = (t: ThemePref): ThemeBase => (t === 'system' ? (system?.matches ? 'light' : 'dark') : t);

/** The effective base, including a table or recording page override. */
export const appliedTheme = (): ThemeBase => document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';

export function subscribeAppliedTheme(listener: () => void): () => void {
  const observer = new MutationObserver(listener);
  observer.observe(document.documentElement, { attributeFilter: ['data-theme'] });
  return () => observer.disconnect();
}

function apply(): void {
  const prefs = loadPrefs();
  const own = prefs.theme ?? 'system';
  const theme = enforced?.base ?? baseFor(own);
  const root = document.documentElement;
  root.dataset.theme = theme;
  const tint = tintOf(theme, ownBackground(prefs.background, theme));
  // For tests and for CSS: "custom" while the GM's custom theme is on, "background" for the
  // person's own background (with or without an own accent), "accent" for an own accent alone.
  const mark = enforced?.custom ? 'custom' : enforced ? '' : tint ? 'background' : isHex(prefs.accent) ? 'accent' : '';
  if (mark) root.dataset.themeCustom = mark;
  else delete root.dataset.themeCustom;
  const vars = themeVars(theme, enforced, prefs.accent, tint);
  for (const name of VAR_NAMES) {
    if (vars[name]) root.style.setProperty(name, vars[name]);
    else root.style.removeProperty(name);
  }
  // The size of the whole interface (GM, 2026-12-17), also a choice of this device.
  const scale = clampScale(prefs.scale ?? 1);
  root.style.setProperty('zoom', scale === 1 ? '' : String(scale));
  // The font stays the person's, also under the GM's theme (reading comfort).
  const font = enforced?.plain ? 'default' : fontOf(prefs.font);
  root.dataset.font = font;
  if (font === 'default') root.style.removeProperty('--font');
  else root.style.setProperty('--font', FONTS.find((f) => f.id === font)!.stack);
}

export const SCALE_MIN = 0.8;
export const SCALE_MAX = 1.5;
export const clampScale = (v: number) => Math.round(Math.max(SCALE_MIN, Math.min(SCALE_MAX, Number.isFinite(v) ? v : 1)) * 10) / 10;

/** Call once when the page starts, and again after the person changes their choice. */
export function applyTheme(): void {
  apply();
}

/** The theme the GM set for the table this page is at; undefined when leaving or when there is none. */
export function enforceTheme(theme: ThemeBase | undefined, custom?: CustomTheme, plain?: boolean): void {
  const next = theme ? { base: theme, ...(custom ? { custom } : {}), ...(plain ? { plain } : {}) } : undefined;
  if (JSON.stringify(next) === JSON.stringify(enforced)) return;
  enforced = next;
  apply();
}

system?.addEventListener('change', apply);
