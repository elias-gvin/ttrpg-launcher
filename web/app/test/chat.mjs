// Automated check of M3: the chat, dice rolls and the session log.
// Needs the built site on http://127.0.0.1:5173 (npm run build && npm run preview)
// and a Chromium or Chrome on this machine.
//
//   node test/chat.mjs
//   CHROME=/path/to/chromium node test/chat.mjs
//   node test/chat.mjs --show        with visible windows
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

// A 1x1 JPEG, standing in for a picture someone chose.
const PICTURE = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';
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
async function open(label, url, own = true, prefs = null, tab = null) {
  const ctx = own ? await browser.createBrowserContext() : browser.defaultBrowserContext();
  if (own) contexts.push(ctx);
  const page = await ctx.newPage();
  // What this "person" chose earlier in their browser, for example a picture.
  if (prefs) await page.evaluateOnNewDocument((p) => localStorage.setItem('table.prefs.v1', JSON.stringify(p)), prefs);
  // What a guest chose earlier in this tab: a shared link keeps it only in sessionStorage.
  if (tab) await page.evaluateOnNewDocument((t) => {
    const h = new URLSearchParams(location.hash.slice(1));
    if (!h.get('guest')) return;
    const key = `table.guest.${h.get('room')}.${h.get('guest')}`;
    sessionStorage.setItem(key, JSON.stringify({ ...JSON.parse(sessionStorage.getItem(key) ?? '{}'), ...t }));
  }, tab);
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
const showSettings = () => click(gm, '[data-act=open-settings]');
const disabled = (page, sel) => page.evaluate((s) => !!document.querySelector(s)?.disabled, sel);
const showTable = () => click(gm, '[data-act=start-session]');

const say = async (page, textToSend, to = '') => {
  if ((await attr(page, '[data-act=chat-toggle]', 'aria-pressed')) !== 'true') await click(page, '[data-act=chat-toggle]');
  await until('the chat input', () => has(page, '[data-chat-input]:not([disabled])'), 15000);
  await page.evaluate((name) => {
    const sel = document.querySelector('[data-chat-to]');
    const opt = [...sel.options].find((o) => (name ? o.textContent.includes(name) : o.value === ''));
    if (!opt) throw new Error('nobody called ' + name + ' in the To list');
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(sel, opt.value);
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  }, to);
  await fill(page, '[data-chat-input]', textToSend);
  await submit(page, '[data-chat-input]');
};
/** The chat as a page shows it: kind, sender, text and the total of a roll. */
const chat = (page) => page.evaluate(() =>
  [...document.querySelectorAll('[data-chat-item]')].map((e) => ({
    kind: e.dataset.chatItem, from: e.dataset.from ?? '', total: e.dataset.total ?? null, text: e.textContent,
    isPrivate: e.classList.contains('private'),
  })));
const shows = async (page, part) => (await chat(page)).some((m) => m.text.includes(part));
const logText = () => gm.evaluate(async () => {
  const root = await navigator.storage.getDirectory();
  let out = '';
  async function walk(dir) {
    for await (const [name, h] of dir) {
      if (h.kind === 'directory') await walk(h);
      else if (name.endsWith('.jsonl')) out += await (await h.getFile()).text();
    }
  }
  await walk(root);
  return out;
});

let gm, ann, bob, eye, gus;
let guestUrl, watchUrl;
try {
  gm = await open('gm', `${BASE}#store=test&fake=1&auto=1`, false);

  await check('a table with the GM, two players and a spectator; everyone has the chat', async () => {
    await until('the new game form', () => has(gm, '[data-section=new-game] input'));
    await fill(gm, '[data-section=new-game] input', GAME);
    await submit(gm, '[data-section=new-game] input');
    await until('the game page', async () => (await text(gm, '[data-act=picker]')).includes(GAME));
    if (!await gm.evaluate(() => document.querySelector('[data-game-show-private]').checked)) throw new Error('GM visibility should start on');
    await click(gm, '[data-game-show-private]');
    for (const name of ['Ann', 'Bob']) {
      await fill(gm, '[data-section=players] form input', name);
      await submit(gm, '[data-section=players] form input');
      await until(name + ' in the list', () => has(gm, `[data-player="${name}"]`));
    }
    const annLink = await playerLinkOf('Ann');
    const bobLink = await playerLinkOf('Bob');
    guestUrl = await attr(gm, '[data-guest=guest] [data-link]', 'data-link');
    watchUrl = await attr(gm, '[data-guest=watch] [data-link]', 'data-link');
    await showTable();
    await until('the GM at the table', async () => (await phase(gm)) === 'in', 30000);
    ann = await open('ann', test(annLink));
    bob = await open('bob', test(bobLink));
    eye = await open('eye', test(watchUrl, '&name=Eye'));
    for (const p of [ann, bob, eye]) await until('a page is let in', async () => (await phase(p)) === 'in');
    for (const p of [gm, ann, bob, eye]) await until('the chat panel', () => has(p, '[data-chat]'), 10000);
    await until('Ann can write', () => has(ann, '[data-chat-input]:not([disabled])'), 15000);
  }, { needed: true });

  await check('a message to everyone reaches the GM, the other player and the spectator, under the right name', async () => {
    await say(ann, 'hello table');
    for (const p of [gm, bob, eye, ann]) await until('the message', () => shows(p, 'hello table'), 10000);
    const m = (await chat(bob)).find((x) => x.text.includes('hello table'));
    if (m.from !== 'Ann') throw new Error('shown as from ' + m.from);
  });

  await check('a private message is seen by its two people only; not by the GM, not by the spectator', async () => {
    await say(ann, 'psst bob', 'Bob');
    await until('Bob gets it', () => shows(bob, 'psst bob'), 10000);
    const m = (await chat(bob)).find((x) => x.text.includes('psst bob'));
    if (!m.isPrivate || !m.text.includes('to you')) throw new Error('not marked as private for Bob');
    await say(ann, 'after the secret');
    for (const p of [gm, eye]) {
      await until('the next message', () => shows(p, 'after the secret'), 10000);
      if (await shows(p, 'psst bob')) throw new Error('a page that should not see it shows the private message');
    }
  });

  await check('an open roll shows the same dice and total to everyone', async () => {
    await say(bob, '/r 2d6+1');
    const total = async (p) => (await chat(p)).find((x) => x.kind === 'roll' && x.from === 'Bob')?.total ?? null;
    for (const p of [gm, ann, bob, eye]) await until('the roll', async () => (await total(p)) !== null, 15000);
    const all = await Promise.all([gm, ann, bob, eye].map(total));
    if (new Set(all).size !== 1) throw new Error('totals differ: ' + all.join(', '));
    const n = Number(all[0]);
    if (!(n >= 3 && n <= 13)) throw new Error('2d6+1 gave ' + all[0]);
    return 'rolled ' + all[0];
  });

  await check('a blind roll: only the GM sees the result, until the GM reveals it', async () => {
    await fill(ann, '[data-chat-input]', '/br d20');
    await until('the blind roll label', () => has(ann, '[data-chat-blind]'), 5000);
    if (!(await ann.evaluate(() => document.querySelector('[data-chat-to]').closest('label').hidden))) throw new Error('the To chooser is shown for a blind roll');
    await say(ann, '/br d20');
    await until('the GM sees the result', async () => (await chat(gm)).some((x) => x.kind === 'roll' && x.from === 'Ann' && x.total !== null), 15000);
    for (const p of [ann, bob, eye]) {
      await until('the others see a blind roll', async () => (await chat(p)).some((x) => x.kind === 'blind' && x.from === 'Ann'), 10000);
      if ((await chat(p)).some((x) => x.kind === 'roll' && x.from === 'Ann')) throw new Error('a result is shown where it should be hidden');
    }
    const total = (await chat(gm)).find((x) => x.kind === 'roll' && x.from === 'Ann').total;
    await click(gm, '[data-act=reveal]');
    for (const p of [ann, bob, eye]) {
      await until('the revealed result', async () => (await chat(p)).some((x) => x.kind === 'roll' && x.from === 'Ann' && x.total === total), 10000);
    }
  });

  await check("the GM's secret roll shows the others neither dice nor result", async () => {
    await say(gm, '/br d20+7');
    await until('the notice', async () => (await chat(bob)).some((x) => x.kind === 'blind' && x.text.includes('rolled in secret')), 10000);
    const m = (await chat(bob)).find((x) => x.kind === 'blind' && x.text.includes('rolled in secret'));
    if (m.text.includes('d20')) throw new Error('the dice are shown');
  });

  await check('dice that cannot be read are told to the sender only', async () => {
    await say(bob, '/r 2d6+');
    await until('the note', async () => (await chat(bob)).some((x) => x.kind === 'error'), 10000);
    await sleep(800);
    if ((await chat(ann)).some((x) => x.kind === 'error')) throw new Error('someone else got the note');
  });

  await check('the spectator reads the chat and has nothing to write with', async () => {
    if (await has(eye, '[data-chat-input]')) throw new Error('the spectator has an input');
    if (!(await text(eye, '.chat-foot')).includes('Spectators')) throw new Error('the spectator is not told');
  });

  await check('with the chat closed, a new message shows a count on the chat button', async () => {
    await click(bob, '[data-act=chat-toggle]');
    await until('chat closed', async () => !(await has(bob, '[data-chat]')));
    await say(ann, 'are you there');
    await until('the count', () => has(bob, '[data-unread="1"]'), 10000);
    await click(bob, '[data-act=chat-toggle]');
    await until('chat open, count gone', async () => (await has(bob, '[data-chat]')) && !(await has(bob, '[data-unread]')));
  });

  await check('a guest who joins late gets the chat so far, without the private messages', async () => {
    gus = await open('gus', test(guestUrl, '&name=Gus'));
    await until('Gus is let in', async () => (await phase(gus)) === 'in');
    await until('the history', () => shows(gus, 'hello table'), 15000);
    if (await shows(gus, 'psst bob')) throw new Error('the guest got a private message');
    if (!(await chat(gus)).some((x) => x.kind === 'roll' && x.from === 'Bob')) throw new Error('the roll is missing from the history');
  });

  await check('everything is in the session log in the storage folder, the private message too', async () => {
    await sleep(800);
    const lines = (await logText()).split('\n').filter(Boolean).map((l) => JSON.parse(l));
    const types = new Set(lines.map((l) => l.type));
    for (const t of ['start', 'join', 'chat', 'reveal']) if (!types.has(t)) throw new Error('no "' + t + '" line in the log');
    const texts = lines.filter((l) => l.type === 'chat').map((l) => l.item.text ?? '');
    if (!texts.includes('psst bob')) throw new Error('the private message is not in the log');
    if (!lines.every((l) => typeof l.at === 'string')) throw new Error('a line has no time');
    return lines.length + ' lines';
  });

  await check('a roll never follows "To": the input says who sees it, and everyone does', async () => {
    await say(ann, 'to bob only', 'Bob');
    await fill(ann, '[data-chat-input]', '/r 1d6');
    await until('the line that says where the roll goes', () => has(ann, '[data-chat-open-roll]'), 5000);
    if (!(await ann.evaluate(() => document.querySelector('[data-chat-to]').closest('label').hidden))) throw new Error('the To chooser is shown for a roll');
    const before = async (p) => (await chat(p)).filter((x) => x.kind === 'roll' && x.from === 'Ann' && x.text.includes('1d6')).length;
    const had = await before(eye);
    // "To" still says Bob from the message before; the roll must go to everyone anyway.
    await submit(ann, '[data-chat-input]');
    for (const p of [gm, bob, eye]) await until('everyone sees the roll', async () => (await before(p)) === had + 1, 10000);
    if ((await chat(bob)).find((x) => x.kind === 'roll' && x.text.includes('1d6')).isPrivate) throw new Error('the roll is marked private');
    await fill(ann, '[data-chat-input]', '');
    if ((await ann.evaluate(() => document.querySelector('[data-chat-to]').value)) === '') throw new Error('the choice in "To" was lost');
  });

  await check('a picture: preview for everyone, full size on a click; a private one stays between two people; kept as a file', async () => {
    const paste = (page) => page.evaluate(async () => {
      const c = document.createElement('canvas');
      c.width = 2000; c.height = 1200;
      const x = c.getContext('2d');
      x.fillStyle = '#246'; x.fillRect(0, 0, 2000, 1200);
      x.fillStyle = '#fff'; x.font = '120px sans-serif'; x.fillText('map ' + Math.random(), 100, 600);
      const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
      const dt = new DataTransfer();
      dt.items.add(new File([blob], 'map.png', { type: 'image/png' }));
      document.querySelector('[data-chat-input]').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    });
    const pictures = async (p) => (await chat(p)).filter((x) => x.kind === 'image').length;
    if (!(await has(ann, '[data-act=chat-attach]'))) throw new Error('no paperclip button');
    if (await has(eye, '[data-act=chat-attach]')) throw new Error('a spectator has the paperclip');
    // To everyone.
    await say(ann, 'a map is coming');
    await paste(ann);
    await click(ann, '[data-act=chat-send]');
    for (const p of [gm, ann, bob, eye]) await until('the picture message', async () => (await pictures(p)) === 1, 20000);
    // Bob opens it: the full picture comes from the GM's page.
    await click(bob, '[data-act=chat-img]');
    const ms = await until('the full picture', () => bob.evaluate(() => {
      const el = document.querySelector('[data-lightbox]');
      const img = el?.querySelector('img');
      return el?.dataset.lightbox === 'ready' && img.naturalWidth === 1600;
    }), 20000);
    await click(bob, '[data-act=lightbox-close]');
    // Private, Ann to Bob.
    await say(ann, 'and one for you', 'Bob');
    await paste(ann);
    await click(ann, '[data-act=chat-send]');
    await until('Bob gets the private picture', async () => (await pictures(bob)) === 2, 20000);
    await sleep(1000);
    for (const p of [gm, eye]) if ((await pictures(p)) !== 1) throw new Error('a private picture was shown to someone else');
    // Both are files in the game's folder.
    const files = await gm.evaluate(async () => {
      const out = [];
      async function walk(d, pre) { for await (const [n, h] of d) { if (h.kind === 'directory') await walk(h, pre + n + '/'); else out.push(pre + n); } }
      await walk(await navigator.storage.getDirectory(), '');
      return out.filter((f) => f.includes('/media/'));
    });
    if (files.length !== 2) throw new Error('media files: ' + files.join(', '));
    return `full picture in ${ms} ms`;
  });

  await check('links open in a new tab; any other file is a chip that is only downloaded, kept as a file (N4)', async () => {
    await say(ann, 'rules at https://example.org/rules.');
    await until('Bob sees the link', () => has(bob, '[data-chat-link]'), 10000);
    const link = await bob.evaluate(() => { const a = document.querySelector('[data-chat-link]'); return { href: a.getAttribute('href'), target: a.target, rel: a.rel, text: a.textContent }; });
    if (link.href !== 'https://example.org/rules' || link.text !== 'https://example.org/rules' || link.target !== '_blank' || !/noopener/.test(link.rel) || !/noreferrer/.test(link.rel) || !/nofollow/.test(link.rel)) throw new Error('link: ' + JSON.stringify(link));
    // Ann drops a text file on the chat panel.
    const content = 'notes ' + Math.random();
    await ann.evaluate((c) => {
      const dt = new DataTransfer();
      dt.items.add(new File([c], 'session notes.txt', { type: 'text/plain' }));
      const panel = document.querySelector('.chat');
      for (const t of ['dragenter', 'dragover', 'drop']) panel.dispatchEvent(new DragEvent(t, { dataTransfer: dt, bubbles: true, cancelable: true }));
    }, content);
    await click(ann, '[data-act=chat-send]');
    const files = async (p) => (await chat(p)).filter((x) => x.kind === 'file');
    for (const p of [gm, ann, bob, eye]) await until('the file chip', async () => (await files(p)).length === 1, 20000);
    const chip = (await files(bob))[0].text;
    if (!chip.includes('session notes.txt') || !/\d+ B/.test(chip)) throw new Error('chip: ' + chip);
    if (await bob.evaluate(() => !!document.querySelector('[data-chat-item=file] iframe, [data-chat-item=file] img, [data-chat-item=file] object'))) throw new Error('the file is shown inside the page');
    // Bob downloads it: catch the download the page starts and read what it holds.
    await bob.evaluate(() => {
      window.__downloads = [];
      const orig = HTMLAnchorElement.prototype.click;
      HTMLAnchorElement.prototype.click = function () {
        if (this.download) { const a = this; void fetch(a.href).then((r) => r.text()).then((t) => window.__downloads.push({ name: a.download, text: t })); return; }
        return orig.call(this);
      };
    });
    await click(bob, '[data-act=chat-file]');
    const ms = await until('the download', () => bob.evaluate(() => window.__downloads.length > 0), 20000);
    const got = await bob.evaluate(() => window.__downloads[0]);
    if (got.name !== 'session notes.txt' || got.text !== content) throw new Error('download: ' + JSON.stringify(got));
    // Kept in the game's folder as media/<id>.txt.bin (never runnable by a double-click), and named in the log.
    const media = await gm.evaluate(async () => {
      const out = [];
      async function walk(d, pre) { for await (const [n, h] of d) { if (h.kind === 'directory') await walk(h, pre + n + '/'); else out.push(pre + n); } }
      await walk(await navigator.storage.getDirectory(), '');
      return out.filter((f) => f.includes('/media/') && f.endsWith('.txt.bin'));
    });
    if (media.length !== 1) throw new Error('media files: ' + media.join(', '));
    if (!(await logText()).includes('"name":"session notes.txt"')) throw new Error('the file is not in the log');
    // The GM downloads it too: read back from the folder, not from memory.
    await gm.evaluate(() => {
      window.__downloads = [];
      const orig = HTMLAnchorElement.prototype.click;
      HTMLAnchorElement.prototype.click = function () {
        if (this.download) { const a = this; void fetch(a.href).then((r) => r.text()).then((t) => window.__downloads.push({ name: a.download, text: t })); return; }
        return orig.call(this);
      };
    });
    await click(gm, '[data-act=chat-file]');
    await until('the GM\'s download', () => gm.evaluate(() => window.__downloads.length > 0), 20000);
    if ((await gm.evaluate(() => window.__downloads[0].text)) !== content) throw new Error('the GM\'s download differs');
    // A pasted file that is not a picture waits for a yes (review of N4).
    const pasteFile = () => ann.evaluate(() => {
      const dt = new DataTransfer();
      dt.items.add(new File(['x'.repeat(50)], 'pasted.txt', { type: 'text/plain' }));
      document.querySelector('[data-chat-input]').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    });
    await pasteFile();
    await until('the question', () => has(ann, '[data-chat-paste]'), 5000);
    if (!(await text(ann, '[data-chat-paste]')).includes('pasted.txt')) throw new Error('question: ' + await text(ann, '[data-chat-paste]'));
    await click(ann, '[data-act=chat-paste-cancel]');
    await sleep(1000);
    if ((await files(gm)).length !== 1 || await has(ann, '[data-chat-paste]')) throw new Error('a cancelled paste was sent');
    await pasteFile();
    await until('the question again', () => has(ann, '[data-chat-paste]'), 5000);
    await click(ann, '[data-act=chat-send]');
    await until('the pasted file', async () => (await files(bob)).length === 2, 20000);
    // An address with a user name in it is not a link: it leads somewhere else than it reads.
    await say(ann, 'login at https://example.org@example.com/x');
    await until('Bob sees it', () => shows(bob, 'login at'), 10000);
    if (await bob.evaluate(() => [...document.querySelectorAll('[data-chat-link]')].some((a) => a.textContent.includes('@')))) throw new Error('a link with a user name');
    return `downloaded in ${ms} ms`;
  });

  await check('"Show me private messages": direct message participants are told; the GM sees new messages between players, marked, and not older ones (N9)', async () => {
    const notice = (p) => has(p, '[data-chat-gm-reads]');
    for (const p of [gm, ann, bob, eye]) if (await notice(p)) throw new Error('a notice before the switch is on');
    await showSettings();
    await until('the switch', () => has(gm, '[data-game-show-private]'), 10000);
    if (await gm.evaluate(() => document.querySelector('[data-game-show-private]').checked)) throw new Error('on by default');
    await click(gm, '[data-game-show-private]');
    await click(gm, '[data-act=go-table]');
    for (const p of [gm, ann, bob]) {
      if ((await attr(p, '[data-act=chat-toggle]', 'aria-pressed')) !== 'true') await click(p, '[data-act=chat-toggle]');
      await until('the notice in every chat', () => notice(p), 10000);
    }
    if (await notice(eye)) throw new Error('irrelevant direct message notice in spectator chat');
    if (!(await text(ann, '[data-chat-gm-reads]')).includes('The GM sees direct messages in live chat')) throw new Error('notice: ' + await text(ann, '[data-chat-gm-reads]'));
    await say(ann, 'the GM may read this', 'Bob');
    await until('the GM sees it', () => shows(gm, 'the GM may read this'), 10000);
    const mark = await text(gm, '[data-private=overheard]');
    if (!mark.includes('Direct: Ann') || !mark.includes('Bob')) throw new Error('mark: ' + mark);
    if (await shows(gm, 'psst bob')) throw new Error('an older private message appeared on the GM page');
    await sleep(1000);
    if (await shows(eye, 'the GM may read this')) throw new Error('the spectator got a private message');
    // Off again: the notice goes, and new private messages are private again.
    await showSettings();
    await until('the switch again', () => has(gm, '[data-game-show-private]'), 10000);
    await click(gm, '[data-game-show-private]');
    await click(gm, '[data-act=go-table]');
    for (const p of [gm, ann, bob]) await until('the notice gone', async () => !(await notice(p)), 10000);
    await say(ann, 'private again', 'Bob');
    await until('Bob gets it', () => shows(bob, 'private again'), 10000);
    await sleep(1000);
    if (await shows(gm, 'private again')) throw new Error('the GM saw a private message with the switch off');
  });

  await check('reloading the GM page keeps the chat, for the GM and for the players', async () => {
    const before = (await chat(gm)).length;
    await gm.reload();
    await until('the GM back at the table', async () => (await phase(gm)) === 'in', 40000);
    await until('the chat is back', async () => (await chat(gm)).length >= before - 1 && (await shows(gm, 'hello table')), 15000);
    if (await shows(gm, 'psst bob')) throw new Error('the private message appeared on the GM page');
    for (const p of [ann, bob]) await until('a player is back in', async () => (await phase(p)) === 'in', 40000);
    await say(bob, 'still here');
    for (const p of [gm, ann]) await until('a new message after the reload', () => shows(p, 'still here'), 15000);
    if ((await chat(ann)).filter((x) => x.text.includes('hello table')).length !== 1) throw new Error('messages are doubled after the reload');
  });

  await check('"Save full game log" off: the next session writes nothing, and a reload of the GM page loses its chat (N3)', async () => {
    await showSettings();
    await until('the game log switch', () => has(gm, '[data-game-save-log]'), 10000);
    if (!(await gm.evaluate(() => document.querySelector('[data-game-save-log]').checked))) throw new Error('not ticked by default');
    await click(gm, '[data-game-save-log]');
    await until('the note that it counts from the next session', async () => /still being saved.*next session/.test(await text(gm, '[data-game-log-note]')), 5000);
    if (!/reload/.test(await text(gm, '[data-section=game-log]'))) throw new Error('the switch does not say a reload loses the chat');
    if (!/blind rolls/.test(await text(gm, '[data-section=game-log]'))) throw new Error('the switch does not say unrevealed blind rolls are lost on a reload');
    await click(gm, '[data-act=end-session]');
    await click(gm, '[data-act=end-session-yes]');
    await until('Start session again', () => has(gm, '[data-act=start-session]'), 15000);
    if (await has(gm, '[data-game-log-note]')) throw new Error('the note stayed after the session ended');
    await sleep(1000);
    const logBefore = await logText();
    await showTable();
    await until('GM at the table again', async () => (await phase(gm)) === 'in', 40000);
    await say(gm, 'not kept anywhere');
    await until('the GM sees it', () => shows(gm, 'not kept anywhere'), 10000);
    await sleep(1500);
    const logAfter = await logText();
    if (logAfter !== logBefore) throw new Error('something was written to the log: ' + logAfter.slice(logBefore.length, logBefore.length + 200));
    await gm.reload();
    await until('the GM back at the table', async () => (await phase(gm)) === 'in', 40000);
    await sleep(1500);
    if ((await chat(gm)).length) throw new Error('the chat came back after the reload without a log');
  });
} catch (e) {
  console.log('STOPPED: ' + e.message);
} finally {
  if (errors.length) console.log('page errors:\n  ' + [...new Set(errors)].join('\n  '));
  await browser.close();
}

const TOTAL = 17;
console.log(`\n${outcome.filter(Boolean).length} of ${TOTAL} passed`);
process.exit(outcome.length === TOTAL && outcome.every(Boolean) ? 0 : 1);
