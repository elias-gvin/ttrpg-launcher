// Throwaway: "Speaker big" with a screen or the board (two equal boxes). node test/_pair.mjs <people> [wide]
import { BASE, sleep, until, launch, makeOpen, click, has, phase, tiles, setupGame } from './_lib.mjs';
import { mkdirSync } from 'node:fs';

const PEOPLE = Number(process.argv[2] ?? 4);
const WIDE = process.argv.includes('wide');
const W = 1440, H = 900;
const OUT = '/tmp/layouts2';
mkdirSync(OUT, { recursive: true });
const names = ['Ann', 'Bob', 'Cid', 'Dee', 'Eve', 'Fay'].slice(0, PEOPLE - 1);
const errors = [];
const browser = await launch({ audio: '/tmp/qm/tone.wav' });
const open = makeOpen(browser, errors);

const gm = await open('gm', `${BASE}#store=test&fake=1&auto=1`, { own: false, w: W, h: H });
const links = await setupGame(gm, 'Pair ' + Math.random().toString(36).slice(2, 6), names);
await click(gm, '[data-act=start-session]');
await until('GM in', async () => (await phase(gm)) === 'in', 30000);
const pages = { GM: gm };
for (const n of names) pages[n] = await open(n, links[n] + '&auto=1', { w: W, h: H });
for (const n of names) await until(n + ' in', async () => (await phase(pages[n])) === 'in', 60000);
const ann = pages.Ann;
await until('Ann sees everyone', async () => (await tiles(ann)).filter((t) => t.playing).length === PEOPLE - 1, 120000);
console.log(`table up: ${PEOPLE} people${WIDE ? ', chat wide' : ''}`);

const mic = (who, on) => pages[who].evaluate((on) => {
  const b = document.querySelector('[data-kind=mic] .split-main');
  if ((b.getAttribute('aria-pressed') === 'true') !== on) b.click();
}, on);
const talk = async (who) => { for (const n of Object.keys(pages)) await mic(n, n === who); };
const showPick = async (act) => {
  await click(gm, '[data-act=show-menu]');
  await until('the menu', () => has(gm, '[data-menu=show]'), 3000);
  await click(gm, `[data-act=${act}]`);
};
async function setState(s) {
  await showPick(s === 'screen' ? 'share' : 'board-open');
  await until('state ' + s + ' on Ann', () => ann.evaluate((w) => {
    const sh = document.querySelector('[data-share-view]'), bd = document.querySelector('[data-board-view]');
    if (w === 'screen') return !!sh && !!sh.querySelector('video') && sh.querySelector('video').videoWidth > 0;
    return !!bd;
  }, s), 30000);
  await sleep(1500);
}
async function setLayout(page, l) {
  if ((await page.evaluate(() => document.querySelector('[data-act=settings-toggle]')?.getAttribute('aria-pressed'))) !== 'true') await click(page, '[data-act=settings-toggle]');
  await until('settings', () => has(page, `[data-layout-pick=${l}]`), 5000);
  await click(page, `[data-layout-pick=${l}]`);
  await click(page, '[data-act=chat-toggle]');
  await sleep(1200);
}

