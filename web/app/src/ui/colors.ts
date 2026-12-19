// Colour sums for the themes (N7): the custom theme the GM sets for everyone, and each
// person's own accent colour.
//
// The rule that keeps text readable whatever colours are picked: text colours always come
// from the base theme (dark or light), never from a picked colour. The picked background
// tint is mixed into the base's surfaces only as far as the base's text keeps a contrast
// of at least 4.5:1 (WCAG AA) on them, and an accent that is also used for words (links,
// quiet buttons) is moved towards the base's text colour until it reaches 4.5:1 as well.

/** Exactly "#" and six hex digits: the only colour form a page accepts from another page or a file. */
export const isHex = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v);

type RGB = [number, number, number];

function rgb(hex: string): RGB {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function hex(c: RGB): string {
  return '#' + c.map((x) => Math.round(Math.max(0, Math.min(255, x))).toString(16).padStart(2, '0')).join('');
}

/** `a` with `t` (0..1) of `b` mixed in. */
export function mix(a: string, b: string, t: number): string {
  const x = rgb(a);
  const y = rgb(b);
  return hex([0, 1, 2].map((i) => x[i] + (y[i] - x[i]) * t) as RGB);
}

/** Relative luminance (WCAG 2). */
export function luminance(c: string): number {
  const [r, g, b] = rgb(c).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Contrast ratio (WCAG 2), 1 to 21. */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** The least contrast text needs on a surface (WCAG AA for normal text). */
export const MIN_TEXT_CONTRAST = 4.5;

/** The colours of a base theme that the custom colours are worked against. Same values as styles.css. */
export interface Palette {
  bg: string; panel: string; raised: string; tile: string; hover: string; line: string; lineStrong: string;
  text: string; dim: string; faint: string; accent: string; onAccent: string;
  /** Banner backgrounds (warning, error): not tinted, but accent words (quiet buttons) sit on them. */
  warnBg: string; badBg: string;
}

export const BASES: Record<'dark' | 'light', Palette> = {
  dark: {
    bg: '#15161a', panel: '#1b1c21', raised: '#24262d', tile: '#2b2e36', hover: '#2f323b', line: '#2e313a', lineStrong: '#3a3d46',
    // faint was #6f737c until the review of N7: under 3:1 on tiles and hover.
    text: '#e8e6e3', dim: '#a3a7b0', faint: '#80848d', accent: '#e0a64a', onAccent: '#15161a',
    warnBg: '#3a2f1c', badBg: '#3a1f21',
  },
  // Redone in N7: neutral greys instead of warm paper, darker text, a blue accent.
  light: {
    bg: '#eceef2', panel: '#f7f8fa', raised: '#ffffff', tile: '#d4d8df', hover: '#e3e6eb', line: '#d2d6de', lineStrong: '#a9b0bc',
    // accent was #1d5fcc until the review of N7: 4.1:1 on tiles.
    text: '#14161b', dim: '#454a54', faint: '#5f6570', accent: '#1955bb', onAccent: '#ffffff',
    warnBg: '#fdf0d2', badBg: '#fce3e4',
  },
};

/** The surfaces a tint goes into, and how much of it each takes at full strength. */
const SURFACES = { bg: 0.3, panel: 0.24, raised: 0.16, tile: 0.3, hover: 0.26, line: 0.34, lineStrong: 0.34 } as const;
type Surface = keyof typeof SURFACES;
/** Surfaces that words are written on. */
const READ_ON: Surface[] = ['bg', 'panel', 'raised', 'tile', 'hover'];
/** Surfaces that faint words (hints, times, group titles) are written on: all of them (review of N7). */
const FAINT_ON: Surface[] = READ_ON;

function surfaces(base: Palette, tint: string, strength: number): Record<Surface, string> {
  const out = {} as Record<Surface, string>;
  for (const k of Object.keys(SURFACES) as Surface[]) out[k] = mix(base[k], tint, SURFACES[k] * strength);
  return out;
}

/** The least contrast for faint text (hints, times): it is meant to be quieter, but never lost. */
export const MIN_FAINT_CONTRAST = 3;

/**
 * Whether the base's text colours stay readable on these surfaces: text and dim text at
 * least 4.5:1, faint text at least 3:1, on every surface with words.
 */
function readable(base: Palette, s: Record<Surface, string>): boolean {
  for (const k of READ_ON) {
    for (const t of [base.text, base.dim]) if (contrast(t, s[k]) < MIN_TEXT_CONTRAST) return false;
    if (FAINT_ON.includes(k) && contrast(base.faint, s[k]) < Math.min(MIN_FAINT_CONTRAST, contrast(base.faint, base[k]) - 0.01)) return false;
  }
  return true;
}

/**
 * How strongly a tint can go into the base's surfaces (0..1) with the text staying
 * readable: 1 when nothing stands in the way, less for a tint that would wash the text out.
 */
export function tintStrength(base: Palette, tint: string): number {
  if (readable(base, surfaces(base, tint, 1))) return 1;
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 14; i++) {
    const m = (lo + hi) / 2;
    if (readable(base, surfaces(base, tint, m))) lo = m;
    else hi = m;
  }
  return lo;
}

/**
 * Every surface the accent is written on as words: links and quiet buttons on the page,
 * panels, raised parts, tiles and hover, and quiet buttons in warning and error banners
 * (and the spectator note) (review of N7).
 */
function accentOn(base: Palette, s: Record<Surface, string>): string[] {
  return [s.bg, s.panel, s.raised, s.tile, s.hover, base.warnBg, base.badBg];
}

/**
 * An accent colour that reads as words on all these surfaces: the picked colour itself
 * when it does, else moved towards the base's text colour just far enough.
 */
export function readableAccent(accent: string, on: string[], text: string): string {
  const ok = (c: string) => on.every((s) => contrast(c, s) >= MIN_TEXT_CONTRAST);
  if (ok(accent)) return accent;
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 14; i++) {
    const m = (lo + hi) / 2;
    if (ok(mix(accent, text, m))) hi = m;
    else lo = m;
  }
  return mix(accent, text, hi);
}

