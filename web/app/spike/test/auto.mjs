// Automated part of the M0 pass/fail list (web/docs/DEV-PLAN.md).
// Opens several pages of the spike with fake cameras in one room and checks what can be
// checked without people. Needs the built site served on http://localhost:5173
// (npm run build && npm run preview) and a Chromium or Chrome on this machine.
//
//   node test/auto.mjs                 quick run, 6 pages
//   node test/auto.mjs --pages 3       fewer pages
//   node test/auto.mjs --soak 30       keep 6 pages up for 30 minutes at the end
//   CHROME=/path/to/chromium node test/auto.mjs
//   node test/auto.mjs --show          with visible windows

import puppeteer from 'puppeteer-core';
import { existsSync } from 'node:fs';
import { execSync } from 'node:child_process';

const arg = (name, dflt) => {
  const i = process.argv.indexOf('--' + name);
  return i < 0 ? dflt : process.argv[i + 1] ?? true;
};
const N = Number(arg('pages', 6));
const SOAK_MIN = Number(arg('soak', 0));
const SHOW = process.argv.includes('--show');
const BASE = arg('url', 'http://localhost:5173/');
const ROOM = 'ttrpg_m0_auto_' + Math.random().toString(36).slice(2, 8);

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
async function until(what, fn, timeoutMs = 45000, stepMs = 1000) {
  const end = Date.now() + timeoutMs;
  let last;
  while (Date.now() < end) {
    try { last = await fn(); if (last) return last; } catch (e) { last = e; }
    await sleep(stepMs);
  }
  throw new Error('timed out: ' + what);
}

const outcome = [];
async function check(n, title, fn) {
  const t0 = Date.now();
  try {
    const note = await fn();
    outcome.push({ n, title, pass: true, note: note ?? '' });
    console.log(`PASS  ${n}. ${title}${note ? '  (' + note + ')' : ''}  [${Math.round((Date.now() - t0) / 1000)}s]`);
  } catch (e) {
    outcome.push({ n, title, pass: false, note: e.message });
    console.log(`FAIL  ${n}. ${title}  -> ${e.message}`);
  }
}

const browser = await puppeteer.launch({
  executablePath: findChrome(),
  headless: !SHOW,
  args: [
    '--autoplay-policy=no-user-gesture-required',
    '--use-fake-ui-for-media-stream',
    '--no-first-run', ...(process.env.NO_SANDBOX ? ['--no-sandbox'] : []),
    '--disable-features=WebRtcHideLocalIpsWithMdns',
    // All pages but the front one are hidden tabs; keep them running at full speed.
    '--disable-background-timer-throttling',
    '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding',
  ],
});

const url = (name) => `${BASE}#room=${ROOM}&pass=m0test&name=${name}&fake=1&auto=1`;
const pages = [];
const errors = [];
async function open(name) {
  const page = await browser.newPage();
  page.on('pageerror', (e) => errors.push(name + ': ' + e.message));
  await page.goto(url(name));
  return page;
}
// page.click() waits for the element to scroll into view, which never happens in a
// hidden (background) tab; click through the DOM instead.
const click = (page, sel) => page.$eval(sel, (el) => el.click());
const res = (page) => page.evaluate(() => window.m0.results);
const idOf = (page) => page.evaluate(() => window.m0.myId);
// Does this page have live audio and video from every stream id in `ids`?
async function hasAV(page, ids) {
  const r = await res(page);
  return ids.every((id) => r.tracks[id]?.includes('video') && r.tracks[id]?.includes('audio'));
}

