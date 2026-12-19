// Throwaway (night step 6, Part B): which sender knob gives a 720p picture? node test/_bigexp.mjs <cam.y4m> <quality>
import puppeteer from 'puppeteer-core';
import { BASE, sleep, until, makeOpen, click, has, phase, tiles, setupGame, rates, fmt } from './_lib.mjs';
const CAM = process.argv[2] ?? '/tmp/qm/noise.y4m';
const Q = process.argv[3] ?? 'high';
const browser = await puppeteer.launch({ executablePath: '/usr/bin/chromium', headless: true, protocolTimeout: 240000, args: [
  '--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream',
  '--use-file-for-fake-video-capture=' + CAM, '--use-file-for-fake-audio-capture=/tmp/qm/mic.wav', '--no-first-run',
  '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding'] });
const errors = [];
const open = makeOpen(browser, errors);
const gm = await open('gm', `${BASE}#store=test&auto=1`, { own: false });
const links = await setupGame(gm, 'Exp ' + Math.random().toString(36).slice(2, 6), ['Ann', 'Bob']);
await click(gm, '[data-act=start-session]');
await until('GM in', async () => (await phase(gm)) === 'in', 30000);
const ann = await open('Ann', links.Ann + '&auto=1');
const bob = await open('Bob', links.Bob + '&auto=1&fake=1');
for (const p of [ann, bob]) await until('in', async () => (await phase(p)) === 'in', 60000);
await until('GM sees both', async () => (await tiles(gm)).filter((t) => t.playing).length === 2, 60000);
await click(gm, '[data-act=open-settings]'); await until('s', () => has(gm, `[data-quality-pick=${Q}]`), 10000);
await click(gm, `[data-quality-pick=${Q}]`); await sleep(500); await click(gm, '[data-act=go-table]');
const show = async (label) => {
  await sleep(12000);
  const [a, g] = await Promise.all([rates(ann, 6000), rates(gm, 6000)]);
  console.log(`\n== ${label}`);
  for (const x of a.filter((x) => x.dir === 'out')) console.log('  Ann ' + fmt(x));
  for (const x of g.filter((x) => x.dir === 'in')) console.log('  GM ' + fmt(x));
};
await show(`baseline ${Q} cam=${CAM}`);
const setAll = (page, fn) => page.evaluate(async (src) => {
  const f = eval(src);
  for (const pc of window.__pcs) for (const s of pc.getSenders()) {
    if (s.track?.kind !== 'video') continue;
    const p = s.getParameters(); f(p); await s.setParameters(p).catch((e) => console.log(e.message));
  }
}, fn.toString());
await setAll(ann, (p) => { p.degradationPreference = 'maintain-resolution'; });
await show('Ann: degradationPreference=maintain-resolution');
await setAll(ann, (p) => { p.degradationPreference = 'balanced'; });
await show('Ann: degradationPreference=balanced');
await setAll(ann, (p) => { delete p.degradationPreference; p.encodings[0].scaleResolutionDownBy = 1; });
await show('Ann: scaleResolutionDownBy=1');
// Lift the app's cap on Ann's page: stop its tick from resetting it.
await ann.evaluate(() => { const o = RTCRtpSender.prototype.setParameters; RTCRtpSender.prototype.setParameters = function (p) { if (window.__force) p.encodings[0].maxBitrate = window.__force; return o.call(this, p); }; });
for (const kbps of [1500, 2500]) {
  await ann.evaluate((k) => { window.__force = k * 1000; }, kbps);
  await setAll(ann, (p) => { p.encodings[0].maxBitrate = window.__force; });
  await show(`Ann: maxBitrate ${kbps} kbps`);
}
console.log('errors', errors.slice(0, 5));
await browser.close();
