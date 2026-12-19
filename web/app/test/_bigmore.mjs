// Throwaway (night step 6, follow-up): everyone on Speaker big at High (GM's upload and processor),
// time to 720p after the big person changes, flapping in the grid, and a recording page.
import puppeteer from 'puppeteer-core';
import { BASE, sleep, until, makeOpen, click, has, phase, tiles, setupGame, snap, rates, fmt } from './_lib.mjs';
const N = Number(process.argv[2] ?? 6);
const CAM = process.argv[3] ?? '/tmp/claude-1000/s/099921890793/scratchpad/mild.y4m';
const SILENT = '/tmp/claude-1000/s/099921890793/scratchpad/silence.wav';
const browser = await puppeteer.launch({ executablePath: '/usr/bin/chromium', headless: true, protocolTimeout: 240000, args: [
  '--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream',
  '--use-file-for-fake-video-capture=' + CAM, '--use-file-for-fake-audio-capture=' + SILENT, '--no-first-run',
  '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding'] });
const errors = [];
const open = makeOpen(browser, errors);
const names = ['Ann', 'Bob', 'Cid', 'Dee', 'Eve', 'Fay'].slice(0, N);
const gm = await open('gm', `${BASE}#store=test&auto=1`, { own: false });
const links = await setupGame(gm, 'More ' + Math.random().toString(36).slice(2, 6), names);
await click(gm, '[data-act=open-settings]').catch(() => undefined);
await until('q', () => has(gm, '[data-quality-pick=high]'), 10000); await click(gm, '[data-quality-pick=high]'); await sleep(400);
await click(gm, '[data-act=start-session]').catch(() => click(gm, '[data-act=go-table]'));
await until('GM in', async () => (await phase(gm)) === 'in', 30000);
const pages = {};
for (const [i, n] of names.entries()) pages[n] = await open(n, links[n] + (i < 2 ? '&auto=1' : '&auto=1&fake=1'));
for (const n of names) await until(n + ' in', async () => (await phase(pages[n])) === 'in', 60000);
await until('Ann sees everyone', async () => (await tiles(pages.Ann)).filter((t) => t.playing).length === N, 60000);
const speaker = async (p) => { await click(p, '[data-act=settings-toggle]'); await until('lp', () => has(p, '[data-layout-pick=speaker]'), 10000); await click(p, '[data-layout-pick=speaker]'); await click(p, '[data-act=settings-toggle]'); };
for (const n of names) await speaker(pages[n]);
await sleep(15000);
const g = await rates(gm, 8000);
console.log(`\n== everyone on Speaker big (the GM big), High, ${N} players: GM sends`);
for (const x of g.filter((x) => x.dir === 'out' && x.srcW)) console.log('  ' + fmt(x).replace(/ cap=.*/, ''));
const rx = async (p, name) => (await snap(p)).filter((x) => x.dir === 'in' && x.from.startsWith(name))[0];
// Time to 720p after the big person changes: Ann turns her layout to grid and back? Use the GM: the GM goes quiet, Bob's page pins nobody, so test a switch by making Bob's tile the only one shown big: Bob switches Ann to grid -> Speaker again is the same person. Instead: the GM turns the camera off and on (big tile goes small, then big again).
await click(gm, '.split[data-kind=cam] .split-main'); await sleep(8000);
const t0 = Date.now();
await click(gm, '.split[data-kind=cam] .split-main');
let first720 = null;
while (Date.now() - t0 < 30000) {
  const x = await rx(pages.Ann, 'GM');
  if (x && x.w === 1280 && first720 === null) { first720 = Date.now() - t0; break; }
  await sleep(250);
}
console.log(`\n== GM camera off 8 s, then on: Ann's big tile back at 1280x720 after ${first720} ms`);
// Flapping, in the grid: Ann's tiles cross 640 px with the window.
await click(pages.Ann, '[data-act=settings-toggle]'); await until('lp', () => has(pages.Ann, '[data-layout-pick=grid]'), 10000);
await click(pages.Ann, '[data-layout-pick=grid]'); await click(pages.Ann, '[data-act=settings-toggle]');
const gmPrefToAnn = () => gm.evaluate(() => window.__pcs.map((pc) => pc.getSenders().filter((s) => s.track?.kind === 'video').map((s) => s.getParameters().degradationPreference ?? '-').join('')).filter(Boolean));
const wAnn = () => pages.Ann.evaluate(() => [...document.querySelectorAll('.tile:not([data-me])')].map((t) => Math.round(t.getBoundingClientRect().width)));
const seen = [];
for (let i = 0; i < 8; i++) { await pages.Ann.setViewport(i % 2 ? { width: 2600, height: 1500 } : { width: 1280, height: 760 }); await sleep(800); seen.push(`${Math.max(...await wAnn())}px ${(await gmPrefToAnn()).filter((x) => x === 'maintain-resolution').length} keep`); }
await sleep(6000); seen.push(`settled ${Math.max(...await wAnn())}px ${(await gmPrefToAnn()).filter((x) => x === 'maintain-resolution').length} keep`);
console.log('\n== Ann in the grid, window flipped every 0.8 s (widest tile, how many GM copies keep the size):'); for (const s of seen) console.log('  ' + s);
// A recording page.
const rec = await open('rec', links.rec, { w: 1920, h: 1080 });
await until('recorder shows faces', () => rec.evaluate(() => [...document.querySelectorAll('video')].filter((v) => v.videoWidth > 0).length >= 2), 60000);
await sleep(15000);
const rw = await rec.evaluate(() => Object.fromEntries([...document.querySelectorAll('.tile')].map((t) => [(t.querySelector('.nameplate')?.textContent ?? '?').trim(), Math.round(t.getBoundingClientRect().width)])));
const rr = await rates(rec, 8000);
console.log('\n== recording page 1920x1080, tile widths', JSON.stringify(rw));
for (const x of rr.filter((x) => x.dir === 'in')) console.log('  ' + fmt(x));
console.log('errors', errors.slice(0, 5));
await browser.close();
