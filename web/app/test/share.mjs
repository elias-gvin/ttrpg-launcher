// Automated check of M4: screen share, the layout and the settings panel.
// Needs the built site on http://127.0.0.1:5173 (npm run build && npm run preview)
// and a Chromium or Chrome on this machine.
//
//   node test/share.mjs
//   CHROME=/path/to/chromium node test/share.mjs
//   node test/share.mjs --show        with visible windows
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
/** The GM's "what the players see" menu (N10): Board, Share screen (start or stop) or Nothing. */
const showPick = async (act) => {
  await click(gm, '[data-act=show-menu]');
  await until('the menu', () => has(gm, '[data-menu=show]'), 3000);
  await click(gm, `[data-act=${act}]`);
};
const toggleShare = () => showPick('share');
const showing = () => attr(gm, '[data-act=show-menu]', 'data-showing');


const view = (page) => page.setViewport({ width: 1280, height: 760 });
/** The shared screen as a page shows it: big or as a tile, and whether its picture moves. */
const share = (page) => page.evaluate(() => {
  const el = document.querySelector('[data-share-view]');
  if (!el) return null;
  const v = el.querySelector('video');
  return { kind: el.dataset.shareView, playing: !!v && v.videoWidth > 0 && !v.paused, w: el.clientWidth, h: el.clientHeight };
});
const layoutOf = (page) => attr(page, '[data-layout]', 'data-layout');
/** Every face and the share lie fully inside the stage. */
const allInside = (page) => page.evaluate(() => {
  const box = document.querySelector('[data-layout]').getBoundingClientRect();
  const parts = [...document.querySelectorAll('[data-layout] .tile, [data-layout] .share')];
  const out = parts.filter((el) => {
    const r = el.getBoundingClientRect();
    return r.width < 40 || r.left < box.left - 1 || r.right > box.right + 1 || r.top < box.top - 1 || r.bottom > box.bottom + 1;
  });
  return { parts: parts.length, outside: out.length };
});
const openSettings = async (page) => {
  if ((await attr(page, '[data-act=settings-toggle]', 'aria-pressed')) !== 'true') await click(page, '[data-act=settings-toggle]');
  await until('the settings panel', () => has(page, '[data-settings]'), 5000);
};
const themeOf = (page) => page.evaluate(() => document.documentElement.dataset.theme);
// The app collects log lines for 300 ms before it writes them (store.ts log), so wait for that first.
const logText = () => sleep(800).then(() => gm.evaluate(async () => {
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
}));

