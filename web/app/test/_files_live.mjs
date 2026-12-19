// Automated check of N11: files and notes (the 📁 panel).
// Needs the built site on http://127.0.0.1:5173 (npm run build && npm run preview)
// and a Chromium or Chrome on this machine.
//
//   node test/files.mjs
//   CHROME=/path/to/chromium node test/files.mjs
//   node test/files.mjs --show        with visible windows
//
// The GM page uses "store=test": a private folder inside the browser instead of a real
// folder, so the check can read and change the game's files directly.

import puppeteer from 'puppeteer-core';
import { existsSync } from 'node:fs';
import { execSync } from 'node:child_process';

const arg = (name, dflt) => {
  const i = process.argv.indexOf('--' + name);
  return i < 0 ? dflt : process.argv[i + 1] ?? true;
};
const SHOW = process.argv.includes('--show');
const BASE = arg('url', 'http://127.0.0.1:5173/');
const GAME = 'Live game ' + Math.random().toString(36).slice(2, 6);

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
    try { console.log('  diag ann: ' + JSON.stringify(await ann?.evaluate(() => ({ seen: window.__seen, list: [...document.querySelectorAll('[data-file]')].map((r) => r.dataset.file), adding: [...document.querySelectorAll('[data-file-adding]')].map((a) => a.dataset.fileAdding + ':' + a.dataset.state + ':' + a.textContent), notes: [...document.querySelectorAll('[data-files-note]')].map((n) => n.textContent), save: document.querySelector('[data-file-save]')?.textContent, phase: document.querySelector('.table')?.dataset.phase })))); } catch (x) { console.log('  diag failed ' + x.message); }
    try { console.log('  diag gm: ' + JSON.stringify(await gm?.evaluate(() => ({ phase: document.querySelector('.table')?.dataset.phase, files: !!document.querySelector('[data-files]'), notes: [...document.querySelectorAll('[data-files-note]')].map((n) => n.textContent) })))); } catch (x) { console.log('  diag gm failed ' + x.message); }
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
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warn') errors.push(label + ' console: ' + m.text().slice(0, 200)); });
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
const phase = (page) => attr(page, '.table', 'data-phase');
const test = (link, extra = '') => link + '&fake=1&auto=1' + extra;
const playerLinkOf = (name) => attr(gm, `[data-player="${name}"] [data-link]`, 'data-link');
const showTable = () => click(gm, '[data-act=start-session]');

const view = (page) => page.setViewport({ width: 1280, height: 760 });
/** Types into a textarea (a note) without needing the tab to be in front. */
const type = (page, sel, value) => page.evaluate((s, v) => {
  const el = document.querySelector(s);
  if (!el) throw new Error('no element ' + s);
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(el, v);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}, sel, value);
const openFiles = async (page) => {
  if ((await attr(page, '[data-act=files-toggle]', 'aria-pressed')) !== 'true') await click(page, '[data-act=files-toggle]');
  await until('the files panel', () => has(page, '[data-files]'), 5000);
};
/** The names in the files list now, or null while it loads. */
const listed = (page) => page.evaluate(() => {
  const l = document.querySelector('[data-files-list]');
  if (!l || l.dataset.filesList === 'loading') return null;
  return [...l.querySelectorAll('[data-file]')].map((r) => r.dataset.file);
});
const saveState = (page) => attr(page, '[data-file-save]', 'data-file-save');
/**
 * A note shown formatted. In the wide size the formatted note is always shown beside the
 * text; in the side size (and for a note the GM reads) a switch shows one or the other.
 */
