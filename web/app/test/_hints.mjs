// Throwaway: where hint lines sit. OUT=dir BASE=url TAG=name
import puppeteer from 'puppeteer-core';
import { execSync } from 'node:child_process';
const BASE = process.env.BASE ?? 'http://127.0.0.1:5198/';
const OUT = process.env.OUT ?? '/tmp/claude-1000/s/351439616766/scratchpad/shots';
const TAG = process.env.TAG ?? 'x';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(what, fn, t = 45000) { const t0 = Date.now(); while (Date.now() - t0 < t) { try { if (await fn()) return; } catch {} await sleep(200); } throw new Error('timed out: ' + what); }
const browser = await puppeteer.launch({ executablePath: execSync('command -v chromium', { encoding: 'utf8' }).trim(), headless: true, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
const bad = [];
async function page(url, w, h) {
  const ctx = await browser.createBrowserContext();
  const p = await ctx.newPage();
  await p.setViewport({ width: w, height: h });
  p.on('pageerror', (e) => console.log('pageerror', e.message));
  await p.goto(url);
  return p;
}
const click = (p, s) => p.evaluate((s) => { const e = document.querySelector(s); if (!e) throw new Error('no ' + s); e.click(); }, s);
const has = (p, s) => p.evaluate((s) => !!document.querySelector(s), s);
const fill = (p, s, v) => p.evaluate((s, v) => { const el = document.querySelector(s); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); }, s, v);
const submit = (p, s) => p.evaluate((s) => document.querySelector(s).closest('form').requestSubmit(), s);
const measure = (p) => p.evaluate(() => {
  const r = (e) => { if (!e) return null; const b = e.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), r: Math.round(b.right), b: Math.round(b.bottom) }; };
  const h = document.querySelector('[data-stage-hint] > span, .hint');
  let hb = null;
  if (h) hb = r(h);
  const stage = r(document.querySelector('.stage-area'));
  const tiles = [...document.querySelectorAll('.stage-area .tile, .stage-area .share, .stage-area .board, .stage-area .files-slot')].map(r).filter((t) => t.r > t.x);
  const bar = r(document.querySelector('.bottombar'));
  const hit = (a, c) => a && c && a.x < c.r && c.x < a.r && a.y < c.b && c.y < a.b;
  const mid = hb && stage ? Math.round((hb.x + hb.r) / 2 - (stage.x + stage.r) / 2) : null;
  return { text: h?.textContent ?? null, hint: hb, stage, inside: !!hb && hb.x >= stage.x && hb.r <= stage.r && hb.y >= stage.y && hb.b <= stage.b, overTile: tiles.some((t) => hit(hb, t)), overBar: hit(hb, bar), offCentre: mid, tiles };
});
async function shot(p, n) {
  await sleep(900);
  await p.screenshot({ path: `${OUT}/${TAG}-${n}.png` });
  const m = await measure(p);
  const ok = !m.text || (m.inside && !m.overTile && !m.overBar && Math.abs(m.offCentre) <= 14);
  if (!ok) bad.push(n);
  console.log(ok ? 'ok ' : 'BAD', n, JSON.stringify({ text: m.text, hint: m.hint, stage: m.stage, inside: m.inside, overTile: m.overTile, overBar: m.overBar, off: m.offCentre, tiles: m.tiles.length }));
}
const SIZES = [[1440, 900], [1920, 1080], [390, 800]];
async function sizes(p, n, list = SIZES) { for (const [w, h] of list) { await p.setViewport({ width: w, height: h }); await shot(p, `${n}-${w}`); } await p.setViewport({ width: 1440, height: 900 }); }

