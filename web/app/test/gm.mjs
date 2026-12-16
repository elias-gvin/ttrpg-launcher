// Automated check of M2: games, links, the storage folder and the GM's controls.
// Needs the built site on http://127.0.0.1:5173 (npm run build && npm run preview)
// and a Chromium or Chrome on this machine.
//
//   node test/gm.mjs
//   CHROME=/path/to/chromium node test/gm.mjs
//   node test/gm.mjs --show        with visible windows
//
// The GM page uses "store=test": a private folder inside the browser instead of a real
// folder, because a script cannot click through the browser's folder dialog.

import puppeteer from 'puppeteer-core';
import { existsSync } from 'node:fs';
import { execSync } from 'node:child_process';

const arg = (name, dflt) => {
  const i = process.argv.indexOf('--' + name);
  return i < 0 ? dflt : process.argv[i + 1] ?? true;
};
const SHOW = process.argv.includes('--show');
const BASE = arg('url', 'http://127.0.0.1:5173/');
const GAME = 'Auto game ' + Math.random().toString(36).slice(2, 6);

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
async function until(what, fn, timeoutMs = 45000, stepMs = 200) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try { if (await fn()) return Date.now() - t0; } catch { /* not yet */ }
    await sleep(stepMs);
  }
  throw new Error('timed out: ' + what);
}

const outcome = [];
let stop = false;
async function check(title, fn, { needed = false } = {}) {
  if (stop) return;
  try {
    const note = await fn();
    outcome.push(true);
    console.log(`PASS  ${title}${note ? '  (' + note + ')' : ''}`);
  } catch (e) {
    outcome.push(false);
    console.log(`FAIL  ${title}  -> ${e.message}`);
    if (needed) { stop = true; console.log('STOPPED: the other checks need this one'); }
  }
}

const browser = await puppeteer.launch({
  executablePath: findChrome(),
  headless: !SHOW,
  args: [
    '--autoplay-policy=no-user-gesture-required',
    '--use-fake-ui-for-media-stream',
    '--no-first-run',
    '--disable-background-timer-throttling',
    '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding',
    ...(process.env.NO_SANDBOX ? ['--no-sandbox'] : []),
  ],
});

const errors = [];
const contexts = [];
/** A page in its own browser profile, like a separate person. */
async function open(label, url, own = true) {
  const ctx = own ? await browser.createBrowserContext() : browser.defaultBrowserContext();
  if (own) contexts.push(ctx);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(label + ': ' + e.message));
  await page.goto(url);
  return page;
}
const click = (page, sel) => page.evaluate((s) => {
  const el = document.querySelector(s);
  if (!el) throw new Error('no element ' + s);
  el.click();
}, sel);
/** Types into a React input without needing the tab to be in front. */
const fill = (page, sel, value) => page.evaluate((s, v) => {
  const el = document.querySelector(s);
  if (!el) throw new Error('no element ' + s);
  const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v);
  el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
}, sel, value);
const submit = (page, sel) => page.evaluate((s) => document.querySelector(s).closest('form').requestSubmit(), sel);
const has = (page, sel) => page.evaluate((s) => !!document.querySelector(s), sel);
const text = (page, sel) => page.evaluate((s) => document.querySelector(s)?.textContent ?? '', sel);
const attr = (page, sel, name) => page.evaluate((s, n) => document.querySelector(s)?.getAttribute(n) ?? null, sel, name);
const tiles = (page) => page.evaluate(() =>
  [...document.querySelectorAll('.tile:not([data-me])')].map((t) => ({
    name: t.querySelector('.nameplate')?.textContent ?? '',
    playing: (() => { const v = t.querySelector('video'); return !!v && v.videoWidth > 0 && !v.paused; })(),
  })));
const sees = async (page, name, playing = true) => (await tiles(page)).some((t) => t.name.includes(name) && (!playing || t.playing));
const phase = (page) => attr(page, '.table', 'data-phase');
const left = (page) => attr(page, '[data-left]', 'data-left');
const test = (link, extra = '') => link + '&fake=1&auto=1' + extra;
const playerLinkOf = (name) => attr(gm, `[data-player="${name}"] [data-link]`, 'data-link');
const showSettings = () => click(gm, '.table .switch button:nth-child(2)');
const showTable = () => click(gm, '[data-act=open-table]');