const showFormatted = async (page) => {
  if ((await has(page, '[data-act=file-preview]')) && (await attr(page, '[data-act=file-preview]', 'aria-pressed')) !== 'true') await click(page, '[data-act=file-preview]');
};
/** A note's text box shown (the side size's switch back from the formatted note; nothing to do in the wide size). */
const showEditor = async (page) => {
  if ((await has(page, '[data-act=file-preview]')) && (await attr(page, '[data-act=file-preview]', 'aria-pressed')) === 'true') await click(page, '[data-act=file-preview]');
};
const textOf = (page) => page.evaluate(() => document.querySelector('[data-file-text]')?.value ?? null);
/** Drops a file made in the page onto the files panel, as a person dragging one in would. */
const dropFile = (page, name, kind) => page.evaluate(async (n, k) => {
  let blob;
  if (k === 'png') {
    const c = document.createElement('canvas');
    c.width = 300; c.height = 200;
    const x = c.getContext('2d');
    x.fillStyle = '#264'; x.fillRect(0, 0, 300, 200);
    blob = await new Promise((r) => c.toBlob(r, 'image/png'));
  } else {
    blob = new Blob([JSON.stringify({ type: 'excalidraw', version: 2, source: 'test', elements: [
      { id: 'room1', type: 'rectangle', x: 0, y: 0, width: 200, height: 120, angle: 0, strokeColor: '#1e1e1e', backgroundColor: 'transparent', fillStyle: 'solid', strokeWidth: 2, strokeStyle: 'solid', roughness: 1, opacity: 100, groupIds: [], frameId: null, roundness: null, seed: 1, version: 1, versionNonce: 1, isDeleted: false, boundElements: null, updated: 1, link: null, locked: false },
      { id: 'room2', type: 'ellipse', x: 300, y: 0, width: 120, height: 120, angle: 0, strokeColor: '#1e1e1e', backgroundColor: 'transparent', fillStyle: 'solid', strokeWidth: 2, strokeStyle: 'solid', roughness: 1, opacity: 100, groupIds: [], frameId: null, roundness: null, seed: 2, version: 1, versionNonce: 2, isDeleted: false, boundElements: null, updated: 1, link: null, locked: false },
    ], appState: { viewBackgroundColor: '#ffffff' }, files: {} })], { type: 'application/json' });
  }
  const dt = new DataTransfer();
  dt.items.add(new File([blob], n, { type: blob.type }));
  document.querySelector('[data-files]').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
}, name, kind);
/** Every file under the GM's test folder whose path contains `part`, with its text (OPFS, store=test). */
const folderFiles = (part) => gm.evaluate(async (p) => {
  const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('table-test');
  const out = {};
  async function walk(dir, path) {
    for await (const [name, h] of dir) {
      if (h.kind === 'directory') await walk(h, path + name + '/');
      else if ((path + name).includes(p)) out[path + name] = await (await h.getFile()).text();
    }
  }
  await walk(root, '');
  return out;
}, part);
/** Writes a player's file in the GM's folder, as the GM editing it outside the app would. */
const editInFolder = (playerId, name, value) => gm.evaluate(async (id, n, v) => {
  const games = await (await (await navigator.storage.getDirectory()).getDirectoryHandle('table-test')).getDirectoryHandle('games');
  for await (const [, g] of games) {
    try {
      const dir = await (await g.getDirectoryHandle('files')).getDirectoryHandle(id);
      const w = await (await dir.getFileHandle(n)).createWritable();
      await w.write(v);
      await w.close();
      return true;
    } catch { /* another game */ }
  }
  throw new Error('no such file ' + n);
}, playerId, name, value);
let annId;
const keyMod = async (page, key, shift = false) => {
  await page.bringToFront();
  await page.focus('[data-file-text]');
  await page.keyboard.down('Control');
  if (shift) await page.keyboard.down('Shift');
  await page.keyboard.press(key);
  if (shift) await page.keyboard.up('Shift');
  await page.keyboard.up('Control');
};
/** Records every state of the save sign and of rows being added, as they come and go. */
const watchSigns = (page) => page.evaluate(() => {
  window.__seen = { save: [], adding: [], failed: false, trouble: false, red: false };
  const look = () => {
    const s = document.querySelector('[data-file-save]')?.dataset.fileSave;
    const sv = window.__seen.save;
    if (s && sv[sv.length - 1] !== s) sv.push(s);
    for (const a of document.querySelectorAll('[data-file-adding]')) {
      const bar = a.querySelector('[role=progressbar]');
      const v = `${a.dataset.fileAdding}:${a.dataset.state}:${bar?.getAttribute('aria-valuenow') ?? '-'}`;
      if (window.__seen.adding[window.__seen.adding.length - 1] !== v) window.__seen.adding.push(v);
    }
    if (document.querySelector('[data-files-failed]')) window.__seen.failed = true;
    if (document.querySelector('[data-files-trouble]')) window.__seen.trouble = true;
    const sign = document.querySelector('[data-file-save=error]');
    if (sign) { const c = getComputedStyle(sign).color; window.__seen.red = window.__seen.red || c; }
  };
  new MutationObserver(look).observe(document.body, { subtree: true, childList: true, attributes: true });
  setInterval(look, 30);
});
const seen = (page) => page.evaluate(() => window.__seen);
const dropBlob = (page, name, what) => page.evaluate(async (n, w) => {
  let blob;
  if (w === 'png') {
    const c = document.createElement('canvas');
    c.width = 1200; c.height = 900;
    const x = c.getContext('2d');
    const img = x.createImageData(1200, 900);
    for (let i = 0; i < img.data.length; i++) img.data[i] = (Math.random() * 256) | 0;
    x.putImageData(img, 0, 0);
    blob = await new Promise((r) => c.toBlob(r, 'image/png'));
  } else {
    const pdf = '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj\n4 0 obj<</Length 44>>stream\nBT /F1 24 Tf 40 100 Td (Hello table) Tj ET\nendstream endobj\n5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n';
    blob = new Blob([pdf], { type: 'application/pdf' });
  }
  const dt = new DataTransfer();
  dt.items.add(new File([blob], n, { type: blob.type }));
  document.querySelector('[data-files]').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  return blob.size;
}, name, what);

