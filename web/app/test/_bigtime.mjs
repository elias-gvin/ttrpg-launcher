// Throwaway (night step 6): how long from a tile growing past 640 px to the 1280x720 picture? High, 2 players.
import puppeteer from 'puppeteer-core';
import { BASE, sleep, until, makeOpen, click, has, phase, tiles, setupGame, snap } from './_lib.mjs';
const CAM = '/tmp/claude-1000/s/099921890793/scratchpad/mild.y4m';
const browser = await puppeteer.launch({ executablePath: '/usr/bin/chromium', headless: true, protocolTimeout: 240000, args: [
  '--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream',
  '--use-file-for-fake-video-capture=' + CAM, '--use-file-for-fake-audio-capture=/tmp/claude-1000/s/099921890793/scratchpad/silence.wav', '--no-first-run',
  '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding'] });
const errors = [];
const open = makeOpen(browser, errors);
const gm = await open('gm', `${BASE}#store=test&auto=1`, { own: false });
const links = await setupGame(gm, 'T ' + Math.random().toString(36).slice(2, 6), ['Ann', 'Bob']);
await click(gm, '[data-act=open-settings]').catch(() => undefined);
await until('q', () => has(gm, '[data-quality-pick=high]'), 10000); await click(gm, '[data-quality-pick=high]'); await sleep(400);
await click(gm, '[data-act=start-session]');
await until('GM in', async () => (await phase(gm)) === 'in', 30000);
const ann = await open('Ann', links.Ann + '&auto=1');
const bob = await open('Bob', links.Bob + '&auto=1&fake=1');
for (const p of [ann, bob]) await until('in', async () => (await phase(p)) === 'in', 60000);
await until('Ann sees both', async () => (await tiles(ann)).filter((t) => t.playing).length === 2, 60000);
const gmIn = async () => (await snap(ann)).find((x) => x.dir === 'in' && x.from.startsWith('GM'));
const width = () => ann.evaluate(() => Math.max(...[...document.querySelectorAll('.tile:not([data-me])')].map((t) => Math.round(t.getBoundingClientRect().width))));
for (let round = 1; round <= 3; round++) {
  await ann.setViewport({ width: 1280, height: 760 });
  await sleep(15000);
  const small = await gmIn();
  await ann.setViewport({ width: 2600, height: 1500 });
  const t0 = Date.now();
  let at = null;
  while (Date.now() - t0 < 40000) { const x = await gmIn(); if (x?.w === 1280) { at = Date.now() - t0; break; } await sleep(200); }
  console.log(`round ${round}: small tile ${small?.w}x${small?.h}; tile grew to ${await width()} px; 1280x720 after ${at} ms`);
}
console.log('errors', errors.slice(0, 5));
await browser.close();