let gm, ann, bob, bob2, gus, eye;
let annLink, bobLink, guestUrl, watchUrl;
try {
  gm = await open('gm', `${BASE}#store=test&fake=1&auto=1`, false);

  await check('the GM creates a game and it gets a storage folder with format v1', async () => {
    await until('the new game form', () => has(gm, '[data-section=new-game] input'));
    await fill(gm, '[data-section=new-game] input', GAME);
    await submit(gm, '[data-section=new-game] input');
    await until('the game page', async () => (await text(gm, '[data-act=picker]')).includes(GAME));
    const storage = await text(gm, '[data-section=storage]');
    if (!storage.includes('format v1')) throw new Error('storage row says: ' + storage);
  }, { needed: true });

  await check('adding two players gives each their own link', async () => {
    await until('the players section', () => has(gm, '[data-section=players] .add input'), 10000);
    for (const name of ['Ann', 'Bob']) {
      await fill(gm, '[data-section=players] .add input', name);
      await submit(gm, '[data-section=players] .add input');
      await until('row for ' + name, () => has(gm, `[data-player="${name}"]`));
    }
    annLink = await playerLinkOf('Ann');
    bobLink = await playerLinkOf('Bob');
    if (!annLink || !bobLink || annLink === bobLink) throw new Error('links missing or equal');
    if (!/[#&]k=/.test(annLink) || !/[#&]gm=/.test(annLink)) throw new Error('link has no key: ' + annLink);
    if ((await text(gm, '[data-player="Ann"] .status')) !== 'never joined yet') throw new Error('wrong status');
  }, { needed: true });

  await check('the GM opens the table; a player with a link joins and both see each other', async () => {
    await showTable();
    await until('GM table', () => has(gm, '.table[data-status=connected]'), 60000);
    ann = await open('ann', test(annLink));
    await until('Ann is let in', async () => (await phase(ann)) === 'in', 90000);
    await until('GM sees Ann', () => sees(gm, 'Ann'), 60000);
    await until('Ann sees the GM', () => sees(ann, 'GM'), 60000);
  }, { needed: true });

  await check('the session timer runs on the GM and on the player', async () => {
    await until('timers', async () => /\d:\d\d:\d\d/.test(await text(gm, '.timer')) && /\d:\d\d:\d\d/.test(await text(ann, '.timer')), 10000);
  });

  await check('a link with a wrong key is refused, and that page sees nobody', async () => {
    const bad = await open('bad', test(bobLink.replace(/([#&]k=)[^&]*/, '$1wrongkey')));
    try {
      await until('refusal screen', async () => (await left(bad)) === 'denied', 60000);
      if (await sees(gm, 'Bob', false)) throw new Error('the GM shows a tile for the refused page');
    } finally { await bad.close(); }
  });

  await check('without the right room password a page never reaches the table, also when the link is edited on the join screen', async () => {
    const noPass = bobLink.replace(/([#&])pass=[^&]*&?/, '$1');
    const wrong = await open('nopass', test(noPass.replace('#', '#pass=wrongpass&')));
    // Opened without auto-join, then the password is cut out of the address while the
    // join screen is showing: the screen must not keep the old password.
    const edited = await open('edited', bobLink + '&fake=1');
    try {
      await until('join screen', () => has(edited, '.card.join'), 15000);
      await edited.evaluate((h) => { location.hash = h; }, new URL(noPass + '&fake=1').hash);
      await until('password field is shown and empty', () => edited.evaluate(() => document.querySelector('.card.join input[type=password]')?.value === ''), 10000);
      await click(edited, '.card.join button.primary');
      await until('edited page is at the table screen', () => has(edited, '.table[data-status=connected]'), 60000);
      await until('wrong-password page is at the table screen', () => has(wrong, '.table[data-status=connected]'), 60000);
      await sleep(15000);
      for (const [label, page] of [['wrong password', wrong], ['password removed', edited]]) {
        if ((await phase(page)) === 'in') throw new Error(label + ': the page was let in');
        if ((await tiles(page)).length) throw new Error(label + ': the page sees someone');
      }
      if (await sees(gm, 'Bob', false)) throw new Error('the GM shows a tile for a page without the password');
    } finally { await wrong.close(); await edited.close(); }
  });

  await check('a second player joins and the players see each other', async () => {
    bob = await open('bob', test(bobLink));
    await until('Bob is let in', async () => (await phase(bob)) === 'in', 90000);
    await until('Ann sees Bob', () => sees(ann, 'Bob'), 60000);
    await until('Bob sees Ann', () => sees(bob, 'Ann'), 60000);
  });

  await check('Game settings can be opened during the call: it shows who is in, and the call goes on', async () => {
    await showSettings();
    await until('Ann marked as in the session', async () => (await text(gm, '[data-player="Ann"] .status')).includes('in the session now'), 10000);
    await sleep(3000);
    if (!(await sees(ann, 'GM'))) throw new Error('Ann lost the GM while the GM looked at settings');
  });

  await check('making a new link puts the old link out; the new link works', async () => {
    await click(gm, '[data-player="Bob"] [aria-label="More for Bob"]');
    await click(gm, '[data-player="Bob"] [data-act=new-link]');
    const ms = await until('old Bob page is refused', async () => (await left(bob)) === 'denied', 15000);
    const fresh = await playerLinkOf('Bob');
    if (fresh === bobLink) throw new Error('the link did not change');
    bobLink = fresh;
    bob2 = await open('bob2', test(bobLink));
    await until('Bob is let in with the new link', async () => (await phase(bob2)) === 'in', 90000);
    await until('Ann sees Bob again', () => sees(ann, 'Bob'), 60000);
    return 'old link out after ' + ms + ' ms';
  });

  await check('a guest link lets a guest in under their own name', async () => {
    await click(gm, '[data-act=add-guest]');
    await until('guest row', () => has(gm, '[data-guest] [data-link]'));
    guestUrl = await attr(gm, '[data-guest] [data-link]', 'data-link');
    gus = await open('gus', test(guestUrl, '&name=Gus'));
    await until('Gus is let in', async () => (await phase(gus)) === 'in', 90000);
    await until('Ann sees Gus', () => sees(ann, 'Gus'), 60000);
  });

  await check('a watch-only guest sees the table, has no tile, and is counted as watching', async () => {
    await click(gm, '[data-act=add-guest]');
    await until('second guest row', async () => (await gm.$$('[data-guest]')).length === 2);
    await fill(gm, '[data-guest]:nth-child(2) select', 'watch');
    await until('watch link', async () => /role=watch/.test(await attr(gm, '[data-guest]:nth-child(2) [data-link]', 'data-link')));
    watchUrl = await attr(gm, '[data-guest]:nth-child(2) [data-link]', 'data-link');
    eye = await open('eye', test(watchUrl, '&name=Eye'));
    await until('watcher is let in', async () => (await phase(eye)) === 'in', 90000);
    await until('watcher sees Ann', () => sees(eye, 'Ann'), 60000);
    await until('Ann sees the watching count', async () => /1 watching/.test(await text(ann, '.topbar')), 15000);
    if (await sees(ann, 'Eye', false)) throw new Error('Ann shows a tile for the watcher');
  });

  await check('the GM removes a player from the session; their link stays out until the next session', async () => {
    await click(gm, '.table .switch button:nth-child(1)').catch(() => showTable());
    const tile = await gm.evaluateHandle(() => [...document.querySelectorAll('.tile')].find((t) => t.querySelector('.nameplate')?.textContent.includes('Ann')));
    await tile.evaluate((t) => t.querySelector('.tile-menu').click());
    await tile.evaluate((t) => [...t.querySelectorAll('.popover .item')].find((b) => b.textContent.includes('Remove from session')).click());
    await tile.evaluate((t) => t.querySelector('[data-act=remove]').click());
    const ms = await until('Ann sees she was removed', async () => (await left(ann)) === 'removed', 10000);
    await until('Ann is gone for the GM', async () => !(await sees(gm, 'Ann', false)), 10000);
    await ann.reload();
    await until('Ann is refused when she comes back', async () => (await left(ann)) === 'removed', 60000);
    return ms + ' ms';
  });

  await check('End session closes the table for everyone and drops "this session" guest links', async () => {
    await click(gm, '[data-act=end]');
    await click(gm, '[data-act=end-yes]');
    const ms = await until('Bob sees the session ended', async () => (await left(bob2)) === 'ended', 10000);
    await until('guest sees the session ended', async () => (await left(gus)) === 'ended', 10000);
    await until('GM is back on Game settings', () => has(gm, '[data-section=players]'), 10000);
    await until('guest links are gone', async () => (await gm.$$('[data-guest]')).length === 0, 5000);
    return ms + ' ms';
  });

  await check('after a reload the game, its players and "last seen" are still there', async () => {
    await gm.reload();
    await until('game is back', async () => (await text(gm, '[data-act=picker]')).includes(GAME), 15000);
    if ((await playerLinkOf('Bob')) !== bobLink) throw new Error("Bob's link changed");
    const st = await text(gm, '[data-player="Ann"] .status');
    if (!st.includes('last seen')) throw new Error('Ann status: ' + st);
  });

  await check('Remove game asks for the name first, then the game is gone and stays gone', async () => {
    await click(gm, '[data-act=remove-game]');
    await until('the question', () => has(gm, '[role=dialog]'));
    if (!(await gm.evaluate(() => document.querySelector('[data-act=remove-game-yes]').disabled))) throw new Error('Remove is enabled before the name is typed');
    await fill(gm, '[role=dialog] input', GAME);
    await click(gm, '[data-act=remove-game-yes]');
    await until('first-game form', () => has(gm, '[data-section=new-game]'), 10000);
    await gm.reload();
    await until('still no game', () => has(gm, '[data-section=new-game]'), 15000);
    if (await has(gm, '[data-act=picker]')) throw new Error('the game is back after a reload');
  });
} catch (e) {
  console.log('STOPPED: ' + e.message);
} finally {
  if (errors.length) console.log('page errors:\n  ' + [...new Set(errors)].join('\n  '));
  await browser.close();
}

const TOTAL = 15;
console.log(`\n${outcome.filter(Boolean).length} of ${TOTAL} passed`);
process.exit(outcome.length === TOTAL && outcome.every(Boolean) ? 0 : 1);