let gm, ann, annLink, gmUrl;
try {
  gmUrl = `${BASE}#store=test&fake=1&auto=1`;
  gm = await open('gm', gmUrl, false);
  await view(gm);
  await check('setup: the GM and Ann at the table', async () => {
    await until('the new game form', () => has(gm, '[data-section=new-game] input'));
    await fill(gm, '[data-section=new-game] input', GAME);
    await submit(gm, '[data-section=new-game] input');
    await until('the game page', async () => (await text(gm, '[data-act=picker]')).includes(GAME));
    await fill(gm, '[data-section=players] form input', 'Ann');
    await submit(gm, '[data-section=players] form input');
    await until('Ann in the list', () => has(gm, '[data-player="Ann"]'));
    annLink = await playerLinkOf('Ann');
    annId = new URLSearchParams(new URL(annLink).hash.slice(1)).get('id');
    await showTable();
    await until('the GM at the table', async () => (await phase(gm)) === 'in', 30000);
    ann = await open('ann', test(annLink));
    await view(ann);
    await until('Ann let in', async () => (await phase(ann)) === 'in', 30000);
    await watchSigns(ann);
  }, { needed: true });

  await check('(a) Ann adds a picture and a small PDF: progress rows, then arrived; the GM sees them read only', async () => {
    await openFiles(ann);
    await until('her empty list', async () => (await listed(ann))?.length === 0, 15000);
    const pngSize = await dropBlob(ann, 'noise.png', 'png');
    const pdfSize = await dropBlob(ann, 'rules.pdf', 'pdf');
    await until('both listed', async () => { const l = await listed(ann); return l?.some((n) => n.startsWith('noise.')) && l?.includes('rules.pdf'); }, 60000);
    await until('both arrived', async () => (await has(ann, '[data-file^="noise."] [data-file-arrived]')) && (await has(ann, '[data-file="rules.pdf"] [data-file-arrived]')), 5000);
    const rows = (await seen(ann)).adding;
    if (!rows.some((r) => r.startsWith('noise.'))) throw new Error('no progress row was seen for the picture: ' + JSON.stringify(rows));
    if (await has(ann, '[data-file-adding]')) throw new Error('a progress row stayed');
    // Ann opens the PDF.
    await click(ann, '[data-file="rules.pdf"] [data-act=file-open]');
    await until('the PDF shown', () => has(ann, '[data-file-pdf]'), 15000);
    await click(ann, '[data-act=file-back]');
    // The GM.
    await openFiles(gm);
    await click(gm, `[data-files-person="${annId}"]`);
    await until('Ann\'s list on the GM page', async () => { const l = await listed(gm); return l?.some((n) => n.startsWith('noise.')) && l?.includes('rules.pdf'); }, 15000);
    if (!(await has(gm, '[data-files-readonly]'))) throw new Error('no read only line');
    const boxes = await gm.evaluate(() => [...document.querySelectorAll('[data-files] textarea, [data-files] input:not([type=hidden]), [data-files] [contenteditable=true]')].map((e) => e.outerHTML.slice(0, 80)));
    if (boxes.length) throw new Error('boxes to type in: ' + boxes.join(' | '));
    await click(gm, '[data-file^="noise."] [data-act=file-open]');
    const w = await until('the picture on the GM page', () => gm.evaluate(() => document.querySelector('[data-file-img]')?.naturalWidth > 0), 20000);
    if (!(await has(gm, '[data-file-badge=readonly]'))) throw new Error('no read only badge on the picture');
    await click(gm, '[data-act=file-back]');
    await click(gm, '[data-file="rules.pdf"] [data-act=file-open]');
    await until('the PDF on the GM page', () => has(gm, '[data-file-pdf]'), 15000);
    const boxes2 = await gm.evaluate(() => document.querySelectorAll('[data-files] textarea, [data-files] input:not([type=hidden])').length);
    if (boxes2) throw new Error('boxes to type in with the PDF open: ' + boxes2);
    await click(gm, '[data-act=file-back]');
    const nm = (await listed(ann)).find((n) => n.startsWith('noise.')); const w2 = await gm.evaluate(() => 0);
    return `png ${pngSize} B kept as ${nm}, pdf ${pdfSize} B; rows seen: ${rows.slice(0, 6).join(', ')}${rows.length > 6 ? ` …(${rows.length})` : ''}`;
  });

  await check('(b) Ann edits a note: Saving, then Saved, and the text is in the GM\'s store', async () => {
    await click(ann, '[data-act=file-new-note]');
    await until('the name field', () => has(ann, '[data-files-newname]'), 3000);
    await fill(ann, '[data-files-newname]', 'Sheet');
    await click(ann, '[data-act=file-create]');
    await until('the editor', () => has(ann, '[data-file-text]'), 15000);
    await ann.evaluate(() => { window.__seen.save = []; });
    await type(ann, '[data-file-text]', '# Ann\n\nHP 12');
    const ms = await until('saved', async () => (await saveState(ann)) === 'saved', 15000);
    const states = (await seen(ann)).save;
    if (!states.includes('saving')) throw new Error('no Saving sign seen: ' + states);
    const words = await text(ann, '[data-file-save]');
    const got = Object.values(await folderFiles(`files/${annId}/Sheet.md`))[0];
    if (!got?.includes('HP 12')) throw new Error('not in the GM store: ' + got);
    return `signs ${states.join(' → ')} in ${ms} ms; shows "${words.trim()}"`;
  });

  await check('(c) the GM page closes while Ann types: failed signs; the GM comes back: saved, signs gone', async () => {
    await ann.evaluate(() => { window.__seen.save = []; window.__seen.failed = false; window.__seen.trouble = false; window.__seen.red = false; });
    await gm.close();
    gm = null;
    await sleep(500);
    await type(ann, '[data-file-text]', '# Ann\n\nHP 12, written while the GM was away');
    const failMs = await until('the failed state', async () => (await saveState(ann)) === 'error', 60000);
    await until('the alarm', () => has(ann, '[data-files-failed]'), 3000);
    await until('the rail badge', () => has(ann, '[data-files-trouble]'), 3000);
    const s1 = await seen(ann);
    const alarm = (await text(ann, '[data-files-failed]')).trim();
    // The GM comes back.
    gm = await open('gm', gmUrl, false);
    await view(gm);
    await until('GM page up', () => gm.evaluate(() => !!document.querySelector('[data-act=start-session], .table')), 30000);
    if ((await phase(gm)) !== 'in') {
      if (!(await has(gm, '[data-act=start-session]'))) {
        await until('the game picker', () => has(gm, '[data-act=picker]'), 10000);
      }
      await until('the start button', () => has(gm, '[data-act=start-session]'), 15000);
      await showTable();
    }
    await until('the GM at the table again', async () => (await phase(gm)) === 'in', 30000);
    const probe = [];
    const t0 = Date.now();
    let backMs = null;
    while (Date.now() - t0 < 20000) {
      const st = await ann.evaluate(() => ({ ed: !!document.querySelector('[data-file-text]'), open: document.querySelector('[data-file-open]')?.dataset.fileOpen ?? null, save: document.querySelector('[data-file-save]')?.dataset.fileSave ?? null, alarm: !!document.querySelector('[data-files-failed]'), away: !!document.querySelector('[data-files-away]'), trouble: !!document.querySelector('[data-files-trouble]'), files: !!document.querySelector('[data-files]') }));
      const inStore = Object.values(await folderFiles(`files/${annId}/Sheet.md`))[0]?.includes('while the GM was away');
      const line = `${Math.round((Date.now() - t0) / 100) / 10}s ${JSON.stringify(st)} store=${inStore}`;
      if (probe[probe.length - 1]?.slice(line.indexOf(' ')) !== line.slice(line.indexOf(' '))) probe.push(line);
      if (inStore && !st.trouble && backMs === null) backMs = Date.now() - t0;
      if (backMs !== null && Date.now() - t0 > backMs + 3000) break;
      await sleep(500);
    }
    console.log('  probe (c):\n    ' + probe.join('\n    '));
    if (backMs === null) {
      await click(ann, '[data-file="Sheet.md"] [data-act=file-open]');
      await sleep(3000);
      console.log('  after opening again: ' + JSON.stringify(await ann.evaluate(() => ({ save: document.querySelector('[data-file-save]')?.textContent, conflict: document.querySelector('[data-files-conflict]')?.outerHTML.slice(0, 300), alarm: document.querySelector('[data-files-failed]')?.textContent, notes: [...document.querySelectorAll('[data-files-note], .files-name')].map((n) => n.textContent), text: document.querySelector('[data-file-text]')?.value }))));
      await sleep(8000);
      console.log('  8 s later: ' + JSON.stringify(await ann.evaluate(() => ({ save: document.querySelector('[data-file-save]')?.textContent, trouble: !!document.querySelector('[data-files-trouble]') }))) + ' store=' + Object.values(await folderFiles(`files/${annId}/Sheet.md`))[0]);
      throw new Error('not saved, or the badge stayed, 40 s after the GM came back');
    }
    if (!(await has(ann, '[data-file-text]'))) {
      // The note is no longer open: open it again, it must show the saved text.
      await click(ann, '[data-file="Sheet.md"] [data-act=file-open]');
      await until('her editor again', () => has(ann, '[data-file-text]'), 15000);
    }
    await until('saved sign', async () => (await saveState(ann)) === 'saved', 15000);
    if (await has(ann, '[data-files-failed]')) throw new Error('the alarm stayed');
    await until('the rail badge clears', async () => !(await has(ann, '[data-files-trouble]')), 5000);
    const got = Object.values(await folderFiles(`files/${annId}/Sheet.md`))[0];
    if (!got?.includes('while the GM was away')) throw new Error('not in the GM store: ' + got);
    return `error after ${failMs} ms, sign colour ${s1.red}; alarm "${alarm.slice(0, 70)}"; saved ${backMs} ms after the GM was in again; signs seen ${s1.save.join(' → ')}`;
  });

  await check('(d) with a shared screen the files open at the side; wide/side keeps the text and the share', async () => {
    await click(ann, '[data-act=files-toggle]');
    await until('Ann\'s files closed', async () => !(await has(ann, '[data-files]')), 5000);
    await click(gm, '[data-act=show-menu]');
    await until('the menu', () => has(gm, '[data-menu=show]'), 3000);
    await click(gm, '[data-act=share]');
    await until('Ann sees the share', () => ann.evaluate(() => { const v = document.querySelector('[data-share-view] video'); return !!v && v.videoWidth > 0; }), 30000);
    await openFiles(ann);
    const size = await attr(ann, '[data-files]', 'data-files-size');
    if (size !== 'side') throw new Error('opened ' + size + ' during a share');
    await until('her list', async () => (await listed(ann))?.includes('Sheet.md'), 15000);
    await click(ann, '[data-file="Sheet.md"] [data-act=file-open]');
    await until('her editor', () => has(ann, '[data-file-text]'), 15000);
    await type(ann, '[data-file-text]', '# Ann\n\nHP 12, typed during the share');
    await ann.evaluate(() => { const s = document.querySelector('[data-share-view]'); s.__mark = 1; s.querySelector('video').__mark = 1; });
    const out = [];
    for (const to of ['wide', 'side', 'wide', 'side']) {
      await click(ann, '[data-act=files-size]');
      await until('files ' + to, async () => (await attr(ann, '[data-files]', 'data-files-size')) === to, 3000);
      await sleep(400);
      const r = await ann.evaluate(() => {
        const s = document.querySelector('[data-share-view]');
        const v = s?.querySelector('video');
        return { same: s?.__mark === 1 && v?.__mark === 1, playing: !!v && !v.paused && v.videoWidth > 0, text: document.querySelector('[data-file-text]')?.value ?? null };
      });
      if (!r.same) throw new Error(`the share was rebuilt going ${to}`);
      if (!r.text?.includes('typed during the share')) throw new Error(`the text was lost going ${to}: ${r.text}`);
      out.push(`${to}: same share, ${r.playing ? 'playing' : 'NOT playing'}`);
    }
    await until('saved', async () => (await saveState(ann)) === 'saved', 15000);
    return out.join('; ');
  });

  await check('(e) undo and redo, by the buttons and by Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y', async () => {
    const before = await textOf(ann);
    await type(ann, '[data-file-text]', before + '\nstep one');
    await sleep(1200);
    await type(ann, '[data-file-text]', before + '\nstep one\nstep two');
    await click(ann, '[data-act=file-undo]');
    await until('button undo', async () => !(await textOf(ann)).includes('step two'), 3000);
    await click(ann, '[data-act=file-redo]');
    await until('button redo', async () => (await textOf(ann)).includes('step two'), 3000);
    await keyMod(ann, 'z');
    await until('Ctrl+Z', async () => !(await textOf(ann)).includes('step two'), 3000);
    await keyMod(ann, 'z');
    await until('Ctrl+Z again', async () => !(await textOf(ann)).includes('step one'), 3000);
    await keyMod(ann, 'z', true);
    await until('Ctrl+Shift+Z', async () => (await textOf(ann)).includes('step one') && !(await textOf(ann)).includes('step two'), 3000);
    await keyMod(ann, 'y');
    await until('Ctrl+Y', async () => (await textOf(ann)).includes('step two'), 3000);
    // A real key typed after an undo, then Ctrl+Z takes it back.
    await keyMod(ann, 'z');
    await ann.keyboard.type('X');
    const withX = await textOf(ann);
    await keyMod(ann, 'z');
    const afterUndo = await textOf(ann);
    if (afterUndo === withX) throw new Error('Ctrl+Z did not undo a typed key');
    const redoDisabled = await ann.evaluate(() => document.querySelector('[data-act=file-redo]').disabled);
    await until('saved', async () => (await saveState(ann)) === 'saved', 15000);
    const got = Object.values(await folderFiles(`files/${annId}/Sheet.md`))[0];
    return `typed X then Ctrl+Z ok; redo button disabled after: ${redoDisabled}; saved text ends "${got.slice(-24).replace(/\n/g, '⏎')}"`;
  });
} catch (e) {
  console.log('STOPPED: ' + e.message);
} finally {
  if (errors.length) console.log('page errors:\n  ' + [...new Set(errors)].join('\n  '));
  if (ann) await ann.screenshot({ path: '/tmp/claude-1000/s/800606542023/scratchpad/live-ann.png' }).catch(() => {});
  await browser.close();
}
console.log(`\n${outcome.filter(Boolean).length} of ${outcome.length} passed`);
