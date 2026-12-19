// Throwaway: the shared screen's caps per quality, and to a recording page.
import { BASE, sleep, until, launch, makeOpen, click, has, phase, tiles, setupGame, rates, fmt } from './_lib.mjs';

const errors = [];
const browser = await launch();
const open = makeOpen(browser, errors);
const gm = await open('gm', `${BASE}#store=test&auto=1`, { own: false });
const links = await setupGame(gm, 'Screen ' + Math.random().toString(36).slice(2, 6), ['Ann', 'Bob']);
await click(gm, '[data-act=start-session]');
await until('GM in', async () => (await phase(gm)) === 'in', 30000);
const ann = await open('ann', links.Ann + '&auto=1');
const bob = await open('bob', links.Bob + '&auto=1');
for (const p of [ann, bob]) await until('in', async () => (await phase(p)) === 'in', 60000);
await until('Ann sees all', async () => (await tiles(ann)).filter((t) => t.playing).length === 2, 60000);
const rec = await open('rec', links.rec, { w: 1920, h: 1080 });
await click(gm, '[data-act=show-menu]');
await until('menu', () => has(gm, '[data-menu=show]'), 3000);
await click(gm, '[data-act=share]');
await until('Ann sees the share', () => ann.evaluate(() => (document.querySelector('[data-share-view] video')?.videoWidth ?? 0) > 0), 30000);
const pick = async (sel) => {
  await click(gm, '[data-act=open-settings]');
  await until('settings', () => has(gm, sel), 10000);
  await click(gm, sel);
  await sleep(500);
  await click(gm, '[data-act=go-table]');
};
for (const q of ['low', 'balanced', 'high']) {
  await pick(`[data-quality-pick=${q}]`);
  await sleep(12000);
  const g = await rates(gm, 8000);
  console.log(`\n=== quality=${q} (rec=best)`);
  for (const x of g.filter((x) => x.dir === 'out')) console.log('  GM ' + fmt(x) + ` src=${x.srcW}x${x.srcH}`);
}
console.log('errors:', errors);
await browser.close();