try {
  console.log(`room ${ROOM}, ${N} pages`);
  for (let i = 0; i < N; i++) {
    pages.push(await open('p' + i));
    await sleep(1500); // do not hammer the signalling server (its usage rules)
  }
  const ids = await Promise.all(pages.map(idOf));

  await check(1, `${N} pages join one room and receive each other's audio and video`, async () => {
    await until('all joined', async () => (await Promise.all(pages.map(res))).every((r) => r.joined), 60000);
    for (let i = 0; i < N; i++) {
      const others = ids.filter((_, j) => j !== i);
      await until(`p${i} has audio+video from everyone`, () => hasAV(pages[i], others), 90000);
    }
    const playing = await pages[0].evaluate(() =>
      [...document.querySelectorAll('video')].filter((v) => v.videoWidth > 0 && !v.paused).length);
    if (playing < N) throw new Error(`only ${playing} of ${N} videos are playing on p0`);
    return `${playing} videos playing on p0`;
  });

  if (!outcome[0].pass) throw new Error('pages could not join; the other checks need that, stopping');

  await check(2, 'a data message reaches everyone, and a private one reaches only its target', async () => {
    await click(pages[0], '#sendAll');
    for (let i = 1; i < N; i++) {
      await until(`p${i} got the broadcast`, async () => (await res(pages[i])).dataFrom.p0 >= 1, 15000, 500);
    }
    // private: p0 -> p1
    await pages[0].evaluate(() => {
      const sel = document.getElementById('peer');
      const opt = [...sel.options].find((o) => o.textContent === 'p1');
      if (!opt) throw new Error('p1 is not in the list of people');
      sel.value = opt.value;
    });
    await click(pages[0], '#sendOne');
    await until('p1 got the private message', async () => (await res(pages[1])).privateFrom.p0 >= 1, 15000, 500);
    await sleep(2000);
    for (let i = 2; i < N; i++) {
      if ((await res(pages[i])).privateFrom.p0) throw new Error(`p${i} also received the private message`);
    }
    const dup = (await res(pages[1])).dataFrom.p0;
    if (dup !== 1) throw new Error(`broadcast arrived ${dup} times at p1 (expected once)`);
  });

  await check(3, 'one page sends three separate streams (camera, screen, music) at once', async () => {
    await click(pages[0], '#screen');
    await sleep(3000);
    await click(pages[0], '#music');
    for (let i = 1; i < N; i++) {
      await until(`p${i} got the screen video`, async () =>
        (await res(pages[i])).tracks[ids[0] + '_screen']?.includes('video'), 60000);
      await until(`p${i} got the music audio`, async () =>
        (await res(pages[i])).tracks[ids[0] + '_music']?.includes('audio'), 60000);
    }
    // the camera must still be flowing on p1
    const live = await pages[1].evaluate((id) => {
      const v = [...document.querySelectorAll('.tile')].find((t) => t.textContent.includes(id) && !t.textContent.includes(id + '_'));
      const el = v?.querySelector('video');
      return !!el && el.videoWidth > 0 && el.srcObject.getTracks().every((t) => t.readyState === 'live');
    }, ids[0]);
    if (!live) throw new Error('camera stream of p0 is not live any more on p1');
  });

  await check(4, 'the camera stream opens in an ordinary VDO.Ninja view link', async () => {
    const link = await pages[0].evaluate(() => document.querySelector('#link a')?.href);
    if (!link) throw new Error('no view link on the page');
    const v = await browser.newPage();
    await v.goto(link, { waitUntil: 'domcontentloaded' });
    try {
      await until('video playing in VDO.Ninja', () => v.evaluate(() =>
        [...document.querySelectorAll('video')].some((el) => el.videoWidth > 0)), 45000);
    } finally { await v.close(); }
    return link;
  });

  await check(5, 'video bitrate can be changed while publishing', async () => {
    const kbps = () => pages[0].evaluate(() => window.m0.outVideoKbps());
    await click(pages[0], '.br[data-k="2500"]');
    await sleep(12000);
    const high = await kbps();
    await click(pages[0], '.br[data-k="150"]');
    await sleep(12000);
    const low = await kbps();
    const perPeerLow = low / (N - 1);
    if (!(low < high * 0.7) && !(perPeerLow < 250)) {
      throw new Error(`no clear drop: ${high} kbps -> ${low} kbps total to ${N - 1} people`);
    }
    await click(pages[0], '.br[data-k="0"]');
    return `${high} -> ${low} kbps total to ${N - 1} people`;
  });

  await check(6, 'a reloaded page rejoins by itself and everyone sees it again', async () => {
    const before = (await res(pages[0])).tracks[ids[1]].length;
    await pages[1].reload();
    await until('p1 joined again', async () => (await res(pages[1])).joined, 60000);
    await until('p1 sees the others again', () => hasAV(pages[1], ids.filter((_, j) => j !== 1 )), 90000);
    await until('p0 sees p1 again', async () => (await res(pages[0])).tracks[ids[1]].length >= before + 2, 90000);
    const sameId = (await idOf(pages[1])) === ids[1];
    if (!sameId) throw new Error('the page came back with a different stream id');
  });

  if (SOAK_MIN > 0) {
    await check(7, `${N} pages stay connected for ${SOAK_MIN} minutes`, async () => {
      const end = Date.now() + SOAK_MIN * 60000;
      let worst = N;
      while (Date.now() < end) {
        await sleep(30000);
        for (let i = 0; i < N; i++) {
          const live = await pages[i].evaluate(() =>
            [...document.querySelectorAll('video')].filter((v) =>
              v.srcObject && v.srcObject.getTracks().some((t) => t.kind === 'video' && t.readyState === 'live' && !t.muted)).length);
          worst = Math.min(worst, live);
        }
        process.stdout.write(`  ${Math.round((end - Date.now()) / 60000)} min left, fewest live videos on a page: ${worst}\n`);
      }
      if (worst < N) throw new Error(`a page dropped to ${worst} live videos (expected at least ${N})`);
    });
  } else {
    console.log('SKIP  7. 30-minute run (use --soak 30)');
  }
} catch (e) {
  console.log('STOPPED: ' + e.message);
} finally {
  if (errors.length) console.log('page errors:\n  ' + [...new Set(errors)].join('\n  '));
  await browser.close();
}

console.log('\n' + outcome.map((o) => `${o.pass ? 'PASS' : 'FAIL'} ${o.n}`).join('  '));
process.exit(outcome.length >= 6 && outcome.every((o) => o.pass) ? 0 : 1);
