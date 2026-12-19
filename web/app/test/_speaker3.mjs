// Throwaway: "Speaker big" with three pages (GM, Ann, Bob). BASE=... node test/_speaker3.mjs
// Every mic is a steady tone; a person "talks" while their mic is on. Each page has Speaker big.
import { sleep, until, launch, makeOpen, click, phase, tiles, setupGame, BASE } from './_lib.mjs';
const names = ['Ann', 'Bob'];
const errors = [];
const browser = await launch({ audio: '/tmp/qm/tone.wav' });
const open = makeOpen(browser, errors);
const gm = await open('gm', `${BASE}#store=test&auto=1`, { own: false, w: 1440, h: 900 });
const links = await setupGame(gm, 'Spk3 ' + Math.random().toString(36).slice(2, 6), names);
await click(gm, '[data-act=start-session]');
await until('GM in', async () => (await phase(gm)) === 'in', 30000);
const pages = { GM: gm };
for (const n of names) pages[n] = await open(n, links[n] + '&auto=1', { w: 1440, h: 900 });
for (const n of names) await until(n + ' in', async () => (await phase(pages[n])) === 'in', 60000);
await until('Ann sees everyone', async () => (await tiles(pages.Ann)).filter((t) => t.playing).length === 2, 90000);
const mic = (who, on) => pages[who].evaluate((on) => {
  const b = document.querySelector('[data-kind=mic] .split-main');
  if ((b.getAttribute('aria-pressed') === 'true') !== on) b.click();
}, on);
const bigOf = (page) => page.evaluate(() => document.querySelector('[data-slot=big] .nameplate')?.textContent ?? null);
for (const p of Object.values(pages)) {
  if ((await p.evaluate(() => document.querySelector('[data-act=settings-toggle]')?.getAttribute('aria-pressed'))) !== 'true') await click(p, '[data-act=settings-toggle]');
  await until('settings', () => p.evaluate(() => !!document.querySelector('[data-layout-pick=speaker]')), 5000);
  await click(p, '[data-layout-pick=speaker]');
  await click(p, '[data-act=chat-toggle]');
}
for (const n of Object.keys(pages)) await mic(n, false);
await sleep(3000);
const label = (n) => n === 'GM' ? 'GM' : n;
async function turn(who, segs) {
  for (const n of Object.keys(pages)) await mic(n, false);
  const others = Object.keys(pages).filter((n) => n !== who);
  const got = {};
  let stop = false;
  const t0 = Date.now();
  const driver = (async () => {
    while (!stop) for (const [on, ms] of segs) { if (stop) break; await mic(who, on); const e = Date.now() + ms; while (!stop && Date.now() < e) await sleep(10); }
    await mic(who, false);
  })();
  while (Date.now() - t0 < 12000 && others.some((o) => got[o] === undefined)) {
    for (const o of others) if (got[o] === undefined && (await bigOf(pages[o]))?.includes(label(who))) got[o] = Date.now() - t0;
    await sleep(40);
  }
  stop = true; await driver;
  const self = await bigOf(pages[who]);
  return { who, ...Object.fromEntries(others.map((o) => [o, got[o] ?? null])), selfBig: self };
}
if (process.argv.includes('diag')) {
  const st = (p) => p.evaluate(() => ({ mic: document.querySelector('[data-kind=mic] .split-main')?.getAttribute('aria-pressed'), tiles: [...document.querySelectorAll('.tile')].map((t) => (t.dataset.me ? 'ME:' : '') + (t.querySelector('.nameplate')?.textContent ?? '?') + (t.dataset.speaking ? '[speaking]' : '') + (t.closest('[data-slot=big]') ? '[big]' : '')) }));
  await mic('Ann', true); await sleep(4000); await mic('Ann', false); await sleep(500);
  for (const [n, p] of Object.entries(pages)) console.log('after Ann talked', n, JSON.stringify(await st(p)));
  await mic('GM', true); await sleep(4000);
  for (const [n, p] of Object.entries(pages)) console.log('GM talking', n, JSON.stringify(await st(p)));
  await browser.close(); process.exit(0);
}
const rows = [];
for (const [pat, segs] of [['continuous', [[true, 20000]]], ['1 s phrases, 0.8 s pauses', [[true, 1000], [false, 800]]]]) {
  for (let i = 0; i < 3; i++) for (const who of ['GM', 'Ann', 'Bob']) {
    const r = await turn(who, segs);
    await sleep(3000); // silence longer than the pause allowance
    rows.push({ pat, ...r });
    console.log(pat.padEnd(26), JSON.stringify(r));
  }
}
console.log('JSON', JSON.stringify(rows));
console.log('page errors:', errors.slice(0, 10));
await browser.close();