const measure = (page) => page.evaluate(() => {
  const r = (el) => { const b = el.getBoundingClientRect(); return { x: Math.round(b.left), y: Math.round(b.top), w: Math.round(b.width), h: Math.round(b.height) }; };
  const vis = (el) => { const cs = getComputedStyle(el); return cs.display !== 'none' && cs.visibility !== 'hidden' && el.getBoundingClientRect().width > 0; };
  const stageEl = document.querySelector('[data-layout]');
  const stage = r(stageEl);
  const tiles = [...stageEl.querySelectorAll('.tile')].filter((t) => !t.matches('.share') && !t.matches('[data-board-view]')).map((t) => ({ name: t.dataset.me ? 'ME' : (t.querySelector('.nameplate')?.textContent ?? '?'), box: r(t), vis: vis(t), big: !!t.closest('[data-slot=big]') }));
  const midEl = document.querySelector('[data-share-view], [data-board-view]');
  const mid = midEl ? { kind: midEl.dataset.shareView ? 'share-' + midEl.dataset.shareView : 'board-' + midEl.dataset.boardView, box: r(midEl) } : null;
  const slot = document.querySelector('[data-slot=big]');
  const slotBox = slot ? r(slot) : null;
  // The face picture inside the big tile: how much of the camera picture is cut off.
  const v = slot?.querySelector('video');
  let crop = null;
  if (v && v.videoWidth) {
    const fit = getComputedStyle(v).objectFit;
    const vb = v.getBoundingClientRect();
    const va = v.videoWidth / v.videoHeight, ba = vb.width / vb.height;
    crop = { fit, video: `${v.videoWidth}x${v.videoHeight}`, box: `${Math.round(vb.width)}x${Math.round(vb.height)}`, shownPct: fit === 'cover' ? Math.round(100 * Math.min(va, ba) / Math.max(va, ba)) : 100 };
  }
  const ov = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  const problems = [];
  for (const t of tiles) {
    if (!t.vis) problems.push(`${t.name} hidden`);
    else {
      const b = t.box;
      if (b.x < 0 || b.y < 0 || b.x + b.w > innerWidth + 1 || b.y + b.h > innerHeight + 1) problems.push(`${t.name} outside window ${JSON.stringify(b)}`);
      if (b.x < stage.x - 1 || b.y < stage.y - 1 || b.x + b.w > stage.x + stage.w + 1 || b.y + b.h > stage.y + stage.h + 1) problems.push(`${t.name} outside stage`);
      if (b.w < 100) problems.push(`${t.name} tiny ${b.w}x${b.h}`);
    }
  }
  if (mid) {
    const b = mid.box;
    if (b.x < stage.x - 1 || b.y < stage.y - 1 || b.x + b.w > stage.x + stage.w + 1 || b.y + b.h > stage.y + stage.h + 1) problems.push(`${mid.kind} outside stage`);
  }
  for (let i = 0; i < tiles.length; i++) for (let j = i + 1; j < tiles.length; j++) if (tiles[i].vis && tiles[j].vis && ov(tiles[i].box, tiles[j].box) > 4) problems.push(`${tiles[i].name} overlaps ${tiles[j].name}`);
  if (mid) for (const t of tiles) if (t.vis && ov(t.box, mid.box) > 4) problems.push(`${t.name} covers the ${mid.kind}`);
  const scroll = document.documentElement.scrollWidth > innerWidth || document.documentElement.scrollHeight > innerHeight
    || [...document.querySelectorAll('.stage-area, [data-layout], main')].some((e) => e.scrollHeight > e.clientHeight + 1 || e.scrollWidth > e.clientWidth + 1);
  if (scroll) problems.push('scroll bar / overflow');
  // The pair: same size, shared thing first (left or above), the speaker second.
  const pair = stageEl.dataset.pair ?? null;
  if (!pair) problems.push('no data-pair');
  if (mid && slotBox) {
    if (Math.abs(mid.box.w - slotBox.w) > 2 || Math.abs(mid.box.h - slotBox.h) > 2) problems.push(`boxes differ: ${mid.box.w}x${mid.box.h} vs ${slotBox.w}x${slotBox.h}`);
    const second = pair === 'row' ? slotBox.x >= mid.box.x + mid.box.w - 1 : slotBox.y >= mid.box.y + mid.box.h - 1;
    if (!second) problems.push('speaker is not the second box');
  } else problems.push('missing ' + (mid ? 'big slot' : 'shared thing'));
  const big = tiles.find((t) => t.big);
  const chat = document.querySelector('[data-chat], [data-settings]');
  return {
    layout: stageEl.dataset.layout, pair, big: big?.name ?? null, stage, mid, slotBox, crop,
    n: tiles.length, strip: [...new Set(tiles.filter((t) => !t.big).map((t) => `${t.box.w}x${t.box.h}`))].join(','),
    chatW: chat ? Math.round(chat.getBoundingClientRect().width) : 0, problems,
  };
});

let bad = 0;
async function record(label, page, who) {
  const m = await measure(page);
  const file = `${OUT}/${PEOPLE}p_${label}${WIDE ? '_wide' : ''}_${who}.png`;
  await page.screenshot({ path: file });
  if (m.problems.length) bad++;
  const pct = (b) => `${Math.round(100 * b.w / m.stage.w)}%w ${Math.round(100 * b.h / m.stage.h)}%h`;
  console.log(`${PEOPLE}p ${(label + (WIDE ? '_wide' : '')).padEnd(22)} ${who.padEnd(3)} mode=${m.layout} pair=${m.pair} stage=${m.stage.w}x${m.stage.h} chat=${m.chatW} `
    + `${m.mid?.kind} ${m.mid?.box.w}x${m.mid?.box.h} (${m.mid ? pct(m.mid.box) : '-'}) big=${m.big} ${m.slotBox?.w}x${m.slotBox?.h}`
    + ` face=${m.crop ? `${m.crop.fit} ${m.crop.video} in ${m.crop.box}, ${m.crop.shownPct}% shown` : '-'} strip=${m.n - (m.big ? 1 : 0)} [${m.strip}] ${m.problems.length ? 'PROBLEMS: ' + m.problems.join('; ') : 'ok'}`);
  return m;
}

if (WIDE) {
  for (const p of [ann, gm]) await p.evaluate(() => localStorage.setItem('table.chat.width', '860'));
  for (const p of [ann, gm]) { await click(p, '[data-act=chat-toggle]'); await sleep(300); await click(p, '[data-act=chat-toggle]'); }
  await sleep(800);
}
for (const p of [ann, gm]) await setLayout(p, 'speaker');

// Who talks, in turn: two people other than both watchers where there are any.
const talkers = PEOPLE >= 4 ? ['Bob', 'Cid'] : PEOPLE === 3 ? ['Bob', 'GM'] : ['GM', 'Ann'];
for (const s of ['screen', 'board']) {
  await setState(s);
  const seen = { ann: [], gm: [] };
  for (const who of talkers) {
    await talk(who);
    await sleep(3500);
    seen.ann.push((await record(`${s}_${who}-talks`, ann, 'ann')).big);
    seen.gm.push((await record(`${s}_${who}-talks`, gm, 'gm')).big);
  }
  await talk(null);
  for (const [k, list] of Object.entries(seen)) console.log(`  ${s}: on ${k}'s page the big tile went ${list.join(' -> ')}${new Set(list).size > 1 ? ' (changed)' : ' (did not change)'}`);
}
console.log(`${bad} pages with problems; page errors:`, errors.slice(0, 10));
await browser.close();
