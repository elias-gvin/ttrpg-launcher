// Throwaway: the GM's page fails to load the dice library once; the next roll must work.
// BASE=... node test/_dice_retry.mjs
import { sleep, until, launch, makeOpen, click, fill, submit, has, phase, setupGame, BASE } from './_lib.mjs';
const errors = [];
const browser = await launch({ realCam: false });
const open = makeOpen(browser, errors);
const gm = await open('gm', `${BASE}#store=test&fake=1&auto=1`, { own: false, w: 1440, h: 900 });
await setupGame(gm, 'Dice ' + Math.random().toString(36).slice(2, 6), []);
await click(gm, '[data-act=start-session]');
await until('GM in', async () => (await phase(gm)) === 'in', 30000);
let block = true, blocked = 0;
await gm.setRequestInterception(true);
gm.on('request', (r) => { if (block && /\/assets\/bundle-[^/]*\.js$/.test(r.url())) { blocked++; r.abort(); } else r.continue(); });
if ((await gm.evaluate(() => document.querySelector('[data-act=chat-toggle]')?.getAttribute('aria-pressed'))) !== 'true') await click(gm, '[data-act=chat-toggle]');
await until('chat', () => has(gm, '[data-chat-input]'), 5000);
const items = () => gm.evaluate(() => [...document.querySelectorAll('[data-chat-item]')].map((e) => ({ kind: e.dataset.chatItem, text: e.textContent })));
const say = async (t) => { await fill(gm, '[data-chat-input]', t); await submit(gm, '[data-chat-input]'); };
await say('/r 1d6'); await sleep(3000);
console.log('blocked requests', blocked, 'after the first roll:', JSON.stringify((await items()).slice(-1)));
block = false;
await say('/r 1d6'); await sleep(3000);
const all = await items();
console.log('after the second roll:', JSON.stringify(all.slice(-1)), 'rolls shown:', all.filter((m) => m.kind === 'roll').length);
console.log('errors', JSON.stringify(errors));
await browser.close();