/**
 * Words on an accent-coloured button: black or white, whichever reads better. Pure black,
 * because only black and white together promise 4.5:1 on any colour.
 */
export function onAccent(accent: string): string {
  return contrast(accent, '#ffffff') >= contrast(accent, '#000000') ? '#ffffff' : '#000000';
}

/** CSS variables to set over a base theme. */
export type ThemeVars = Record<string, string>;

const CSS_NAME: Record<Surface, string> = {
  bg: '--bg', panel: '--panel', raised: '--raised', tile: '--tile', hover: '--hover', line: '--line', lineStrong: '--line-strong',
};
/** Every variable this file may set, so a page can take them all away again. */
export const VAR_NAMES = [...Object.values(CSS_NAME), '--accent', '--on-accent'];

/** Only an accent colour (a person's own, N7) over a base theme. */
export function accentVars(base: Palette, accent: string): ThemeVars {
  const a = readableAccent(accent, accentOn(base, base), base.text);
  return { '--accent': a, '--on-accent': onAccent(a) };
}

/** The GM's custom theme: a base, an accent and a background tint (N7). */
export function customVars(base: Palette, accent: string, tint: string): ThemeVars {
  const s = surfaces(base, tint, tintStrength(base, tint));
  const out: ThemeVars = {};
  for (const k of Object.keys(CSS_NAME) as Surface[]) out[CSS_NAME[k]] = s[k];
  const a = readableAccent(accent, accentOn(base, s), base.text);
  out['--accent'] = a;
  out['--on-accent'] = onAccent(a);
  return out;
}

/**
 * Ready background tints, made for each base theme (2026-12-19): six hues, each a little gentler
 * than the strongest that still goes in at full strength on that base, so each reads as itself and the swatch shows exactly what
 * the page gets (unit-tested).
 */
export const READY_TINTS: Record<'dark' | 'light', { id: string; name: string; hex: string }[]> = {
  dark: [
    { id: 'blue', name: 'Blue', hex: '#335299' },
    { id: 'teal', name: 'Teal', hex: '#1d5058' },
    { id: 'green', name: 'Green', hex: '#1c541c' },
    { id: 'sand', name: 'Sand', hex: '#604820' },
    { id: 'rose', name: 'Rose', hex: '#9d344e' },
    { id: 'plum', name: 'Plum', hex: '#70339c' },
  ],
  light: [
    { id: 'blue', name: 'Blue', hex: '#6e8bcf' },
    { id: 'teal', name: 'Teal', hex: '#3692a1' },
    { id: 'green', name: 'Green', hex: '#349d34' },
    { id: 'sand', name: 'Sand', hex: '#a87f38' },
    { id: 'rose', name: 'Rose', hex: '#d1758c' },
    { id: 'plum', name: 'Plum', hex: '#ad79d2' },
  ],
};

/** A stored background (a ready tint's id or "#rrggbb") as the colour to mix in on this base; undefined: the theme's own. */
export function tintOf(base: 'dark' | 'light', v: string | undefined): string | undefined {
  if (isHex(v)) return v.toLowerCase();
  return READY_TINTS[base].find((t) => t.id === v)?.hex;
}

/** The page and tile colours a tint gives on a base, for drawing its swatch. */
export function tintPreview(base: 'dark' | 'light', tint: string | undefined): { bg: string; tile: string; line: string } {
  const b = BASES[base];
  if (!isHex(tint)) return { bg: b.bg, tile: b.tile, line: b.lineStrong };
  const v = customVars(b, b.accent, tint);
  return { bg: v['--bg'], tile: v['--tile'], line: v['--line-strong'] };
}
