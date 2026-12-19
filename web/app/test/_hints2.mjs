// Throwaway: the other empty and hint lines (files, Game settings, recorder). OUT=dir BASE=url
import puppeteer from 'puppeteer-core';
import { execSync } from 'node:child_process';
const BASE = process.env.BASE ?? 'http://127.0.0.1:5198/';
const OUT = process.env.OUT ?? '/tmp/claude-1000/s/351439616766/scratchpad/shots';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(what, fn, t = 45000) { const t0 = Date.now(); while (Date.now() - t0 < t) { try { if (await fn()) return; } catch {} await sleep(200); } throw new Error('timed out: ' + what); }
const browser = await puppeteer.launch({ executablePath: execSync('command -v chromium', { encoding: 'utf8' }).trim(), headless: true, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
const ctx = await browser.createBrowserContext();
const p = await ctx.newPage();
await p.setViewport({ width: 1440, height: 900 });
p.on('pageerror', (e) => console.log('pageerror', e.message));
const click = (s) => p.evaluate((s) => { const e = document.querySelector(s); if (!e) throw new Error('no ' + s); e.click(); }, s);
const has = (s) => p.evaluate((s) => !!document.querySelector(s), s);
const fill = (s, v) => p.evaluate((s, v) => { const el = document.querySelector(s); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); }, s, v);
const submit = (s) => p.evaluate((s) => document.querySelector(s).closest('form').requestSubmit(), s);
// Every muted line: is it inside its parent box, and how far off its parent's centre?
const lines = (pg) => pg.evaluate(() => [...document.querySelectorAll('.empty-line')].filter((e) => e.offsetParent).map((e) => {
  const b = e.getBoundingClientRect(); const box = e.parentElement.getBoundingClientRect();
  return { t: e.textContent.slice(0, 40), inside: b.left >= box.left - 1 && b.right <= box.right + 1 && b.top >= box.top - 1 && b.bottom <= box.bottom + 1, offX: Math.round((b.left + b.right) / 2 - (box.left + box.right) / 2) };
}));
const SIZES = [[1440, 900], [1920, 1080], [390, 800]];
async function sizes(pg, n, list = SIZES) { for (const [w, h] of list) { await pg.setViewport({ width: w, height: h }); await sleep(700); await pg.screenshot({ path: `${OUT}/o-${n}-${w}.png` }); console.log(n, w, JSON.stringify(await lines(pg))); } await pg.setViewport({ width: 1440, height: 900 }); }
await p.goto(`${BASE}#store=test&fake=1`);
await until('form', () => has('[data-section=new-game] input'));
await sizes(p, 'gs-empty');
await fill('[data-section=new-game] input', 'Hints2');
await submit('[data-section=new-game] input');
await until('game', () => has('[data-section=players] form input'));
await sizes(p, 'gs-game');
const rec = await p.evaluate(() => document.querySelector('[data-section=record-all] [data-link]')?.getAttribute('data-link'));
const r = await ctx.browser().createBrowserContext().then((c) => c.newPage());
await r.goto(rec); await sleep(3000);
await sizes(r, 'rec-waiting');
await click('[data-act=start-session]');
await until('table', () => has('.table[data-status=connected]'), 60000);
await click('[data-act=files-toggle]'); await sleep(1500);
if (await has('[data-act=files-size][data-size=side]')) { await click('[data-act=files-size][data-size=side]'); await sleep(800); }
await sizes(p, 'files-side', SIZES.slice(0, 2));
await click('[data-act=files-size][data-size=wide]'); await sleep(800);
await sizes(p, 'files-wide', SIZES.slice(0, 2));
await browser.close();
