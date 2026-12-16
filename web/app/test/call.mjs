// Automated check of M1 (join and call) with several fake-camera pages in one room.
// Needs the built site on http://127.0.0.1:5173 (npm run build && npm run preview)
// and a Chromium or Chrome on this machine.
//
//   node test/call.mjs               3 pages
//   node test/call.mjs --pages 6
//   CHROME=/path/to/chromium node test/call.mjs
//   node test/call.mjs --show        with visible windows

import puppeteer from 'puppeteer-core';
import { existsSync } from 'node:fs';
import { execSync } from 'node:child_process';

const arg = (name, dflt) => {
  const i = process.argv.indexOf('--' + name);
  return i < 0 ? dflt : process.argv[i + 1] ?? true;
};
const N = Number(arg('pages', 3));
const SHOW = process.argv.includes('--show');
const BASE = arg('url', 'http://127.0.0.1:5173/');
const ROOM = 'table_auto_' + Math.random().toString(36).slice(2, 8);

function findChrome() {
  if (process.env.CHROME) return process.env.CHROME;
  for (const name of ['chromium', 'chromium-browser', 'google-chrome-stable', 'google-chrome', 'brave']) {
    try {
      const p = execSync('command -v ' + name, { encoding: 'utf8' }).trim();
      if (p && existsSync(p)) return p;
    } catch { /* try the next name */ }
  }
  throw new Error('No Chromium or Chrome found. Set CHROME=/path/to/browser');
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(what, fn, timeoutMs = 45000, stepMs = 250) {
  const t0 = Date.now();
  let last;
  while (Date.now() - t0 < timeoutMs) {
    try { last = await fn(); if (last) return Date.now() - t0; } catch (e) { last = e; }
    await sleep(stepMs);
  }
  throw new Error('timed out: ' + what);
}

const outcome = [];
async function check(title, fn) {
  try {
    const note = await fn();
    outcome.push(true);
    console.log(`PASS  ${title}${note ? '  (' + note + ')' : ''}`);
  } catch (e) {
    outcome.push(false);
    console.log(`FAIL  ${title}  -> ${e.message}`);
  }
}

const browser = await puppeteer.launch({
  executablePath: findChrome(),
  headless: !SHOW,
  args: [
    '--autoplay-policy=no-user-gesture-required',
    '--use-fake-ui-for-media-stream',
    '--no-first-run',
    // hidden tabs must keep running at full speed, or pings and timers stall
    '--disable-background-timer-throttling',
    '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding',
    ...(process.env.NO_SANDBOX ? ['--no-sandbox'] : []),
  ],
});

const errors = [];
const url = (name) => `${BASE}#room=${ROOM}&pass=autotest&game=Auto+test&name=${name}&fake=1&auto=1`;
// Each page gets its own browser context, like players on separate machines: pages in
// one profile would share saved settings (the name among them) through localStorage.
async function open(name) {
  const page = await (await browser.createBrowserContext()).newPage();
  page.on('pageerror', (e) => errors.push(name + ': ' + e.message));
  await page.goto(url(name));
  return page;
}
// Clicks through the page itself: puppeteer's own click waits for a visible tab.
const click = (page, sel) => page.evaluate((s) => {
  const el = document.querySelector(s);
  if (!el) throw new Error('no element ' + s);
  el.click();
}, sel);
const tiles = (page) => page.evaluate(() =>
  [...document.querySelectorAll('.tile:not([data-me])')].map((t) => ({
    name: t.querySelector('.nameplate')?.textContent ?? '',
    mic: t.dataset.mic, cam: t.dataset.cam, link: t.dataset.link,
    playing: (() => { const v = t.querySelector('video'); return !!v && v.videoWidth > 0 && !v.paused; })(),
    audio: (() => { const v = t.querySelector('video'); return !!v?.srcObject?.getAudioTracks().some((a) => a.readyState === 'live'); })(),
    avatar: !!t.querySelector('.avatar'),
  })));
const tileOf = async (page, name) => (await tiles(page)).find((t) => t.name.includes(name));

const pages = [];
try {
  console.log(`room ${ROOM}, ${N} pages`);
  for (let i = 0; i < N; i++) {
    pages.push(await open('p' + i));
    await sleep(1500); // be gentle with the signalling server
  }

  await check(`${N} pages join and each shows the other ${N - 1} with picture and sound`, async () => {
    for (let i = 0; i < N; i++) {
      await until(`p${i} sees everyone`, async () => {
        const t = await tiles(pages[i]);
        const want = Array.from({ length: N }, (_, j) => 'p' + j).filter((n) => n !== 'p' + i);
        return t.length === N - 1 && t.every((x) => x.playing && x.audio)
          && want.every((n) => t.some((x) => x.name.trim() === n));
      }, 90000);
    }
  });
  if (!outcome[0]) throw new Error('pages could not join; the other checks need that, stopping');

  await check('muting the microphone shows on the others within 2 seconds', async () => {
    await click(pages[0], '.split[data-kind=mic] .split-main');
    const ms = await until('p1 sees p0 muted', async () => (await tileOf(pages[1], 'p0'))?.mic === '0', 2000, 100);
    await click(pages[0], '.split[data-kind=mic] .split-main');
    await until('p1 sees p0 unmuted', async () => (await tileOf(pages[1], 'p0'))?.mic === '1', 2000, 100);
    return ms + ' ms';
  });

  await check('camera off shows the avatar on the others; camera on brings the picture back', async () => {
    await click(pages[0], '.split[data-kind=cam] .split-main');
    await until('avatar on p1', async () => { const t = await tileOf(pages[1], 'p0'); return t?.cam === '0' && t.avatar; }, 2000, 100);
    await click(pages[0], '.split[data-kind=cam] .split-main');
    await until('picture back on p1', async () => { const t = await tileOf(pages[1], 'p0'); return t?.cam === '1' && !t.avatar && t.playing; }, 4000, 100);
  });

  await check('a late joiner learns who is muted', async () => {
    await click(pages[0], '.split[data-kind=mic] .split-main');
    const late = await open('late');
    try {
      await until('late page sees p0 muted', async () => (await tileOf(late, 'p0'))?.mic === '0', 60000);
    } finally {
      await click(late, '.leave').catch(() => undefined);
      await sleep(500);
      await late.close();
      await click(pages[0], '.split[data-kind=mic] .split-main');
    }
  });

  await check('pressing Leave removes the tile on the others within 3 seconds', async () => {
    const last = pages[N - 1];
    if (!(await tileOf(pages[0], 'p' + (N - 1)))) throw new Error(`p0 shows no p${N - 1} before Leave`);
    await click(last, '.leave');
    const ms = await until(`p0 no longer shows p${N - 1}`, async () => !(await tileOf(pages[0], 'p' + (N - 1))), 3000, 100);
    await last.close();
    pages.pop();
    return ms + ' ms';
  });

  await check('a reloaded page is back for the others within 30 seconds, without a frozen tile', async () => {
    await pages[1].reload();
    await sleep(1000);
    const ms = await until('p0 shows a live p1 again', async () => {
      const t = await tileOf(pages[0], 'p1');
      return t && t.playing && t.link === 'ok';
    }, 30000);
    await until('p1 sees p0 again', async () => (await tileOf(pages[1], 'p0'))?.playing, 30000);
    const dup = (await tiles(pages[0])).filter((t) => t.name.includes('p1')).length;
    if (dup !== 1) throw new Error(`p0 shows ${dup} tiles for p1`);
    return Math.round(ms / 1000) + ' s';
  });

  await check('closing a tab removes the tile on the others within 8 seconds', async () => {
    if (!(await tileOf(pages[0], 'p1'))) throw new Error('p0 shows no p1 before the close');
    await pages[1].close({ runBeforeUnload: true });
    const ms = await until('p0 no longer shows p1', async () => !(await tileOf(pages[0], 'p1')), 8000, 100);
    return ms + ' ms';
  });
} catch (e) {
  console.log('STOPPED: ' + e.message);
} finally {
  if (errors.length) console.log('page errors:\n  ' + [...new Set(errors)].join('\n  '));
  await browser.close();
}

console.log(`\n${outcome.filter(Boolean).length} of ${outcome.length} passed`);
process.exit(outcome.length >= 7 && outcome.every(Boolean) ? 0 : 1);
