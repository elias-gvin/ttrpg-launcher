// Throwaway: screenshots of the files panel, THEME=dark|light, OUT=dir.
import puppeteer from 'puppeteer-core';
import { execSync } from 'node:child_process';
const BASE = process.env.BASE ?? 'http://127.0.0.1:5181/';
const THEME = process.env.THEME ?? 'dark';
const OUT = process.env.OUT;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(what, fn, t = 45000) { const t0 = Date.now(); while (Date.now() - t0 < t) { try { if (await fn()) return; } catch {} await sleep(200); } throw new Error('timed out: ' + what); }
const browser = await puppeteer.launch({ executablePath: execSync('command -v chromium', { encoding: 'utf8' }).trim(), headless: true, args: ['--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required', '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding'] });
const prefs = { theme: THEME };
async function open(url, own) {
  const ctx = own ? await browser.createBrowserContext() : browser.defaultBrowserContext();
  const p = await ctx.newPage();
  await p.setViewport({ width: 1280, height: 760 });
  await p.evaluateOnNewDocument((x) => { const o = JSON.parse(localStorage.getItem('table.prefs.v1') ?? '{}'); localStorage.setItem('table.prefs.v1', JSON.stringify({ ...o, ...x })); }, prefs);
  p.on('pageerror', (e) => console.log('pageerror', e.message));
  await p.goto(url);
  return p;
}
const click = (p, s) => p.evaluate((s) => { const e = document.querySelector(s); if (!e) throw new Error('no ' + s); e.click(); }, s);
const has = (p, s) => p.evaluate((s) => !!document.querySelector(s), s);
const attr = (p, s, n) => p.evaluate((s, n) => document.querySelector(s)?.getAttribute(n) ?? null, s, n);
const fill = (p, s, v) => p.evaluate((s, v) => { const el = document.querySelector(s); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); }, s, v);
const submit = (p, s) => p.evaluate((s) => document.querySelector(s).closest('form').requestSubmit(), s);
const type = (p, s, v) => p.evaluate((s, v) => { const el = document.querySelector(s); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); }, s, v);
const phase = (p) => attr(p, '.table', 'data-phase');
const listed = (p) => p.evaluate(() => { const l = document.querySelector('[data-files-list]'); if (!l || l.dataset.filesList === 'loading') return null; return [...l.querySelectorAll('[data-file]')].map((r) => r.dataset.file); });
const drop = (p, name, kind) => p.evaluate(async (n, k) => {
  let blob;
  if (k === 'png') { const c = document.createElement('canvas'); c.width = 600; c.height = 400; const x = c.getContext('2d'); x.fillStyle = '#356'; x.fillRect(0, 0, 600, 400); x.fillStyle = '#fc6'; x.font = '40px sans-serif'; x.fillText('Map of the keep', 120, 210); blob = await new Promise((r) => c.toBlob(r, 'image/png')); }
  else {
    const body = 'BT /F1 24 Tf 72 720 Td (Rules summary) Tj ET';
    const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>', `<< /Length ${body.length} >>\nstream\n${body}\nendstream`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
    let s = '%PDF-1.4\n'; const off = [];
    objs.forEach((o, i) => { off.push(s.length); s += `${i + 1} 0 obj\n${o}\nendobj\n`; });
    const x = s.length; s += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + off.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('') + `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF`;
    blob = new Blob([s], { type: 'application/pdf' });
  }
  const dt = new DataTransfer(); dt.items.add(new File([blob], n, { type: blob.type }));
  document.querySelector('[data-files]').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
}, name, kind);
const shot = (p, n) => p.screenshot({ path: `${OUT}/${THEME}-${n}.png` });
const gmUrl = `${BASE}#store=test&fake=1&auto=1`;
let gm = await open(gmUrl, false);
try {
  await until('form', () => has(gm, '[data-section=new-game] input'));
  await fill(gm, '[data-section=new-game] input', 'Shots ' + THEME);
  await submit(gm, '[data-section=new-game] input');
  await until('game', () => has(gm, '[data-section=players] form input'));
  await fill(gm, '[data-section=players] form input', 'Ann');
  await submit(gm, '[data-section=players] form input');
  await until('Ann', () => has(gm, '[data-player="Ann"]'));
  // Game settings with the files folds open.
  const link = await attr(gm, '[data-player="Ann"] [data-link]', 'data-link');
  await gm.evaluate(() => { for (const b of document.querySelectorAll('[data-act=files]')) b.click(); });
  await until('folds', () => has(gm, '[data-files-of] [data-files-input]'), 5000);
  console.log('settings accept:', await gm.evaluate(() => [...document.querySelectorAll('[data-files-input]')].map((i) => i.accept).join(' | ')));
  console.log('settings limits:', await gm.evaluate(() => [...document.querySelectorAll('[data-files-of] [data-files-limits]')].map((i) => i.textContent).join(' | ')));
  await gm.evaluate(() => document.querySelector('[data-files-of]').scrollIntoView({ block: 'start' }));
  await sleep(300);
  await shot(gm, '0-settings');
  // A too big file and a kind that is not kept, dropped on Ann's line.
  await gm.evaluate(() => {
    const dt = new DataTransfer();
    dt.items.add(new File([new Uint8Array(3_300_000)], 'Huge.pdf'));
    dt.items.add(new File(['x'], 'Letter.docx'));
    const el = [...document.querySelectorAll('[data-files-of]')].find((e) => e.dataset.filesOf !== 'gm');
    el.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  });
  await until('settings note', () => has(gm, '[data-files-of] [data-files-note]'), 5000);
  console.log('settings note:', await gm.evaluate(() => document.querySelector('[data-files-of] [data-files-note]').textContent));
  await shot(gm, '0b-settings-note');
  await click(gm, '[data-act=start-session]');
  await until('GM in', async () => (await phase(gm)) === 'in', 30000);
  const ann = await open(link + '&fake=1&auto=1', true);
  await until('Ann in', async () => (await phase(ann)) === 'in', 30000);
  await click(ann, '[data-act=files-toggle]');
  await until('list', async () => (await listed(ann)) !== null, 15000);
  await shot(ann, '1-own-empty-wide');
  await click(ann, '[data-act=file-new-note]');
  await until('name', () => has(ann, '[data-files-newname]'));
  await fill(ann, '[data-files-newname]', 'Character sheet of Ann the Brave');
  await click(ann, '[data-act=file-create]');
  await until('editor', () => has(ann, '[data-file-text]'), 15000);
  await type(ann, '[data-file-text]', '# Ann the Brave\n\nHP **12** / 14 · AC 15\n\n## Gear\n\n- [x] rope\n- [ ] lamp\n- sword\n\n> Owes the innkeeper 3 silver.');
  await until('saved', async () => (await attr(ann, '[data-file-save]', 'data-file-save')) === 'saved', 15000);
  await drop(ann, 'Map of the keep.png', 'png');
  await until('png', async () => (await listed(ann))?.includes('Map of the keep.png'), 20000);
  await drop(ann, 'Rules summary.pdf', 'pdf');
  await until('pdf', async () => (await listed(ann))?.includes('Rules summary.pdf'), 20000);
  await sleep(500);
  await shot(ann, '2-own-note-wide');
  await click(ann, '[data-act=files-size]');
  await until('side', async () => (await attr(ann, '[data-files]', 'data-files-size')) === 'side', 3000);
  await sleep(400);
  await shot(ann, '3-own-note-side');
  await click(ann, '[data-act=file-back]');
  await sleep(300);
  await shot(ann, '4-own-list-side');
  await click(ann, '[data-file="Rules summary.pdf"] [data-act=file-open]');
  await until('pdf frame', () => has(ann, '[data-file-pdf] iframe'), 15000);
  await sleep(1500);
  await shot(ann, '5-pdf-side');
  await click(ann, '[data-act=files-size]');
  await sleep(1500);
  await shot(ann, '6-pdf-wide');
  // The GM reads Ann's note.
  await click(gm, '[data-act=files-toggle]');
  await until('gm files', () => has(gm, '[data-files]'), 5000);
  const annId = new URLSearchParams(new URL(link).hash.slice(1)).get('id');
  await click(gm, `[data-files-person="${annId}"]`);
  await until('ann list on gm', async () => (await listed(gm))?.includes('Character sheet of Ann the Brave.md'), 15000);
  await click(gm, '[data-file="Character sheet of Ann the Brave.md"] [data-act=file-open]');
  await until('formatted', () => has(gm, '[data-file-md] h1'), 10000);
  await sleep(300);
  await shot(gm, '7-gm-readonly-wide');
  await click(gm, '[data-act=files-size]');
  await sleep(400);
  await shot(gm, '8-gm-readonly-side');
  // Failed save.
  await click(ann, '[data-file="Character sheet of Ann the Brave.md"] [data-act=file-open]').catch(async () => { await click(ann, '[data-act=file-back]'); await sleep(300); await click(ann, '[data-file="Character sheet of Ann the Brave.md"] [data-act=file-open]'); });
  await until('editor', () => has(ann, '[data-file-text]'), 15000);
  await gm.close();
  await type(ann, '[data-file-text]', '# Ann the Brave\n\nHP **9** / 14 · AC 15\n\nwritten while the GM was away');
  await until('error', async () => (await attr(ann, '[data-file-save]', 'data-file-save')) === 'error', 60000);
  await sleep(500);
  await shot(ann, '9-failed-wide');
  await click(ann, '[data-act=files-size]');
  await sleep(400);
  await shot(ann, '10-failed-side');
  await ann.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await ann.reload();
  await until('Ann in', async () => (await phase(ann)) !== null, 30000);
  await sleep(3000);
  if (await has(ann, '[data-act=files-toggle]')) { if ((await attr(ann, '[data-act=files-toggle]', 'aria-pressed')) !== 'true') await click(ann, '[data-act=files-toggle]'); }
  await sleep(1500);
  await shot(ann, '11-phone');
} catch (e) { console.log('STOPPED', e.message); }
await browser.close();
