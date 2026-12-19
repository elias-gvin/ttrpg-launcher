// Throwaway: screenshots of the table (switch back) and Game settings (no switch). BASE=... node test/_switch_shots.mjs
import { BASE, until, launch, makeOpen, click, phase, setupGame, sleep } from './_lib.mjs';
const OUT = process.argv[2];
const errors = [];
const browser = await launch({ realCam: false });
const open = makeOpen(browser, errors);
const gm = await open('gm', `${BASE}#store=test&fake=1&auto=1`, { own: false, w: 1440, h: 900 });
await setupGame(gm, 'Switch ' + Math.random().toString(36).slice(2, 6), ['Ann']);
await click(gm, '[data-act=start-session]');
await until('GM in', async () => (await phase(gm)) === 'in', 30000);
await sleep(1500);
await gm.screenshot({ path: OUT + '/table.png' });
await gm.screenshot({ path: OUT + '/table-top.png', clip: { x: 900, y: 0, width: 540, height: 70 } });
await click(gm, '[data-act=open-settings]');
await sleep(1000);
await gm.screenshot({ path: OUT + '/settings.png' });
await gm.screenshot({ path: OUT + '/settings-top.png', clip: { x: 0, y: 0, width: 1440, height: 200 } });
console.log('errors', errors);
await browser.close();
