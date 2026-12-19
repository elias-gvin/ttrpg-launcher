// Throwaway: the GM's page opened again starts the music from an input by itself; it is
// silent until a click, and the GM is told. Headless Chromium lets sound run without a click
// whatever the autoplay flag says, so the browser's rule is imitated here: a sound engine made
// before any click on the page is held (suspended) and may run only after a real click.
// BASE=... node test/_music_held.mjs
import puppeteer from 'puppeteer-core';
import { sleep, until, has, phase, setupGame, BASE } from './_lib.mjs';
const browser = await puppeteer.launch({ executablePath: '/usr/bin/chromium', headless: true, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--no-first-run'] });
const ctx = browser.defaultBrowserContext();
const page = async (url) => { const p = await ctx.newPage();
  await p.evaluateOnNewDocument(() => {
    const AC = window.AudioContext;
    window.__held = 0;
    // CDP navigation already counts as activation in headless, so a real click is tracked here instead.
    window.__clicked = false;
    window.addEventListener('pointerdown', (e) => { if (e.isTrusted) window.__clicked = true; }, true);
    window.AudioContext = class extends AC {
      constructor(...a) { super(...a); if (!window.__clicked) { window.__held++; void super.suspend(); } }
      resume() { return window.__clicked ? super.resume() : Promise.resolve(); }
    };
  }); await p.setViewport({ width: 1440, height: 900 }); await p.goto(url); return p; };
let gm = await page(`${BASE}#store=test&fake=1&auto=1`);
await setupGame(gm, 'Held ' + Math.random().toString(36).slice(2, 6), []);
await gm.click('[data-act=start-session]');
await until('GM in', async () => (await phase(gm)) === 'in', 30000);
await gm.click('[data-act=music-menu]');
await until('music menu', () => has(gm, '[data-act=music-device]'), 5000); await sleep(500);
await gm.click('[data-act=music-device]');
await until('music on', async () => (await gm.$eval('[data-act=music-menu]', (e) => e.dataset.music)) === 'device', 15000);
console.log('first start (from a click): held line shown?', await has(gm, '[data-music-held]'));
await gm.close();
gm = await page(`${BASE}#store=test&fake=1&auto=1`);
await until('GM in again', async () => (await phase(gm)) === 'in', 60000);
await until('music again', async () => (await gm.$eval('[data-act=music-menu]', (e) => e.dataset.music).catch(() => null)) === 'device', 30000);
await sleep(1000);
console.log('debug', await gm.evaluate(() => ({ held: window.__held, clicked: window.__clicked })));
const held = await has(gm, '[data-music-held]');
console.log('opened again, no click yet: music', 'device', '| held line shown?', held, held ? '| says: ' + (await gm.$eval('[data-music-held]', (e) => e.textContent)) : '');
if (held) {
  await gm.click('[data-act=music-play]');
  await sleep(1000);
  console.log('after one click: held line shown?', await has(gm, '[data-music-held]'));
}
await browser.close();
