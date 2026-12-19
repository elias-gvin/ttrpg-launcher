// Throwaway: "Speaker big" timing after the 2026-12-19 change. node test/_speaker2.mjs
// Every mic is a steady tone (/tmp/qm/tone.wav); the script makes "phrases" by switching Bob's mic.
import { sleep, until, launch, makeOpen, click, phase, tiles, setupGame, BASE } from './_lib.mjs';

const names = ['Ann', 'Bob', 'Cid'];
const errors = [];
const WAV = process.env.WAV;
const browser = await launch({ audio: WAV ?? '/tmp/qm/tone.wav' });
const open = makeOpen(browser, errors);
const gm = await open('gm', `${BASE}#store=test&fake=1&auto=1`, { own: false, w: 1440, h: 900 });
const links = await setupGame(gm, 'Spk ' + Math.random().toString(36).slice(2, 6), names);
await click(gm, '[data-act=start-session]');
await until('GM in', async () => (await phase(gm)) === 'in', 30000);
const pages = { GM: gm };
for (const n of names) pages[n] = await open(n, links[n] + '&auto=1', { w: 1440, h: 900 });
for (const n of names) await until(n + ' in', async () => (await phase(pages[n])) === 'in', 60000);
await until('Ann sees everyone', async () => (await tiles(pages.Ann)).filter((t) => t.playing).length === 3, 90000);

const mic = (who, on) => pages[who].evaluate((on) => {
  const b = document.querySelector('[data-kind=mic] .split-main');
  if ((b.getAttribute('aria-pressed') === 'true') !== on) b.click();
}, on);
const bigOf = (page) => page.evaluate(() => document.querySelector('[data-slot=big] .nameplate')?.textContent ?? null);
async function setLayout(page) {
  if ((await page.evaluate(() => document.querySelector('[data-act=settings-toggle]')?.getAttribute('aria-pressed'))) !== 'true') await click(page, '[data-act=settings-toggle]');
  await until('settings', () => page.evaluate(() => !!document.querySelector('[data-layout-pick=speaker]')), 5000);
  await click(page, '[data-layout-pick=speaker]');
  await click(page, '[data-act=chat-toggle]');
}
await setLayout(pages.Ann);
await setLayout(gm);
for (const n of ['GM', ...names]) await mic(n, false);
await sleep(3000);
const watchers = { Ann: pages.Ann, GM: gm };

/** Make Cid big on both watching pages, then silence for 3 s (longer than PAUSE_MS). */
async function baseline() {
  await mic('Cid', true);
  await until('Cid big', async () => (await bigOf(pages.Ann))?.includes('Cid') && (await bigOf(gm))?.includes('Cid'), 10000, 50);
  await mic('Cid', false);
  await sleep(3000);
}

/** Runs Bob's on/off pattern (repeating) while watching; returns ms until Bob is big on each page. */
async function trial(label, segs, { repeat = true, watchMs = 12000 } = {}) {
  await baseline();
  let stop = false;
  const t0 = Date.now();
  const driver = (async () => {
    do {
      for (const [on, ms] of segs) {
        if (stop) break;
        await mic('Bob', on);
        const until2 = Date.now() + ms;
        while (!stop && Date.now() < until2) await sleep(10);
      }
    } while (repeat && !stop);
    await mic('Bob', false);
  })();
  const got = { Ann: null, GM: null };
  while (Date.now() - t0 < watchMs && (got.Ann === null || got.GM === null)) {
    for (const [k, p] of Object.entries(watchers)) if (got[k] === null && (await bigOf(p))?.includes('Bob')) got[k] = Date.now() - t0;
    await sleep(40);
  }
  stop = true;
  await driver;
  const still = { Ann: await bigOf(pages.Ann), GM: await bigOf(gm) };
  console.log(`${label.padEnd(34)} Bob big on Ann's page after ${got.Ann ?? 'never'} ms, on GM's page after ${got.GM ?? 'never'} ms (watched ${watchMs / 1000} s; big now: Ann's ${still.Ann}, GM's ${still.GM})`);
  return got;
}

if (WAV) {
  // Bob's mic simply stays on; the pauses are in the sound file itself.
  for (let i = 0; i < 4; i++) await trial('file ' + WAV.split('/').pop() + ' #' + (i + 1), [[true, 20000]]);
  await browser.close();
  process.exit(0);
}
await trial('continuous talk', [[true, 20000]]);
await trial('1 s phrases, 0.8 s pauses', [[true, 1000], [false, 800]]);
await trial('1 s phrases, 0.5 s pauses', [[true, 1000], [false, 500]]);
await trial('0.6 s phrases, 0.8 s pauses', [[true, 600], [false, 800]]);
await trial('0.3 s phrases, 1.2 s pauses', [[true, 300], [false, 1200]]);
await trial('single 0.3 s cough', [[true, 300], [false, 100]], { repeat: false, watchMs: 8000 });
await trial('0.3 s, 2.8 s pause, 0.3 s ...', [[true, 300], [false, 2800]], { watchMs: 12000 });

// Silence after a switch: Bob talks until big, then everyone quiet for 20 s.
await baseline();
await mic('Bob', true);
await until('Bob big', async () => (await bigOf(pages.Ann))?.includes('Bob') && (await bigOf(gm))?.includes('Bob'), 10000, 50);
await mic('Bob', false);
const seen = new Set();
for (let i = 0; i < 20; i++) {
  await sleep(1000);
  seen.add(`Ann's:${await bigOf(pages.Ann)} GM's:${await bigOf(gm)}`);
}
console.log('silence 20 s after Bob got big, big during it:', [...seen].join(' | '));
console.log('page errors:', errors.slice(0, 10));
await browser.close();
