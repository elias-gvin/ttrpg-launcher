// The themes' colour sums (N7): custom colours never make text hard to read.

import { describe, expect, it } from 'vitest';
import { accentVars, BASES, contrast, customVars, isHex, MIN_FAINT_CONTRAST, MIN_TEXT_CONTRAST, mix, onAccent, READY_TINTS, tintOf, tintPreview, tintStrength } from './colors';
import { DEFAULT_FONT, FONTS, fontOf, ownBackground, themeVars } from './theme';

// The stylesheet as text, read from disk: vitest hands a CSS import over empty. Through a
// name in a variable, because this project has no Node types for the type checker.
const fsName = 'node:fs';
const { readFileSync } = (await import(/* @vite-ignore */ fsName)) as { readFileSync(path: URL, enc: string): string };
const styles = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');

/** The values of one theme block in styles.css. */
function cssBlock(selector: string): Record<string, string> {
  const css = styles;
  const at = css.indexOf(selector + ' {');
  const body = css.slice(at, css.indexOf('}', at));
  const out: Record<string, string> = {};
  for (const m of body.matchAll(/(--[\w-]+):\s*(#[0-9a-f]{6})/gi)) out[m[1]] = m[2].toLowerCase();
  return out;
}
const CSS_OF = { bg: '--bg', panel: '--panel', raised: '--raised', tile: '--tile', hover: '--hover', line: '--line', lineStrong: '--line-strong', text: '--text', dim: '--dim', faint: '--faint', accent: '--accent', onAccent: '--on-accent', warnBg: '--warn-bg', badBg: '--bad-bg' } as const;

// A spread of picks, the nasty ones included: white, black, pure primaries, mid greys.
const PICKS: string[] = ['#ffffff', '#000000', '#ff0000', '#00ff00', '#0000ff', '#ffff00', '#00ffff', '#ff00ff', '#808080', '#777777', '#3d5a80', '#e0a64a', '#123456', '#fedcba'];
for (let r = 0; r < 256; r += 51) for (let g = 0; g < 256; g += 85) for (let b = 0; b < 256; b += 85) PICKS.push('#' + [r, g, b].map((x) => x.toString(16).padStart(2, '0')).join(''));

describe('colours', () => {
  it('accepts only "#" and six hex digits', () => {
    expect(isHex('#a1B2c3')).toBe(true);
    for (const bad of ['#abc', 'red', '#12345g', ' #123456', '#1234567', 'url(x)', '#12345', 123456, null, undefined]) expect(isHex(bad)).toBe(false);
  });

  it('contrast follows WCAG: black on white is 21, a colour on itself 1', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrast('#777777', '#777777')).toBeCloseTo(1, 5);
    expect(contrast('#767676', '#ffffff')).toBeCloseTo(4.54, 1);
    expect(mix('#000000', '#ffffff', 0.5)).toBe('#808080');
  });

  it('the themes in styles.css and in colors.ts are the same', () => {
    for (const [base, sel] of [['dark', ':root'], ['light', ':root[data-theme=light]']] as const) {
      const css = cssBlock(sel);
      for (const [k, v] of Object.entries(CSS_OF)) expect(`${k}=${css[v]}`).toBe(`${k}=${BASES[base][k as keyof typeof CSS_OF]}`);
    }
  });

  it('the redone light theme: all text and the accent at least 4.5:1 on every surface words are on', () => {
    const l = BASES.light;
    for (const s of [l.bg, l.panel, l.raised]) {
      for (const t of [l.text, l.dim, l.faint, l.accent]) expect(contrast(t, s)).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
    }
    for (const s of [l.tile, l.hover]) for (const t of [l.text, l.dim]) expect(contrast(t, s)).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
    expect(contrast(l.onAccent, l.accent)).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
  });

  it('both plain themes: the accent reads on every surface it is written on, faint text at 3:1 on every surface with words', () => {
    for (const base of ['dark', 'light'] as const) {
      const b = BASES[base];
      for (const s of [b.bg, b.panel, b.raised, b.tile, b.hover, b.warnBg, b.badBg]) {
        expect(`${base} accent on ${s}: ${contrast(b.accent, s) >= MIN_TEXT_CONTRAST}`).toBe(`${base} accent on ${s}: true`);
      }
      for (const s of [b.bg, b.panel, b.raised, b.tile, b.hover]) {
        expect(`${base} faint on ${s}: ${contrast(b.faint, s) >= MIN_FAINT_CONTRAST}`).toBe(`${base} faint on ${s}: true`);
      }
    }
  });

  it('a custom theme keeps text, dim text and the accent at 4.5:1 or more, whatever is picked', () => {
    for (const base of ['dark', 'light'] as const) {
      const b = BASES[base];
      for (const tint of PICKS) {
        for (const accent of PICKS.slice(0, 14)) {
          const v = customVars(b, accent, tint);
          for (const s of [v['--bg'], v['--panel'], v['--raised'], v['--tile'], v['--hover']]) {
            expect(isHex(s)).toBe(true);
            expect(contrast(b.text, s)).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
            expect(contrast(b.dim, s)).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
            expect(contrast(b.faint, s)).toBeGreaterThanOrEqual(MIN_FAINT_CONTRAST);
          }
          // Accent words: links and quiet buttons on every surface, also in the (untinted) banners.
          for (const s of [v['--bg'], v['--panel'], v['--raised'], v['--tile'], v['--hover'], b.warnBg, b.badBg]) {
            expect(contrast(v['--accent'], s)).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
          }
          expect(contrast(v['--on-accent'], v['--accent'])).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
        }
      }
    }
  });

  it('a gentle tint goes in fully; one that would wash the text out is held back', () => {
    expect(tintStrength(BASES.dark, '#2d4a70')).toBe(1);
    expect(tintStrength(BASES.dark, '#ffffff')).toBeLessThan(1);
    expect(tintStrength(BASES.light, '#000000')).toBeLessThan(1);
    // The defaults "Custom" starts from go in fully (GameSettings, DEFAULT_CUSTOM).
    expect(tintStrength(BASES.light, '#b4c6e0')).toBe(1);
    // The picked colour shows: a blue tint makes the dark background bluer.
    const v = customVars(BASES.dark, '#6aa3ff', '#2d4a70');
    expect(v['--bg']).not.toBe(BASES.dark.bg);
    expect(v['--accent']).toBe('#6aa3ff');
    expect(customVars(BASES.light, '#1955bb', '#b4c6e0')['--accent']).toBe('#1955bb');
  });

  it('a readable accent is kept as picked; an unreadable one is moved towards the text colour', () => {
    expect(accentVars(BASES.dark, '#6aa3ff')['--accent']).toBe('#6aa3ff');
    const yellowOnLight = accentVars(BASES.light, '#ffff00')['--accent'];
    expect(yellowOnLight).not.toBe('#ffff00');
    for (const s of [BASES.light.raised, BASES.light.tile, BASES.light.hover, BASES.light.warnBg, BASES.light.badBg]) {
      expect(contrast(yellowOnLight, s)).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
    }
    // An accent that read on the page but not on tiles (the old light accent: 4.1:1 there) is moved too.
    const nearly = accentVars(BASES.light, '#1d5fcc')['--accent'];
    expect(nearly).not.toBe('#1d5fcc');
    expect(contrast(nearly, BASES.light.tile)).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
    for (const c of PICKS) expect(contrast(onAccent(c), c)).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
  });

  it('the GM\'s theme wins over the person\'s own accent; a plain one sets no colours', () => {
    expect(themeVars('dark', undefined, '#6aa3ff')['--accent']).toBe('#6aa3ff');
    expect(themeVars('dark', { base: 'dark' }, '#4c8dff')).toEqual({});
    expect(themeVars('light', { base: 'light', custom: { accent: '#ff0000', tint: '#00ff00' } }, '#4c8dff')['--accent']).not.toBe('#4c8dff');
    expect(themeVars('dark', undefined, 'red')).toEqual({});
  });

  it('ready background tints: made per base, each goes in fully, keeps text readable and is tellable from the others', () => {
    for (const base of ['dark', 'light'] as const) {
      const b = BASES[base];
      const seen: string[] = [b.bg];
      for (const t of READY_TINTS[base]) {
        expect(`${base} ${t.id} ${tintStrength(b, t.hex)}`).toBe(`${base} ${t.id} 1`);
        const v = customVars(b, b.accent, t.hex);
        for (const s of [v['--bg'], v['--panel'], v['--raised'], v['--tile'], v['--hover']]) {
          expect(contrast(b.text, s)).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
          expect(contrast(b.dim, s)).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
        }
        // The page colour differs from the theme's own and from every other ready tint by
        // at least 12 steps in some channel, so the swatches can be told apart.
        const bg = tintPreview(base, t.hex).bg;
        for (const o of seen) {
          const d = Math.max(...[1, 3, 5].map((i) => Math.abs(parseInt(bg.slice(i, i + 2), 16) - parseInt(o.slice(i, i + 2), 16))));
          expect(`${base} ${t.id} vs ${o}: ${d >= 12}`).toBe(`${base} ${t.id} vs ${o}: true`);
        }
        seen.push(bg);
      }
      expect(READY_TINTS[base].map((t) => t.id)).toEqual(READY_TINTS.dark.map((t) => t.id));
    }
  });

  it('a stored background: a ready id gives that base\'s colour, "#rrggbb" itself, anything else nothing', () => {
    expect(tintOf('dark', 'blue')).toBe(READY_TINTS.dark[0].hex);
    expect(tintOf('light', 'blue')).toBe(READY_TINTS.light[0].hex);
    expect(tintOf('dark', '#AABBCC')).toBe('#aabbcc');
    for (const bad of [undefined, '', 'red', 'url(x)', '#abc', 'constructor', '__proto__']) expect(tintOf('dark', bad)).toBeUndefined();
    expect(tintPreview('dark', undefined)).toEqual({ bg: BASES.dark.bg, tile: BASES.dark.tile, line: BASES.dark.lineStrong });
    // Kept per base: the dark one does not leak into light.
    expect(ownBackground({ dark: 'teal' }, 'dark')).toBe('teal');
    expect(ownBackground({ dark: 'teal' }, 'light')).toBeUndefined();
    expect(ownBackground({ light: 'nonsense' }, 'light')).toBeUndefined();
    expect(ownBackground(undefined, 'dark')).toBeUndefined();
  });

  it('own background and accent together; any theme of the GM puts both aside', () => {
    const tint = READY_TINTS.dark[0].hex;
    const own = themeVars('dark', undefined, undefined, tint);
    expect(own['--bg']).toBe(customVars(BASES.dark, BASES.dark.accent, tint)['--bg']);
    expect(own['--accent']).toBe(BASES.dark.accent);
    expect(themeVars('dark', undefined, '#4faa5d', tint)['--accent']).toBe(customVars(BASES.dark, '#4faa5d', tint)['--accent']);
    expect(themeVars('dark', { base: 'dark' }, '#4faa5d', tint)).toEqual({});
    const gm = themeVars('light', { base: 'light', custom: { accent: '#9b6fe0', tint: '#b4c6e0' } }, '#4faa5d', tint);
    expect(gm).toEqual(customVars(BASES.light, '#9b6fe0', '#b4c6e0'));
    // Whatever own colour is picked, words on accent buttons read.
    for (const c of PICKS) {
      const v = themeVars('dark', undefined, c, c);
      expect(contrast(v['--on-accent'], v['--accent'])).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
    }
  });

  it('fonts: five choices from faces already on computers, each ending in a generic family; anything else is the default', () => {
    expect(FONTS.map((f) => f.id)).toEqual(['default', 'sans', 'serif', 'rounded', 'mono']);
    for (const f of FONTS) {
      expect(f.stack).toMatch(/(sans-serif|serif|monospace)$/);
      expect(f.stack).not.toMatch(/url\(|@import|https?:/);
    }
    expect(FONTS[0].stack).toBe(DEFAULT_FONT);
    // The default is the body's own stack in styles.css.
    expect(styles).toContain(`var(--font, ${DEFAULT_FONT})`);
    expect(fontOf('serif')).toBe('serif');
    for (const bad of [undefined, '', 'Comic Sans', 'constructor', 3]) expect(fontOf(bad)).toBe('default');
  });
});