const gm = await page(`${BASE}#store=test&fake=1`, 1440, 900);
await until('form', () => has(gm, '[data-section=new-game] input'));
await fill(gm, '[data-section=new-game] input', 'Hints');
await submit(gm, '[data-section=new-game] input');
await until('game', () => has(gm, '[data-section=players] form input'));
await fill(gm, '[data-section=players] form input', 'Ann'); await submit(gm, '[data-section=players] form input'); await until('Ann', () => has(gm, '[data-player="Ann"]'));
const links = await gm.evaluate(() => ({ ann: document.querySelector('[data-player="Ann"] [data-link]')?.getAttribute('data-link'), guest: document.querySelector('[data-guest=guest] [data-link]')?.getAttribute('data-link'), watch: document.querySelector('[data-guest=watch] [data-link]')?.getAttribute('data-link') }));
await click(gm, '[data-act=start-session]');
await until('table', () => has(gm, '.table[data-status=connected]'), 60000);
await sizes(gm, 'gm-cam-chat');
await click(gm, '[data-act=chat-toggle]'); await sizes(gm, 'gm-cam-nochat');
await click(gm, '.split[data-kind=cam] .split-main'); await sizes(gm, 'gm-nocam-nochat');
await click(gm, '[data-act=chat-toggle]'); await sizes(gm, 'gm-nocam-chat');
await gm.evaluate(() => localStorage.setItem('table.chat.width', '860')); await click(gm, '[data-act=chat-toggle]'); await click(gm, '[data-act=chat-toggle]');
await shot(gm, 'gm-chatwide-1440');
await gm.evaluate(() => localStorage.setItem('table.chat.width', '330')); await click(gm, '[data-act=chat-toggle]');
await click(gm, '[data-act=files-toggle]'); await sleep(800);
if (await has(gm, '[data-act=files-size][data-size=wide]')) await click(gm, '[data-act=files-size][data-size=wide]');
await sizes(gm, 'gm-fileswide', SIZES.slice(0, 2));
await click(gm, '[data-act=files-toggle]');
await click(gm, '[data-act=show-menu]'); await sleep(300); await click(gm, '[data-act=board-open]'); await sleep(2500);
await sizes(gm, 'gm-board', SIZES.slice(0, 2));
await click(gm, '[data-act=show-menu]'); await sleep(300); await click(gm, '[data-act=show-nothing]').catch(() => {}); await sleep(500);
await click(gm, '[data-act=show-menu]'); await sleep(300); await click(gm, '[data-act=share]').catch((e) => console.log('share', e.message)); await sleep(2500);
await sizes(gm, 'gm-share', SIZES.slice(0, 2));
await click(gm, '[data-act=show-menu]').catch(() => {}); await sleep(300); await click(gm, '[data-act=show-nothing]').catch(() => {}); await sleep(500);

// A guest waiting to be let in, on a phone and wide.
for (const [w, h] of [[390, 800], [1440, 900]]) {
  const g = await page(links.guest + '&name=Gus&fake=1&auto=1', w, h);
  await until('guest waiting', () => g.evaluate(() => document.querySelector('.table')?.getAttribute('data-phase') === 'waiting'), 60000).catch((e) => console.log(e.message));
  await shot(g, `guest-waiting-${w}`);
  await g.close();
}
// A spectator and a player, then the GM leaves: alone on the stage.
const sp = await page(links.watch + '&name=Sam&fake=1&auto=1', 390, 800);
const pl = await page(links.ann + '&fake=1&auto=1', 390, 800);
await until('player in', () => pl.evaluate(() => document.querySelector('.table')?.getAttribute('data-phase') === 'in'), 60000).catch((e) => console.log(e.message));
await until('spectator in', () => sp.evaluate(() => document.querySelector('.table')?.getAttribute('data-phase') === 'in'), 60000).catch((e) => console.log(e.message));
await gm.close();
await sleep(6000);
await until('player alone', () => pl.evaluate(() => document.querySelector('.table')?.getAttribute('data-peers') === '0'), 60000).catch((e) => console.log(e.message));
await sizes(pl, 'player-alone');
await pl.close();
await sleep(6000);
await sizes(sp, 'spectator-alone');
console.log('BAD:', bad.length ? bad.join(', ') : 'none');
await browser.close();
