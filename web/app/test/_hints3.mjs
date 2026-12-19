// Throwaway: the not-started card, the away veil, the music menu note.
import puppeteer from 'puppeteer-core';
import { execSync } from 'node:child_process';
const BASE = 'http://127.0.0.1:5198/';
const OUT = '/tmp/claude-1000/s/351439616766/scratchpad/shots';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(what, fn, t = 60000) { const t0 = Date.now(); while (Date.now() - t0 < t) { try { if (await fn()) return; } catch {} await sleep(200); } throw new Error('timed out: ' + what); }
const browser = await puppeteer.launch({ executablePath: execSync('command -v chromium', { encoding: 'utf8' }).trim(), headless: true, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
const mk = async (url, w, h) => { const c = await browser.createBrowserContext(); const p = await c.newPage(); await p.setViewport({ width: w, height: h }); await p.goto(url); return p; };
const click = (p, s) => p.evaluate((s) => { const e = document.querySelector(s); if (!e) throw new Error('no ' + s); e.click(); }, s);
const has = (p, s) => p.evaluate((s) => !!document.querySelector(s), s);
const fill = (p, s, v) => p.evaluate((s, v) => { const el = document.querySelector(s); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); }, s, v);
const submit = (p, s) => p.evaluate((s) => document.querySelector(s).closest('form').requestSubmit(), s);
const box = (p, s) => p.evaluate((s) => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); const o = e.parentElement.getBoundingClientRect(); return { inside: b.left >= o.left - 1 && b.right <= o.right + 1 && b.top >= o.top - 1 && b.bottom <= o.bottom + 1, offX: Math.round((b.left + b.right - o.left - o.right) / 2), offY: Math.round((b.top + b.bottom - o.top - o.bottom) / 2) }; }, s);
const SIZES = [[1440, 900], [1920, 1080], [390, 800]];
async function sizes(p, n, sel) { for (const [w, h] of SIZES) { await p.setViewport({ width: w, height: h }); await sleep(700); await p.screenshot({ path: `${OUT}/z-${n}-${w}.png` }); console.log(n, w, JSON.stringify(await box(p, sel))); } }
const gm = await mk(`${BASE}#store=test&fake=1`, 1440, 900);
await until('form', () => has(gm, '[data-section=new-game] input'));
await fill(gm, '[data-section=new-game] input', 'Hints3'); await submit(gm, '[data-section=new-game] input');
await until('game', () => has(gm, '[data-section=players] form input'));
await fill(gm, '[data-section=players] form input', 'Ann'); await submit(gm, '[data-section=players] form input'); await until('Ann', () => has(gm, '[data-player="Ann"]'));
const ann = await gm.evaluate(() => document.querySelector('[data-player="Ann"] [data-link]')?.getAttribute('data-link'));
const pl = await mk(ann + '&fake=1&auto=1', 1440, 900);
await until('not started', () => has(pl, '[data-waiting]'));
await sizes(pl, 'not-started', '[data-waiting]');
await pl.close();
await click(gm, '[data-act=start-session]');
await until('table', () => has(gm, '.table[data-status=connected]'));
await click(gm, '[data-act=away]'); await sleep(800);
await sizes(gm, 'away', '.away-card');
await gm.setViewport({ width: 1440, height: 900 });
await click(gm, '[data-act=back]'); await sleep(500);
await gm.evaluate(() => document.querySelector('.bottombar [data-kind=music] button, .bottombar [data-act^=music]')?.click());
await sleep(800);
await sizes(gm, 'music', '[data-music-no-device]');
await browser.close();
