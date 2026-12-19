// Throwaway: Parts A and B. node test/_measure.mjs [players] [qualities] [rec]
import { BASE, sleep, until, launch, makeOpen, click, has, phase, tiles, setupGame, rates, fmt } from './_lib.mjs';

const N = Number(process.argv[2] ?? 2);
const QS = (process.argv[3] ?? 'auto,low,balanced,high').split(',');
const REC = process.argv[4] === 'rec';
const names = ['Ann', 'Bob', 'Cid', 'Dee', 'Eve', 'Fay'].slice(0, N);
const errors = [];
const browser = await launch();
const open = makeOpen(browser, errors);
const SETTLE = Number(process.env.SETTLE ?? 15000);

const gm = await open('gm', `${BASE}#store=test&auto=1`, { own: false });
const links = await setupGame(gm, 'Measure ' + Math.random().toString(36).slice(2, 6), names);
await click(gm, '[data-act=start-session]');
await until('GM in', async () => (await phase(gm)) === 'in', 30000);
const pages = {};
for (const [i, n] of names.entries()) {
  // Ann and Bob use the 1280x720 file camera; extra players the app's cheap fake picture.
  pages[n] = await open(n, links[n] + (i < 2 ? '&auto=1' : '&auto=1&fake=1'));
}
for (const n of names) await until(n + ' in', async () => (await phase(pages[n])) === 'in', 60000);
await until('Ann sees everyone playing', async () => (await tiles(pages.Ann)).filter((t) => t.playing).length === N, 60000);
const gmTrack = await gm.evaluate(() => window.__pcs.length);
console.log('table up; GM pcs:', gmTrack);

const goSettings = () => click(gm, '[data-act=open-settings]');
const goTable = () => click(gm, '[data-act=go-table]');
async function pick(sel) {
  await goSettings();
  await until('settings', () => has(gm, sel), 10000);
  await click(gm, sel);
  await sleep(500);
  await goTable();
}

async function report(label) {
  const t0 = Date.now();
  const [g, a, b, r] = await Promise.all([rates(gm), rates(pages.Ann), rates(pages.Bob), rec ? rates(rec) : null]);
  console.log(`\n=== ${label}  (window ${(Date.now() - t0) / 1000}s)`);
  console.log('GM sends:'); for (const x of g.filter((x) => x.dir === 'out')) console.log('  ' + fmt(x) + ` src=${x.srcW}x${x.srcH}`);
  console.log('Ann sends:'); for (const x of a.filter((x) => x.dir === 'out')) console.log('  ' + fmt(x));
  console.log('Ann receives:'); for (const x of a.filter((x) => x.dir === 'in')) console.log('  ' + fmt(x));
  console.log('Bob receives:'); for (const x of b.filter((x) => x.dir === 'in')) console.log('  ' + fmt(x));
  if (r) { console.log('Recorder receives:'); for (const x of r.filter((x) => x.dir === 'in')) console.log('  ' + fmt(x)); }
}

let rec = null;
for (const q of QS) {
  await pick(`[data-quality-pick=${q}]`);
  await sleep(SETTLE);
  await report(`quality=${q} players=${N}`);
}
if (REC) {
  await pick('[data-quality-pick=low]');
  rec = await open('rec', links.rec, { w: 1920, h: 1080 });
  await until('recorder shows faces', () => rec.evaluate(() => [...document.querySelectorAll('video')].filter((v) => v.videoWidth > 0).length >= 3), 60000);
  for (const m of ['best', 'call', 'best']) {
    await pick(`[data-rec-quality=${m}]`);
    await sleep(SETTLE);
    await report(`REC=${m} quality=low players=${N}`);
  }
  await sleep(50000);
  await report('REC=best again, about 85 s after the flip');
}
console.log('\nerrors:', errors.slice(0, 10));
await browser.close();