let gm, ann, bob, eye, gus, rec;
let guestUrl, watchUrl;
try {
  gm = await open('gm', `${BASE}#store=test&fake=1&auto=1`, false);
  await view(gm);

  await check('a table with the GM, two players and a spectator', async () => {
    await until('the new game form', () => has(gm, '[data-section=new-game] input'));
    await fill(gm, '[data-section=new-game] input', GAME);
    await submit(gm, '[data-section=new-game] input');
    await until('the game page', async () => (await text(gm, '[data-act=picker]')).includes(GAME));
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
    for (const p of [ann, bob, eye]) await view(p);
    for (const p of [ann, bob, eye]) await until('a page is let in', async () => (await phase(p)) === 'in');
    await until('Ann sees the GM and Bob', async () => (await tiles(ann)).filter((t) => t.playing).length === 2, 30000);
  }, { needed: true });

  await check('without a share the faces are a grid that fits the space, also when the chat is dragged wide', async () => {
    if ((await layoutOf(ann)) !== 'grid') throw new Error('layout is ' + (await layoutOf(ann)));
    const a = await allInside(ann);
    if (a.parts !== 3 || a.outside) throw new Error(JSON.stringify(a));
    const before = await ann.evaluate(() => document.querySelector('.tile').clientWidth);
    const box = await (await ann.$('[data-act=chat-resize]')).boundingBox();
    await ann.bringToFront();
    await ann.mouse.move(box.x + 4, 300);
    await ann.mouse.down();
    await ann.mouse.move(box.x - 296, 300, { steps: 5 });
    await ann.mouse.up();
    await sleep(400);
    const b = await allInside(ann);
    const after = await ann.evaluate(() => document.querySelector('.tile').clientWidth);
    if (b.outside) throw new Error('a face is cut off after widening the chat');
    if (!(after < before)) throw new Error(`tiles did not shrink: ${before} -> ${after}`);
    await ann.evaluate(() => document.querySelector('[data-act=chat-resize]').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })));
    return `tile ${before}px -> ${after}px`;
  });

  await check('only the GM has the share button', async () => {
    if (!(await has(gm, '[data-act=show-menu]'))) throw new Error('the GM has no share button');
    for (const p of [ann, eye]) if ((await has(p, '[data-act=show-menu]')) || (await has(p, '[data-act=share]'))) throw new Error('someone else has a share button');
  });

  await check('the GM shares: players and the spectator see the screen big, with the faces beside it', async () => {
    await toggleShare();
    await until('the GM sees their own share', async () => (await share(gm))?.playing, 20000);
    let ms = 0;
    for (const p of [ann, bob, eye]) ms = Math.max(ms, await until('the share arrives', async () => (await share(p))?.playing, 30000));
    for (const p of [ann, bob, eye]) {
      const s = await share(p);
      if (s.kind !== 'big') throw new Error('the share is shown as ' + s.kind);
      // Auto puts the faces at the side or on top, whichever leaves the share larger here.
      if (!['side', 'top'].includes(await layoutOf(p))) throw new Error('layout is ' + (await layoutOf(p)));
      const inside = await allInside(p);
      if (inside.outside) throw new Error('something is cut off: ' + JSON.stringify(inside));
      if (s.w < 700) throw new Error('the share is small: ' + s.w + 'px');
    }
    if ((await showing()) !== 'screen') throw new Error('the button does not show that sharing is on');
    return `within ${ms} ms`;
  }, { needed: true });

  await check('faces stay live and visible during the share', async () => {
    const t = await tiles(ann);
    if (t.filter((x) => x.playing).length !== 2) throw new Error(JSON.stringify(t));
  });

  await check('someone who joins during the share gets it at once', async () => {
    gus = await open('gus', test(guestUrl, '&name=Gus'));
    await view(gus);
    await until('Gus is let in', async () => (await phase(gus)) === 'in');
    const ms = await until('Gus sees the share', async () => (await share(gus))?.playing, 30000);
    return `within ${ms} ms`;
  });

  await check('layout setting: faces on top, at the side, or the share as one tile; kept after a reload', async () => {
    const bobBefore = await layoutOf(bob);
    await openSettings(ann);
    await click(ann, '[data-layout-pick=top]');
    await until('faces on top', async () => (await layoutOf(ann)) === 'top', 5000);
    const s = await ann.evaluate(() => {
      const f = document.querySelector('.faces').getBoundingClientRect();
      const sh = document.querySelector('[data-share-view]').getBoundingClientRect();
      return f.bottom <= sh.top + 1;
    });
    if (!s) throw new Error('the faces are not above the share');
    if ((await allInside(ann)).outside) throw new Error('cut off in "top"');
    await click(ann, '[data-layout-pick=grid]');
    await until('the share as a tile', async () => (await share(ann))?.kind === 'tile', 5000);
    await until('the tile plays', async () => (await share(ann))?.playing, 10000);
    if ((await allInside(ann)).outside) throw new Error('cut off in "grid"');
    // 2026-12-19: the share takes a double cell, twice a face each way.
    const cells = await ann.evaluate(() => {
      const s = document.querySelector('[data-share-view=tile]').getBoundingClientRect();
      const f = document.querySelector('.faces > .tile:not(.share)').getBoundingClientRect();
      return { sw: s.width, sh: s.height, fw: f.width, fh: f.height };
    });
    if (Math.abs(cells.sw - (2 * cells.fw + 10)) > 2 || Math.abs(cells.sh - (2 * cells.fh + 10)) > 2) throw new Error('the share is not a double cell: ' + JSON.stringify(cells));
    await ann.reload();
    await until('Ann is back', async () => (await phase(ann)) === 'in', 40000);
    await until('still the grid', async () => (await share(ann))?.kind === 'tile' && (await share(ann))?.playing, 30000);
    await openSettings(ann);
    await click(ann, '[data-layout-pick=auto]');
    await until('auto again', async () => (await share(ann))?.kind === 'big', 5000);
    // Bob's page was not touched by Ann's choice.
    if ((await layoutOf(bob)) !== bobBefore) throw new Error("Ann's choice changed Bob's layout");
  });

  await check('the GM stops sharing: the screen goes away for everyone and the grid is back', async () => {
    await toggleShare();
    let ms = 0;
    for (const p of [gm, ann, bob, eye, gus]) ms = Math.max(ms, await until('the share is gone', async () => (await share(p)) === null, 15000));
    for (const p of [ann, eye]) if ((await layoutOf(p)) !== 'grid') throw new Error('layout is ' + (await layoutOf(p)));
    const log = await logText();
    const lines = log.split('\n').filter((l) => l.includes('"type":"share"'));
    if (lines.length !== 2) throw new Error('share lines in the log: ' + lines.length);
    return `within ${ms} ms`;
  });

  await check('a second share works after the first', async () => {
    await toggleShare();
    for (const p of [ann, eye]) await until('the share arrives again', async () => (await share(p))?.playing, 30000);
    await toggleShare();
    for (const p of [ann, eye]) await until('gone again', async () => (await share(p)) === null, 15000);
  });

  await check('"Speaker big": one other person big, the rest in a strip, never yourself; with a share, screen and speaker the same size (N6)', async () => {
    const bigOf = (page) => page.evaluate(() => {
      const t = document.querySelector('[data-slot=big] .tile');
      return t ? { me: !!t.dataset.me, peer: t.dataset.peer, name: t.querySelector('.nameplate')?.textContent ?? '' } : null;
    });
    for (const p of [ann, gm]) {
      await openSettings(p);
      await click(p, '[data-layout-pick=speaker]');
      await until('a speaker layout', async () => (await attr(p, '[data-layout]', 'data-speaker')) === '1', 5000);
      if (!['side', 'top'].includes(await layoutOf(p))) throw new Error('layout is ' + (await layoutOf(p)));
      const big = await bigOf(p);
      if (!big || big.me) throw new Error('big: ' + JSON.stringify(big));
      const inside = await allInside(p);
      if (inside.outside) throw new Error('something is cut off: ' + JSON.stringify(inside));
    }
    // Who is big depends on who spoke (the fake microphones beep), so only reported: at the
    // start a player's page shows the GM big, until someone else talks for 1.5 s.
    const annBig = await bigOf(ann);
    // The faces keep playing in their new places.
    await until('faces play in the speaker layout', async () => (await tiles(ann)).every((x) => x.playing), 15000);
    // A share: the screen and the speaker in two boxes of one size (GM, 2026-12-19).
    await toggleShare();
    await until('the share big on Ann\'s page', async () => (await share(ann))?.kind === 'big' && (await share(ann))?.playing, 30000);
    if (!(await attr(ann, '[data-layout]', 'data-pair')) || (await attr(ann, '[data-layout]', 'data-speaker')) !== '1') throw new Error('no screen-and-speaker pair during the share');
    const pairBoxes = await ann.evaluate(() => ['[data-share-view]', '[data-slot=big]'].map((s) => { const b = document.querySelector(s).getBoundingClientRect(); return [Math.round(b.width), Math.round(b.height)]; }));
    if (Math.abs(pairBoxes[0][0] - pairBoxes[1][0]) > 2 || Math.abs(pairBoxes[0][1] - pairBoxes[1][1]) > 2) throw new Error('the two boxes differ: ' + JSON.stringify(pairBoxes));
    if (!(await bigOf(ann)) || (await bigOf(ann)).me) throw new Error('big during the share: ' + JSON.stringify(await bigOf(ann)));
    if ((await allInside(ann)).outside) throw new Error('cut off during the share');
    await toggleShare();
    await until('the share gone', async () => (await share(ann)) === null, 15000);
    await until('the speaker big again', async () => (await attr(ann, '[data-layout]', 'data-speaker')) === '1', 5000);
    for (const p of [ann, gm]) {
      await openSettings(p);
      await click(p, '[data-layout-pick=auto]');
    }
    await until('the grid again', async () => (await layoutOf(ann)) === 'grid', 5000);
    return `Ann sees ${annBig.name} big`;
  });

  await check('settings panel: the same groups for a player and the GM; a spectator gets sound, layout and look only', async () => {
    const sections = (page) => page.evaluate(() => [...document.querySelectorAll('[data-set]')].map((e) => e.dataset.set).join(','));
    for (const p of [ann, gm]) {
      await openSettings(p);
      const s = await sections(p);
      if (s !== 'you,mic,cam,sound,layout,look') throw new Error('sections: ' + s);
    }
    await openSettings(eye);
    const s = await sections(eye);
    if (s !== 'sound,layout,look') throw new Error('spectator sections: ' + s);
    // One panel at a time: the chat icon swaps the panel, the lit icon closes it.
    await click(ann, '[data-act=chat-toggle]');
    if (!(await has(ann, '[data-chat]')) || (await has(ann, '[data-settings]'))) throw new Error('the chat did not replace the settings');
    await click(ann, '[data-act=chat-toggle]');
    if ((await has(ann, '[data-chat]')) || (await has(ann, '[data-settings]'))) throw new Error('the panel did not close');
  });

  await check('a player changes their name in Settings: nobody sees it before Save, everyone after, and it is kept', async () => {
    await openSettings(ann);
    await fill(ann, '[data-set-name]', 'Annika');
    await ann.evaluate(() => document.querySelector('[data-set-name]').dispatchEvent(new FocusEvent('focusout', { bubbles: true })));
    await until('the "not saved" mark on the typed name', () => has(ann, '[data-set=you] [data-profile-unsaved]'), 3000);
    await sleep(1500);
    if (await sees(gm, 'Annika', false)) throw new Error('the GM sees the name before Save');
    // Leaving the panel keeps the draft with its mark.
    await click(ann, '[data-act=settings-toggle]');
    await openSettings(ann);
    await until('the draft is kept when the panel closes', async () => (await ann.evaluate(() => document.querySelector('[data-set-name]')?.value)) === 'Annika' && (await has(ann, '[data-set=you] [data-profile-unsaved]')), 3000);
    await click(ann, '[data-set=you] [data-act=profile-save]');
    await until('Save and the mark go away after saving', async () => !(await has(ann, '[data-set=you] [data-act=profile-save]')), 5000);
    for (const p of [gm, bob, eye]) await until('the new name on the tile', () => sees(p, 'Annika', false), 10000);
    await showSettings();
    await until('the new name in the player list', () => has(gm, '[data-player="Annika"]'), 10000);
    await click(gm, '[data-act=go-table]');
    await ann.reload();
    await until('Ann is back', async () => (await phase(ann)) === 'in', 40000);
    await until('still Annika', () => sees(bob, 'Annika', false), 20000);
  });

  await check('the GM changes their name in Settings: players see it, and Game settings shows the same', async () => {
    await openSettings(gm);
    await fill(gm, '[data-set-name]', 'Morgana');
    // Enter in the name field saves.
    await gm.evaluate(() => document.querySelector('[data-set-name]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
    for (const p of [ann, bob]) await until('the GM under the new name', () => sees(p, 'Morgana', false), 10000);
    await showSettings();
    await until('the name in Game settings', async () => (await gm.evaluate(() => document.querySelector('.gm-name')?.value)) === 'Morgana', 5000);
    await click(gm, '[data-act=go-table]');
  });

  await check('microphone: sensitivity by hand and voice cleanup switch without losing the sound', async () => {
    const hears = () => gm.evaluate(() => {
      const t = [...document.querySelectorAll('.tile:not([data-me])')].find((x) => x.querySelector('.nameplate')?.textContent.includes('Bob'));
      const a = t?.querySelector('video')?.srcObject?.getAudioTracks()[0];
      return !!a && a.readyState === 'live' && !a.muted;
    });
    await until('the GM hears Bob', hears, 15000);
    /** The loudest moment of Bob's sound on the GM's page over three seconds. */
    const loud = () => gm.evaluate(async () => {
      const t = [...document.querySelectorAll('.tile:not([data-me])')].find((x) => x.querySelector('.nameplate')?.textContent.includes('Bob'));
      const a = t?.querySelector('video')?.srcObject?.getAudioTracks()[0];
      if (!a) return 0;
      const ctx = new AudioContext();
      await ctx.resume().catch(() => undefined);
      const an = ctx.createAnalyser();
      an.fftSize = 2048;
      ctx.createMediaStreamSource(new MediaStream([a])).connect(an);
      const buf = new Float32Array(an.fftSize);
      let peak = 0;
      const end = Date.now() + 3000;
      while (Date.now() < end) {
        an.getFloatTimeDomainData(buf);
        for (const v of buf) peak = Math.max(peak, Math.abs(v));
        await new Promise((r) => setTimeout(r, 40));
      }
      await ctx.close();
      return peak;
    });
    const before = await loud();
    await openSettings(bob);
    await bob.bringToFront();
    await bob.select('[data-set-gate]', 'hand');
    await until('the threshold handle', () => has(bob, '.gate-mark'), 5000);
    await sleep(2500);
    if (await has(bob, '.banner.bad')) throw new Error('an error on Bob\'s page: ' + (await text(bob, '.banner.bad')));
    if (!(await hears())) throw new Error('the GM lost Bob\'s sound with the threshold on');
    // A live track is not enough (2026-12-17: the gate once sent silence): measure the sound itself.
    if (before > 0.004) {
      await fill(bob, '[data-set-gate-level]', '80');
      await sleep(1200);
      const shut = await loud();
      if (shut > before * 0.25) throw new Error(`threshold at the top, but Bob is still heard (${shut.toFixed(4)} against ${before.toFixed(4)})`);
      await fill(bob, '[data-set-gate-level]', '1');
      await sleep(800);
      const open = await loud();
      if (open < before * 0.4) throw new Error(`threshold at the bottom, but Bob is silent (${open.toFixed(4)} against ${before.toFixed(4)})`);
    } else {
      console.log(`      (the test microphone is too quiet to measure: ${before.toFixed(4)})`);
    }
    await bob.select('[data-set-gate]', 'auto');
    await sleep(1500);
    if (!(await hears())) throw new Error('the GM lost Bob\'s sound after going back to auto');
    if (before > 0.004) {
      const back = await loud();
      if (back < before * 0.4) throw new Error(`back on auto, but Bob is silent (${back.toFixed(4)} against ${before.toFixed(4)})`);
    }
    if (await has(bob, '.banner.bad')) throw new Error('an error on Bob\'s page: ' + (await text(bob, '.banner.bad')));
    if (!(await has(bob, '[data-set-cleanup]'))) throw new Error('no voice cleanup switch');
  });

  await check('theme: a person chooses their own; the GM can set one for everyone, which greys the choice out', async () => {
    await openSettings(ann);
    await click(ann, '[data-theme-pick=dark]');
    if ((await themeOf(ann)) !== 'dark') throw new Error('dark was not applied');
    await click(ann, '[data-theme-pick=light]');
    if ((await themeOf(ann)) !== 'light') throw new Error('light was not applied');
    await click(ann, '[data-theme-pick=dark]');
    await showSettings();
    // Game settings, version 12: one theme picker, and a checkbox that makes it speak for everyone.
    await click(gm, '[data-game-theme-all]');
    await until('the box is ticked', () => gm.evaluate(() => document.querySelector('[data-game-theme-all]').checked), 5000);
    if (!(await disabled(gm, '[data-card=look] [data-theme-pick=system]'))) throw new Error('System can be chosen for everyone');
    await click(gm, '[data-card=look] [data-theme-pick=light]');
    for (const p of [ann, bob, eye, gm]) await until('light for everyone', async () => (await themeOf(p)) === 'light', 10000);
    if (!(await disabled(ann, '[data-theme-pick=dark]'))) throw new Error('the player can still switch');
    if (!(await has(ann, '[data-theme-enforced]'))) throw new Error('no note that the GM set the theme');
    await click(gm, '[data-game-theme-all]');
    await until("Ann's own theme is back", async () => (await themeOf(ann)) === 'dark', 10000);
    if (await disabled(ann, '[data-theme-pick=dark]')) throw new Error('the switch stayed greyed out');
    await click(gm, '[data-act=go-table]');
  });

  await check('custom theme for everyone and a person\'s own accent; text stays readable (N7)', async () => {
    const look = (page) => page.evaluate(() => {
      const css = getComputedStyle(document.documentElement);
      const v = (n) => css.getPropertyValue(n).trim();
      const lum = (hex) => {
        const n = parseInt(hex.slice(1), 16);
        const [r, g, b] = [n >> 16 & 255, n >> 8 & 255, n & 255].map((x) => { const s = x / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const ratio = (a, b) => { const [h, l] = [lum(a), lum(b)].sort((x, y) => y - x); return (h + 0.05) / (l + 0.05); };
      return { mark: document.documentElement.dataset.themeCustom ?? '', theme: document.documentElement.dataset.theme, accent: v('--accent'), bg: v('--bg'), text: ratio(v('--text'), v('--bg')), dim: ratio(v('--dim'), v('--panel')) };
    });
    await openSettings(ann);
    await fill(ann, '[data-accent-pick]', '#ff00ff');
    await until('Ann\'s own accent', async () => (await look(ann)).mark === 'accent', 5000);
    await showSettings();
    await click(gm, '[data-game-theme-all]');
    await until('the box is ticked', () => gm.evaluate(() => document.querySelector('[data-game-theme-all]').checked), 5000);
    await click(gm, '[data-card=look] [data-theme-pick=light]');
    await until('light is chosen', async () => (await attr(gm, '[data-card=look] [data-theme-pick=light]', 'aria-checked')) === 'true', 5000);
    await fill(gm, '[data-card=look] [data-bg-pick]', '#000000');
    await fill(gm, '[data-card=look] [data-accent-pick]', '#ffff00');
    for (const p of [ann, bob, eye, gm]) {
      await until('the custom theme everywhere', async () => { const l = await look(p); return l.mark === 'custom' && l.theme === 'light' && l.accent !== '#ffff00'; }, 10000);
      const l = await look(p);
      if (l.text < 4.5 || l.dim < 4.5) throw new Error('text is hard to read: ' + JSON.stringify(l));
    }
    if (!(await disabled(ann, '[data-accent-pick]'))) throw new Error('Ann can still pick her accent');
    await click(gm, '[data-game-theme-all]');
    await until('Ann\'s own look is back', async () => { const l = await look(ann); return l.mark === 'accent' && l.theme === 'dark'; }, 10000);
    await click(ann, '[data-act=accent-reset]');
    await until('the theme\'s own accent', async () => (await look(ann)).mark === '', 5000);
    await click(gm, '[data-act=go-table]');
  });

  await check('appearance (2026-12-19): own font and background; the GM\'s theme fixes colours but not the font; one reset puts all back', async () => {
    const look = (page) => page.evaluate(() => {
      const root = document.documentElement;
      const css = getComputedStyle(root);
      return { mark: root.dataset.themeCustom ?? '', font: root.dataset.font, family: getComputedStyle(document.body).fontFamily, bg: css.getPropertyValue('--bg').trim(), theme: root.dataset.theme };
    });
    await openSettings(ann);
    await click(ann, '[data-theme-pick=dark]');
    const plain = await look(ann);
    await click(ann, '[data-font-pick=serif]');
    await until('serif on Ann\'s page', async () => { const l = await look(ann); return l.font === 'serif' && /serif/.test(l.family) && !/Inter/.test(l.family); }, 5000);
    await click(ann, '[data-bg-swatch=blue]');
    await until('Ann\'s own background', async () => { const l = await look(ann); return l.mark === 'background' && l.bg !== plain.bg; }, 5000);
    if ((await attr(ann, '[data-bg-swatch=blue]', 'aria-checked')) !== 'true') throw new Error('the picked background is not marked');
    await fill(ann, '[data-accent-pick]', '#00ffcc');
    await until('the own colour swatch is marked', async () => (await attr(ann, '[data-accent-pick]', 'aria-label')) && ann.evaluate(() => document.querySelector('[data-accent-pick]').closest('.own-pick').classList.contains('on')), 5000);
    // Words on the accent button read whatever is picked.
    const onAcc = await ann.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--on-accent').trim());
    if (onAcc !== '#000000') throw new Error('a light accent should carry black words, got ' + onAcc);
    // The GM sets a theme for everyone: Ann's colours go, her font stays.
    await showSettings();
    await click(gm, '[data-game-theme-all]');
    for (const p of [ann]) await until('the GM\'s theme on Ann\'s page', async () => { const l = await look(p); return l.mark === '' && l.font === 'serif'; }, 10000);
    for (const sel of ['[data-bg-swatch=blue]', '[data-accent-pick]', '[data-act=bg-reset]']) if (!(await disabled(ann, sel))) throw new Error(sel + ' is not greyed out');
    if (await disabled(ann, '[data-font-pick=mono]')) throw new Error('the font is greyed out under the GM\'s theme');
    // The GM's background for everyone reaches Ann and shows in her greyed row.
    await click(gm, '[data-card=look] [data-bg-swatch=plum]');
    await until('the GM\'s plum on Ann\'s page', async () => (await look(ann)).mark === 'custom', 10000);
    await until('Ann\'s greyed row shows plum', async () => (await attr(ann, '[data-bg-swatch=plum]', 'aria-checked')) === 'true', 5000);
    await click(gm, '[data-game-theme-all]');
    await until('Ann\'s own look is back', async () => { const l = await look(ann); return l.mark === 'background' && l.font === 'serif'; }, 10000);
    await click(ann, '[data-act=look-reset]');
    await until('all back to the theme\'s own', async () => { const l = await look(ann); return l.mark === '' && l.font === 'default' && l.bg === plain.bg; }, 5000);
    if (!(await disabled(ann, '[data-act=look-reset]'))) throw new Error('the reset is still offered with nothing to reset');
    await click(gm, '[data-act=go-table]');
  });

  await check('a recording link (OBS) joins by itself, shows the table without names, and nobody sees or counts it', async () => {
    await showSettings();
    await until('the recording section', () => has(gm, '[data-section=recording] [data-link]'), 5000);
    await fill(gm, '[data-rec-show]', 'all');
    await click(gm, '[data-rec-names]');
    const url = await attr(gm, '[data-section=recording] [data-link]', 'data-link');
    if (!/rec=1/.test(url) || !/names=0/.test(url)) throw new Error('not a recording link: ' + url);
    await click(gm, '[data-act=go-table]');
    rec = await open('rec', url);
    await view(rec);
    await until('the recording page is let in', async () => (await attr(rec, '.recorder', 'data-phase')) === 'in', 60000);
    // Gus joined during the share earlier, so the table is the GM, Ann, Bob and Gus.
    await until('it shows the GM, Ann, Bob and Gus', async () => (await tiles(rec)).filter((t) => t.playing).length === 4, 30000)
      .catch(async (e) => { throw new Error(e.message + ' ' + JSON.stringify(await tiles(rec))); });
    if (await rec.evaluate(() => document.querySelectorAll('button, input, select').length)) throw new Error('the recording page has controls');
    const plate = await rec.evaluate(() => { const n = document.querySelector('.recorder .nameplate'); return n ? getComputedStyle(n).display : 'none'; });
    if (plate !== 'none') throw new Error('names are shown');
    await sleep(3000);
    if (!/1 spectator/.test(await text(ann, '.topbar'))) throw new Error('the recording page is counted: ' + (await text(ann, '.topbar')));
    if (await sees(ann, 'Recording', false)) throw new Error('Ann shows a tile for the recording page');
  });

  await check('room video quality: Low caps what Bob sends to each viewer, the recording page still gets 2500 kbps', async () => {
    // Collect Bob's connections, then load his page again so the hook sees them from the start.
    await bob.evaluateOnNewDocument(() => {
      const Orig = window.RTCPeerConnection;
      window.__pcs = [];
      window.RTCPeerConnection = function (...a) { const pc = new Orig(...a); window.__pcs.push(pc); return pc; };
      window.RTCPeerConnection.prototype = Orig.prototype;
    });
    await bob.reload();
    await until('Bob is back', async () => (await phase(bob)) === 'in', 60000);
    await showSettings();
    await click(gm, '[data-quality-pick=low]');
    await click(gm, '[data-act=go-table]');
    const caps = () => bob.evaluate(() => window.__pcs.filter((pc) => pc.connectionState !== 'closed').flatMap((pc) => pc.getSenders())
      .filter((s) => s.track?.kind === 'video').map((s) => s.getParameters().encodings?.[0]?.maxBitrate ?? 0).sort((a, b) => a - b));
    // The GM, Ann, Gus, the spectator and the recording page view Bob's camera.
    await until('the caps are set', async () => {
      const c = await caps();
      return c.length >= 4 && c.filter((v) => v === 250000).length === c.length - 1 && c.at(-1) === 2500000;
    }, 20000).catch(async (e) => { throw new Error(e.message + ' ' + JSON.stringify(await caps())); });
    await showSettings();
    await click(gm, '[data-quality-pick=auto]');
    await click(gm, '[data-act=go-table]');
    // Auto: 2500 kbps shared by the viewers (the GM, Ann, Gus, the spectator), between 250 and 800.
    await until('back to auto', async () => {
      const c = await caps();
      const n = c.length - 1;
      const want = Math.round(Math.min(800, Math.max(250, 2500 / n))) * 1000;
      return n >= 3 && c.slice(0, n).every((v) => v === want) && c.at(-1) === 2500000;
    }, 20000)
      .catch(async (e) => { throw new Error(e.message + ' ' + JSON.stringify(await caps())); });
    await until('Ann still sees Bob', () => sees(ann, 'Bob'), 30000);

    // A "sound only" recording page asks for no video: Bob sends it sound and nothing else,
    // so it costs no upload at the recording cap (review of N2).
    const senders = () => bob.evaluate(() => {
      const live = window.__pcs.filter((pc) => pc.connectionState === 'connected');
      return live.map((pc) => pc.getSenders().filter((x) => x.track).map((x) => x.track.kind).sort().join());
    });
    const before = await senders();
    await showSettings();
    await fill(gm, '[data-rec-show]', 'sound');
    const soundUrl = await attr(gm, '[data-section=recording] [data-link]', 'data-link');
    await click(gm, '[data-act=go-table]');
    const rec2 = await open('rec-sound', soundUrl);
    try {
      await until('the sound-only page is let in', async () => (await attr(rec2, '.recorder', 'data-phase')) === 'in', 60000);
      await until('Bob sends it sound only', async () => {
        const now = await senders();
        // Every viewer also gets a connection of its own in which Bob sends nothing (the "" entries),
        // so count by kind: one more sound-only sender, and no new video sender.
        const n = (list, f) => list.filter(f).length;
        return n(now, (k) => k === 'audio') === n(before, (k) => k === 'audio') + 1
          && n(now, (k) => k.includes('video')) === n(before, (k) => k.includes('video'));
      }, 20000).catch(async (e) => { throw new Error(e.message + ' ' + JSON.stringify({ before, now: await senders() })); });
    } finally {
      await rec2.close();
    }
  });

  await check('☕ Away, the bell and the GM\'s Mute (N5)', async () => {
    const rang = (page) => attr(page, '.table', 'data-rang').then(Number);
    const tileBy = (page, name) => page.evaluate((n) => {
      const t = [...document.querySelectorAll('.tile:not([data-me])')].find((x) => x.querySelector('.nameplate')?.textContent.includes(n));
      return t && { peer: t.dataset.peer, away: t.dataset.away === '1', mic: t.dataset.mic, cam: t.dataset.cam, muted: !!t.querySelector('video')?.muted, ring: !!t.querySelector('[data-act=ring]') };
    }, name);
    const own = (page) => page.evaluate(() => ({ mic: document.querySelector('.tile[data-me]')?.dataset.mic, cam: document.querySelector('.tile[data-me]')?.dataset.cam }));
    const before = await own(ann);
    // Ann steps away: dimmed, mic and camera off, every tile silent; the others see ☕.
    await click(ann, '[data-act=away]');
    await until('Ann\'s page is away', () => has(ann, '[data-away-veil]'), 5000);
    const o = await own(ann);
    if (o.mic !== '0' || o.cam !== '0') throw new Error('mic or camera still on while away: ' + JSON.stringify(o));
    await until('Ann hears nobody', () => ann.evaluate(() => [...document.querySelectorAll('.tile:not([data-me]) video, [data-share-view] video')].every((v) => v.muted)), 5000);
    for (const p of [gm, bob]) await until('Ann shows as away', async () => (await tileBy(p, 'Ann'))?.away, 5000);
    if ((await tileBy(bob, 'Ann')).ring) throw new Error('a player can ring');
    // The GM rings Ann only.
    const [a0, b0] = [await rang(ann), await rang(bob)];
    await until('the Ring button on the GM\'s tile of Ann', async () => (await tileBy(gm, 'Ann'))?.ring, 5000);
    await gm.evaluate((peer) => document.querySelector(`.tile[data-peer="${peer}"] [data-act=ring]`).click(), (await tileBy(gm, 'Ann')).peer);
    await until('Ann\'s page rings', async () => (await rang(ann)) === a0 + 1, 5000);
    if ((await rang(bob)) !== b0) throw new Error('Bob rang too');
    // Every ring also shows a banner (review of N5): the sound may not play on a page not clicked since a reload.
    const bellBanner = (page) => page.evaluate(() => document.querySelector('[data-bell-banner]')?.dataset.bellBanner ?? null);
    await until('Ann\'s bell banner', async () => (await bellBanner(ann)) === 'you', 5000);
    if ((await bellBanner(bob)) !== null) throw new Error('Bob has a bell banner');
    // "Break's over": a chat line and a ring for everyone, Ann included while away.
    await click(gm, '[data-act=away-menu]');
    await click(gm, '[data-act=call-back]');
    await until('everyone rings', async () => (await rang(ann)) === a0 + 2 && (await rang(bob)) === b0 + 1, 5000);
    for (const p of [ann, bob]) await until('the "everyone" bell banner', async () => (await bellBanner(p)) === 'all', 5000);
    if ((await bellBanner(gm)) !== null) throw new Error('the GM\'s own page shows the bell banner');
    await click(bob, '[data-act=bell-ok]');
    await until('Bob\'s banner goes on a click', async () => (await bellBanner(bob)) === null, 5000);
    await until('the chat line reaches Ann', () => ann.evaluate(() => {
      // [data-chat], not .chat: the settings and files panels share the .chat look.
      if (!document.querySelector('[data-chat]')) document.querySelector('[data-act=chat-toggle]').click();
      return document.querySelector('[data-chat]')?.textContent.includes("Break's over");
    }), 5000);
    // I'm back: mic and camera as before, sound back.
    await click(ann, '[data-act=back]');
    await until('Ann is back', async () => !(await has(ann, '[data-away-veil]')) && !(await tileBy(ann, 'Bob')).muted, 5000);
    if ((await bellBanner(ann)) !== null) throw new Error('the bell banner stays after "I\'m back"');
    const after = await own(ann);
    if (after.mic !== before.mic || after.cam !== before.cam) throw new Error(`not restored: ${JSON.stringify({ before, after })}`);
    await until('the GM sees Ann back', async () => !(await tileBy(gm, 'Ann')).away, 5000);
    // The GM mutes Bob: his page turns its mic off and says so; he can turn it on again.
    if ((await own(bob)).mic !== '1') await click(bob, '.split[data-kind=mic] .split-main');
    const bobPeer = (await tileBy(gm, 'Bob')).peer;
    await gm.evaluate((peer) => document.querySelector(`.tile[data-peer="${peer}"] .tile-menu`).click(), bobPeer);
    await click(gm, `.tile[data-peer="${bobPeer}"] [data-act=mute]`);
    await until('Bob is muted and told', async () => (await own(bob)).mic === '0' && (await has(bob, '[data-gm-muted]')), 5000);
    await until('the GM sees Bob muted', async () => (await tileBy(gm, 'Bob')).mic === '0', 5000);
    // A GM mute is not Bob's own device choice (review of N5): a reload brings his mic back as he set it.
    if ((await bob.evaluate(() => JSON.parse(localStorage.getItem('table.prefs.v1') ?? '{}').micOn)) === false) throw new Error('the GM mute was saved as Bob\'s choice');
    await click(bob, '.split[data-kind=mic] .split-main');
    await until('Bob can unmute', async () => (await own(bob)).mic === '1' && !(await has(bob, '[data-gm-muted]')), 5000);
    // The GM comes back from Away: one click calls everyone back.
    await click(gm, '[data-act=away]');
    await click(gm, '[data-act=away]');
    await until('the offer', () => has(gm, '[data-call-back-offer]'), 5000);
    await click(gm, '[data-act=call-back-yes]');
    await until('everyone rings again', async () => (await rang(ann)) === a0 + 3 && (await rang(bob)) === b0 + 2, 5000);
  });

  await check('the board (N10): the GM draws, everyone sees it view only and follows the GM; kept after reloads', async () => {
    const board = (page) => page.evaluate(() => {
      const b = document.querySelector('[data-board]');
      return b ? { kind: b.dataset.board, els: Number(b.dataset.els ?? -1), zoom: Number(b.dataset.zoom ?? 0), following: b.dataset.following, tools: !!document.querySelector('[data-testid=toolbar-rectangle]') } : null;
    });
    await showPick('board-open');
    await until('the GM has the editor', async () => (await board(gm))?.kind === 'gm' && (await board(gm)).tools, 30000);
    if ((await showing()) !== 'board') throw new Error('the button says ' + (await showing()));
    for (const p of [ann, bob, eye]) await until('the board on every page', async () => (await board(p))?.kind === 'view', 30000);
    for (const p of [ann, eye]) if ((await board(p)).tools) throw new Error('a player can draw');
    if (await has(ann, '[data-share-view]')) throw new Error('a screen share is shown too');
    // The GM draws a rectangle with Excalidraw's own tool.
    await gm.bringToFront();
    const before = (await board(gm)).els;
    await click(gm, '[data-testid=toolbar-rectangle]');
    const box = await (await gm.$('[data-board=gm]')).boundingBox();
    await gm.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.3);
    await gm.mouse.down();
    await gm.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.55, { steps: 6 });
    await gm.mouse.up();
    await until('the GM has the rectangle', async () => (await board(gm)).els === before + 1, 5000);
    let ms = 0;
    for (const p of [ann, bob, eye]) ms = Math.max(ms, await until('the rectangle arrives', async () => (await board(p)).els === before + 1, 10000));
    // Ctrl and the mouse wheel over a board: Excalidraw zooms (its zoom buttons are hidden in a narrow board).
    const zoom = async (page, deltaY) => {
      await page.bringToFront();
      const b = await (await page.$('[data-board]')).boundingBox();
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
      await page.keyboard.down('Control');
      await page.mouse.wheel({ deltaY });
      await page.keyboard.up('Control');
      await sleep(100);
    };
    // A follower's zoom is the GM's times a fixed factor: the GM's part of the board fitted into its own board's size.
    const ratio = async (page) => (await board(page)).zoom / (await board(gm)).zoom;
    const follows = async (page, r) => Math.abs((await ratio(page)) - r) < 0.02;
    await sleep(500);
    const annR = await ratio(ann);
    const bobR = await ratio(bob);
    // The GM zooms in: players follow.
    const g0 = (await board(gm)).zoom;
    const a0 = (await board(ann)).zoom;
    await zoom(gm, -300);
    await zoom(gm, -300);
    if (!((await board(gm)).zoom > g0 * 1.05)) throw new Error('the GM did not zoom: ' + (await board(gm)).zoom);
    await until('Ann follows the zoom', async () => (await board(ann)).zoom > a0 * 1.05 && (await follows(ann, annR)), 5000);
    // Ann zooms out herself: she stops following and gets the button.
    await zoom(ann, 300);
    await until('Ann stops following', async () => (await board(ann)).following === '0' && (await has(ann, '[data-act=board-follow]')), 5000);
    const az = (await board(ann)).zoom;
    await zoom(gm, 300);
    await sleep(800);
    if (Math.abs((await board(ann)).zoom - az) > 0.02) throw new Error('Ann was moved while not following');
    await until('Bob still follows', () => follows(bob, bobR), 5000);
    await click(ann, '[data-act=board-follow]');
    await until('Ann follows again', async () => (await follows(ann, annR)) && (await board(ann)).following === '1', 5000);
    // A change of layout moves the board, it does not make a new one: the GM keeps undo and
    // nothing is loaded again (the same element, marked before, is still there).
    for (const p of [gm, ann]) {
      await p.evaluate(() => { document.querySelector('[data-board]').kept = true; });
      await openSettings(p);
      await click(p, '[data-layout-pick=grid]');
      await until('the board as a tile', () => has(p, '[data-board-view=tile] [data-board]'), 5000);
      await click(p, '[data-layout-pick=auto]');
      await until('the board big again', () => has(p, '[data-board-view=big] [data-board]'), 5000);
      if (!(await p.evaluate(() => document.querySelector('[data-board]').kept))) throw new Error('the board was made again after a change of layout');
      await click(p, '[data-act=settings-toggle]');
    }
    if ((await board(ann)).els !== before + 1) throw new Error('Ann lost the board after a change of layout');
    // The recording page ("everything players see") shows it too.
    if (rec) await until('the recording page shows the board', async () => (await board(rec))?.els === before + 1, 20000);
    // Kept: a player's reload, the file in the game folder, and the GM's own reload.
    await ann.reload();
    await until('Ann has the board again after a reload', async () => (await phase(ann)) === 'in' && (await board(ann))?.els === before + 1, 40000);
    const file = await sleep(1500).then(() => gm.evaluate(async () => {
      const root = await navigator.storage.getDirectory();
      let out = '';
      async function walk(dir) {
        for await (const [name, h] of dir) {
          if (h.kind === 'directory') await walk(h);
          else if (name === 'board.excalidraw') out = await (await h.getFile()).text();
        }
      }
      await walk(root);
      return out;
    }));
    if (!file.includes('"type": "excalidraw"') || !file.includes('"rectangle"')) throw new Error('board.excalidraw: ' + file.slice(0, 120));
    await gm.reload();
    await until('the GM is back at the table with the board', async () => (await phase(gm)) === 'in' && (await board(gm))?.els === before + 1, 40000);
    for (const p of [ann, bob]) await until('players still see it', async () => (await board(p))?.els === before + 1, 30000);
    // A screen share takes the board's place, and "Nothing" clears the middle.
    await toggleShare();
    await until('the share instead of the board', async () => (await share(ann))?.playing && !(await board(ann)), 30000);
    await showPick('show-nothing');
    for (const p of [gm, ann, eye]) await until('nothing in the middle', async () => (await share(p)) === null && !(await board(p)), 15000);
    if ((await showing()) !== 'nothing') throw new Error('the button says ' + (await showing()));
    const log = await logText();
    const lines = log.split('\n').filter((l) => l.includes('"type":"board"')).map((l) => JSON.parse(l).on);
    if (lines[0] !== true || lines.at(-1) !== false) throw new Error('board lines in the log: ' + JSON.stringify(lines));
    return `the rectangle within ${ms} ms`;
  });

  await check('a player on a phone (N13): faces fill the screen, panels cover it with a ✕, the rail sits in the bottom bar', async () => {
    const phone = (page) => page.evaluate(() => document.querySelector('.table').classList.contains('phone'));
    const covers = (page) => page.evaluate(() => {
      const r = document.querySelector('.middle aside.chat')?.getBoundingClientRect();
      return !!r && r.left <= 0 && r.top <= 0 && r.right >= innerWidth && r.bottom >= innerHeight;
    });
    const noScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.querySelector('.bottombar').scrollWidth <= innerWidth);
    try {
      for (const [w, h] of [[390, 844], [844, 390]]) {
        // Puppeteer reloads a page when isMobile/hasTouch change, so wait for everyone to be back
        // on it (a reloaded page is back within 30 s, test/call.mjs) rather than a fixed pause.
        for (const p of [ann, eye]) await p.setViewport({ width: w, height: h, isMobile: true, hasTouch: true });
        for (const p of [ann, eye]) {
          await until(`back at the table with all faces at ${w}x${h}`, async () => (await phase(p)) === 'in' && (await allInside(p)).parts >= 3, 40000);
          await sleep(500);
          if (!(await phone(p))) throw new Error(`not the phone layout at ${w}x${h}`);
          if (!(await has(p, '.bottombar .rail [data-act=chat-toggle]'))) throw new Error('the rail is not in the bottom bar');
          if (!(await noScroll(p))) throw new Error(`something sticks out at ${w}x${h}`);
          const a = await allInside(p);
          if (a.outside || a.parts < 3) throw new Error(`${w}x${h}: ` + JSON.stringify(a));
        }
        if (!(await ann.evaluate(() => [...document.querySelectorAll('.bottombar .wide-only')].every((el) => getComputedStyle(el).display === 'none')))) throw new Error('the bottom bar shows words');
        for (const panel of ['chat', 'settings', 'files']) {
          await click(ann, `[data-act=${panel}-toggle]`);
          await until(panel + ' covers the table', () => covers(ann), 3000);
          await click(ann, '[data-act=panel-close]');
          await until(panel + ' closed', async () => !(await has(ann, '.middle aside.chat')), 3000);
        }
      }
      // A share on top of the faces when the phone is upright.
      await ann.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
      await toggleShare();
      await until('the share on top', async () => {
        const s = await share(ann);
        const y = await ann.evaluate(() => Math.min(...[...document.querySelectorAll('.tile')].map((t) => t.getBoundingClientRect().top)));
        const top = await ann.evaluate(() => document.querySelector('[data-share-view]').getBoundingClientRect().bottom);
        return s?.playing && s.kind === 'big' && top <= y;
      }, 30000);
      await toggleShare();
      // The GM's page keeps the desktop layout, also in a narrow window.
      await gm.setViewport({ width: 600, height: 760 });
      await sleep(500);
      if (await phone(gm)) throw new Error('the GM page turned into the phone layout');
    } finally {
      for (const p of [ann, eye, gm]) await view(p);
      // Leaving isMobile reloads Ann's and the spectator's pages again.
      for (const p of [ann, eye]) await until('back at the table after the phone check', async () => (await phase(p)) === 'in', 40000).catch(() => {});
    }
  });

  await check('the GM page closes during a share: opened again, the GM is told the share stopped, and Share again shares (2026-12-19)', async () => {
    await toggleShare();
    await until('the share arrives', async () => (await share(bob))?.playing, 30000);
    await gm.close();
    gm = await open('gm (opened again)', `${BASE}#store=test&fake=1&auto=1`, false);
    await view(gm);
    await until('the GM at the table again by itself', async () => (await phase(gm)) === 'in', 60000);
    await until('the GM is told the share stopped', () => has(gm, '[data-share-lost]'), 15000);
    const said = (await text(gm, '[data-share-lost]')).trim();
    if (!said.includes('Your share stopped when the page closed')) throw new Error('the line says: ' + said);
    if (await has(ann, '[data-share-lost]')) throw new Error('a player sees the GM\'s line');
    await until('Bob is in again', async () => (await phase(bob)) === 'in', 60000);
    await click(gm, '[data-act=share-again]');
    await until('the share arrives again', async () => (await share(bob))?.playing, 30000);
    if (await has(gm, '[data-share-lost]')) throw new Error('the line stayed after sharing again');
    await toggleShare();
    await until('the share is gone', async () => !(await share(bob))?.playing, 15000);
  });

  await check('ending the session during a share ends it cleanly', async () => {
    await toggleShare();
    await until('the share arrives', async () => (await share(bob))?.playing, 30000);
    await click(gm, '[data-act=end]');
    await click(gm, '[data-act=end-yes]');
    for (const p of [gm, ann, bob]) await until('idle table', () => has(p, '.table[data-session=idle]'), 15000);
    await until('spectator sees End', async () => (await left(eye)) === 'ended', 15000);
    // The recording page waits for the next session instead of showing a goodbye.
    if (rec) await until('the recording page waits', async () => (await attr(rec, '.recorder', 'data-phase')) !== 'in', 15000);
    const log = await logText();
    const on = log.split('\n').filter((l) => l.includes('"type":"share"')).map((l) => JSON.parse(l).on);
    if (on.at(-1) !== false) throw new Error('the log does not show the share ending: ' + JSON.stringify(on));
  });
} catch (e) {
  console.log('STOPPED: ' + e.message);
} finally {
  if (errors.length) console.log('page errors:\n  ' + [...new Set(errors)].join('\n  '));
  await browser.close();
}

const TOTAL = 24;
console.log(`\n${outcome.filter(Boolean).length} of ${TOTAL} passed`);
process.exit(outcome.length === TOTAL && outcome.every(Boolean) ? 0 : 1);
