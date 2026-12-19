// Throwaway (night step 6): how wide are tiles in the usual cases, and is "big" told? GM + Ann at 1280x760 and 1920x1080.
import { BASE, sleep, until, launch, makeOpen, click, has, phase, tiles, setupGame } from './_lib.mjs';
const browser = await launch({ audio: '/tmp/claude-1000/s/099921890793/scratchpad/silence.wav' });
const errors = [];
const open = makeOpen(browser, errors);
const gm = await open('gm', `${BASE}#store=test&auto=1`, { own: false });
const links = await setupGame(gm, 'W ' + Math.random().toString(36).slice(2, 6), ['Ann']);
await click(gm, '[data-act=start-session]');
await until('GM in', async () => (await phase(gm)) === 'in', 30000);
const ann = await open('Ann', links.Ann + '&auto=1');
await until('in', async () => (await phase(ann)) === 'in', 60000);
await until('playing', async () => (await tiles(ann)).some((t) => t.playing), 60000);
const w = (p) => p.evaluate(() => [...document.querySelectorAll('.tile:not([data-me])')].map((t) => Math.round(t.getBoundingClientRect().width)));
const pref = () => gm.evaluate(() => window.__pcs.flatMap((pc) => pc.getSenders().filter((s) => s.track?.kind === 'video').map((s) => `${s.track.label.slice(0, 12)}:${s.getParameters().degradationPreference ?? '-'}`)));
for (const [vw, vh] of [[1280, 760], [1920, 1080]]) {
  await ann.setViewport({ width: vw, height: vh });
  await sleep(6000);
  console.log(`${vw}x${vh} lone tile (grid):`, await w(ann), 'GM senders:', await pref());
}
await click(gm, '[data-act=show-menu]'); await sleep(300); await click(gm, '[data-act=share]').catch((e) => console.log('no share button', e.message));
await until('share on Ann', () => has(ann, '[data-share-view] video'), 30000).catch(() => console.log('no share seen'));
await click(ann, '[data-act=settings-toggle]'); await until('lp', () => has(ann, '[data-layout-pick=speaker]'), 10000);
await click(ann, '[data-layout-pick=speaker]'); await click(ann, '[data-act=settings-toggle]');
for (const [vw, vh] of [[1280, 760], [1920, 1080]]) {
  await ann.setViewport({ width: vw, height: vh });
  await sleep(6000);
  console.log(`${vw}x${vh} speaker big + shared screen (pair):`, await w(ann), 'GM senders:', await pref());
}
// Flapping: shrink and grow quickly; the GM's sender must not follow each step.
const seen = [];
for (let i = 0; i < 6; i++) { await ann.setViewport({ width: i % 2 ? 1920 : 700, height: 900 }); await sleep(700); seen.push(`${(await w(ann)).join('/')}px ${(await pref()).join(',')}`); }
await sleep(5000); seen.push(`${(await w(ann)).join('/')}px ${(await pref()).join(',')}`);
console.log('quick resizes, GM senders after each:', seen);
console.log('errors', errors.slice(0, 5));
await browser.close();
