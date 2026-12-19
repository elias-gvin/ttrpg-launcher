// Throwaway: the player's Settings panel, Appearance part (2026-12-19), in dark, light and custom.
import { BASE, sleep, until, launch, makeOpen, click, has, phase, setupGame } from './_lib.mjs';
const OUT = process.env.OUT;
const errors = [];
const browser = await launch({ realCam: false });
const open = makeOpen(browser, errors);
const gm = await open('gm', `${BASE}#store=test&fake=1&auto=1`, { own: false, w: 1440, h: 900 });
const links = await setupGame(gm, 'Look ' + Math.random().toString(36).slice(2, 6), ['Ann']);
await click(gm, '[data-act=start-session]');
await until('GM in', async () => (await phase(gm)) === 'in', 30000);
const ann = await open('Ann', links.Ann + '&auto=1', { w: 1440, h: 900 });
await until('Ann in', async () => (await phase(ann)) === 'in', 60000);
await click(ann, '[data-act=settings-toggle]');
await until('settings', () => has(ann, '[data-set=look]'), 5000);
const shot = async (n) => {
  await ann.evaluate(() => document.querySelector('[data-set=look]').scrollIntoView({ block: 'start' }));
  await sleep(500);
  await ann.screenshot({ path: `${OUT}/panel-${n}.png` });
};
await click(ann, '[data-theme-pick=dark]'); await shot('1-dark');
await click(ann, '[data-font-pick=serif]'); await click(ann, '[data-bg-swatch=teal]'); await click(ann, '[data-accent-swatch="#d9558f"]'); await shot('2-dark-custom');
await click(ann, '[data-theme-pick=light]'); await click(ann, '[data-bg-swatch=sand]'); await shot('3-light-custom');
// The GM's theme for everyone.
await click(gm, '[data-act=open-settings]');
await until('look card', () => has(gm, '[data-game-theme-all]'), 5000);
await click(gm, '[data-game-theme-all]'); await sleep(800);
await click(gm, '[data-card=look] [data-bg-swatch=blue]'); await sleep(2000);
await shot('4-gm-enforced');
await click(gm, '[data-game-theme-all]'); await sleep(1500);
await click(ann, '[data-act=look-reset]'); await shot('5-reset');
console.log('errors:', errors.length ? errors : 'none');
await browser.close();
