// Throwaway (night step 6, Part B): what size does a camera arrive at, in a big tile and in a small one?
// BASE=http://127.0.0.1:5199/ node test/_bigtile.mjs <players> <qualities> <cam.y4m>
// Bob shows "Speaker big" (the GM big, the rest in a strip); Ann keeps the grid.
import puppeteer from 'puppeteer-core';
import { BASE, sleep, until, makeOpen, click, has, phase, tiles, setupGame, snap } from './_lib.mjs';
const N = Number(process.argv[2] ?? 2);
const QS = (process.argv[3] ?? 'low,balanced,high,auto').split(',');
const CAM = process.argv[4] ?? '/tmp/qm/noise.y4m';
const SILENT = '/tmp/claude-1000/s/099921890793/scratchpad/silence.wav';
const SETTLE = Number(process.env.SETTLE ?? 15000);
const browser = await puppeteer.launch({ executablePath: '/usr/bin/chromium', headless: true, protocolTimeout: 240000, args: [
  '--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream',
  '--use-file-for-fake-video-capture=' + CAM, '--use-file-for-fake-audio-capture=' + SILENT, '--no-first-run',
  '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding'] });
const errors = [];
const open = makeOpen(browser, errors);
const names = ['Ann', 'Bob', 'Cid', 'Dee', 'Eve', 'Fay'].slice(0, N);
const gm = await open('gm', `${BASE}#store=test&auto=1`, { own: false });
const links = await setupGame(gm, 'Big ' + Math.random().toString(36).slice(2, 6), names);
await click(gm, '[data-act=start-session]');
await until('GM in', async () => (await phase(gm)) === 'in', 30000);
const pages = {};
for (const [i, n] of names.entries()) pages[n] = await open(n, links[n] + (i < 2 ? '&auto=1' : '&auto=1&fake=1'));
for (const n of names) await until(n + ' in', async () => (await phase(pages[n])) === 'in', 60000);
await until('Bob sees everyone playing', async () => (await tiles(pages.Bob)).filter((t) => t.playing).length === N, 60000);
// Bob: Speaker big.
await click(pages.Bob, '[data-act=settings-toggle]');
await until('layout picker', () => has(pages.Bob, '[data-layout-pick=speaker]'), 10000);
await click(pages.Bob, '[data-layout-pick=speaker]');
await click(pages.Bob, '[data-act=settings-toggle]');

const widths = (page) => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('.tile:not([data-me])')].map((t) => [
  (t.querySelector('.nameplate')?.textContent ?? '?').trim(), Math.round(t.getBoundingClientRect().width)])));
async function rx(page, ms = 8000) {
  const a = await snap(page); await sleep(ms); const b = await snap(page);
  return b.filter((x) => x.dir === 'in').map((x) => {
    const y = a.find((z) => z.pc === x.pc && z.dir === 'in' && z.trackId === x.trackId);
    return { from: x.from, w: x.w, h: x.h, fps: x.fps, kbps: y ? Math.round(((x.bytes - y.bytes) * 8) / (x.t - y.t)) : null };
  });
}
console.log(`players=${N} cam=${CAM.split('/').pop()} base=${BASE}`);
for (const q of QS) {
  await click(gm, '[data-act=open-settings]'); await until('s', () => has(gm, `[data-quality-pick=${q}]`), 10000);
  await click(gm, `[data-quality-pick=${q}]`); await sleep(400); await click(gm, '[data-act=go-table]');
  await sleep(SETTLE);
  const [bw, aw] = await Promise.all([widths(pages.Bob), widths(pages.Ann)]);
  const [b, a] = await Promise.all([rx(pages.Bob), rx(pages.Ann)]);
  const row = (who, list, w, name) => { const x = list.find((r) => r.from.startsWith(name)); return x ? `${who} gets ${name} (tile ${w[Object.keys(w).find((k) => k.startsWith(name))]} px): ${x.w}x${x.h}@${x.fps ?? '-'} ${x.kbps} kbps` : `${who} gets ${name}: none`; };
  console.log(`\n== ${q}`);
  console.log('  ' + row('Bob', b, bw, 'GM'));
  console.log('  ' + row('Bob', b, bw, 'Ann'));
  console.log('  ' + row('Ann', a, aw, 'GM'));
  console.log('  ' + row('Ann', a, aw, 'Bob'));
}
console.log('errors', errors.slice(0, 5));
await browser.close();
