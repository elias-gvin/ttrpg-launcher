// Throwaway: Part D. node test/_layouts.mjs <people> [layouts] [states] [speakertest]
import { BASE, sleep, until, launch, makeOpen, click, has, phase, tiles, setupGame } from './_lib.mjs';

const PEOPLE = Number(process.argv[2] ?? 4);
const LAYOUTS = (process.argv[3] ?? 'speaker,auto,side,top,grid').split(',');
const STATES = (process.argv[4] ?? 'none,screen,board').split(',');
const SPEAKER_TEST = process.argv.includes('speakertest');
const WIDE = process.argv.includes('wide');
const W = 1440, H = 900;
const names = ['Ann', 'Bob', 'Cid', 'Dee', 'Eve', 'Fay', 'Gus'].slice(0, PEOPLE - 1);
const errors = [];
const browser = await launch();
const open = makeOpen(browser, errors);

const gm = await open('gm', `${BASE}#store=test&fake=1&auto=1`, { own: false, w: W, h: H });
const links = await setupGame(gm, 'Layout ' + Math.random().toString(36).slice(2, 6), names);
await click(gm, '[data-act=start-session]');
await until('GM in', async () => (await phase(gm)) === 'in', 30000);
const pages = {};
for (const n of names) pages[n] = await open(n, links[n] + '&auto=1', { w: W, h: H });
for (const n of names) await until(n + ' in', async () => (await phase(pages[n])) === 'in', 60000);
const ann = pages.Ann;
await until('Ann sees everyone', async () => (await tiles(ann)).filter((t) => t.playing).length === PEOPLE - 1, 90000);
console.log(`table up: ${PEOPLE} people`);

const mic = (page, on) => page.evaluate((on) => {
  const b = document.querySelector('[data-kind=mic] .split-main');
  if ((b.getAttribute('aria-pressed') === 'true') !== on) b.click();
}, on);
const showPick = async (act) => {
  await click(gm, '[data-act=show-menu]');
  await until('the menu', () => has(gm, '[data-menu=show]'), 3000);
  await click(gm, `[data-act=${act}]`);
};
async function setState(s) {
  if (s === 'none') await showPick('show-nothing').catch(() => undefined);
  if (s === 'screen') await showPick('share');
  if (s === 'board') await showPick('board-open');
  const want = s === 'none' ? null : s === 'screen' ? 'share' : 'board';
  await until('state ' + s + ' on Ann', () => ann.evaluate((w) => {
    const sh = document.querySelector('[data-share-view]'), bd = document.querySelector('[data-board-view]');
    if (w === null) return !sh && !bd;
    if (w === 'share') return !!sh && !!sh.querySelector('video') && sh.querySelector('video').videoWidth > 0;
    return !!bd;
  }, want), 30000);
  await sleep(1500);
}
async function setLayout(page, l) {
  if ((await page.evaluate(() => document.querySelector('[data-act=settings-toggle]')?.getAttribute('aria-pressed'))) !== 'true') await click(page, '[data-act=settings-toggle]');
  await until('settings', () => has(page, `[data-layout-pick=${l}]`), 5000);
  await click(page, `[data-layout-pick=${l}]`);
  await click(page, '[data-act=chat-toggle]'); // back to the chat, as at a real table
  await sleep(1200);
}

/** Boxes and verdicts for one page. */
const measure = (page) => page.evaluate(() => {
  const r = (el) => { const b = el.getBoundingClientRect(); return { x: Math.round(b.left), y: Math.round(b.top), w: Math.round(b.width), h: Math.round(b.height) }; };
  const vis = (el) => { const cs = getComputedStyle(el); return cs.display !== 'none' && cs.visibility !== 'hidden' && el.getBoundingClientRect().width > 0; };
  const stageEl = document.querySelector('[data-layout]');
  const stage = r(stageEl);
  const tiles = [...stageEl.querySelectorAll('.tile')].filter((t) => !t.matches('.share') && !t.matches('[data-board-view]')).map((t) => ({ name: t.dataset.me ? 'ME' : (t.querySelector('.nameplate')?.textContent ?? '?'), box: r(t), vis: vis(t), big: !!t.closest('[data-slot=big]') }));
  const midEl = document.querySelector('[data-share-view], [data-board-view]');
  const mid = midEl ? { kind: midEl.dataset.shareView ? 'share-' + midEl.dataset.shareView : 'board-' + midEl.dataset.boardView, box: r(midEl) } : null;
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
  for (let i = 0; i < tiles.length; i++) for (let j = i + 1; j < tiles.length; j++) if (tiles[i].vis && tiles[j].vis && ov(tiles[i].box, tiles[j].box) > 4) problems.push(`${tiles[i].name} overlaps ${tiles[j].name}`);
  if (mid) for (const t of tiles) if (t.vis && ov(t.box, mid.box) > 4) problems.push(`${t.name} covers the ${mid.kind}`);
  const scroll = document.documentElement.scrollWidth > innerWidth || document.documentElement.scrollHeight > innerHeight
    || [...document.querySelectorAll('.stage-area, [data-layout], main')].some((e) => e.scrollHeight > e.clientHeight + 1 || e.scrollWidth > e.clientWidth + 1);
  if (scroll) problems.push('scroll bar / overflow');
  if (mid && mid.kind.endsWith('big')) {
    const fw = mid.box.w / stage.w, fh = mid.box.h / stage.h;
    if (fw < 0.5 && fh < 0.5) problems.push(`shared thing small: ${Math.round(fw * 100)}% x ${Math.round(fh * 100)}% of the stage`);
  }
  const big = tiles.find((t) => t.big);
  const chat = document.querySelector('[data-chat], [data-settings]');
  return {
    layout: stageEl.dataset.layout, speaker: stageEl.dataset.speaker === '1', big: big?.name ?? null,
    stage, mid, n: tiles.length, tileSizes: [...new Set(tiles.map((t) => `${t.box.w}x${t.box.h}`))].join(','),
    chatW: chat ? Math.round(chat.getBoundingClientRect().width) : 0, problems,
  };
});

const results = [];
async function record(label, page, who) {
  const m = await measure(page);
  const file = `/tmp/layouts/${PEOPLE}p_${label}_${who}.png`;
  await page.screenshot({ path: file });
  const midTxt = m.mid ? `${m.mid.kind} ${m.mid.box.w}x${m.mid.box.h} (${Math.round(100 * m.mid.box.w / m.stage.w)}%w ${Math.round(100 * m.mid.box.h / m.stage.h)}%h)` : '-';
  console.log(`${PEOPLE}p ${label.padEnd(22)} ${who.padEnd(3)} mode=${m.layout}${m.speaker ? '+speaker' : ''} big=${m.big ?? '-'} stage=${m.stage.w}x${m.stage.h} chat=${m.chatW} mid=${midTxt} tiles=${m.n} [${m.tileSizes}] ${m.problems.length ? 'PROBLEMS: ' + m.problems.join('; ') : 'ok'}`);
  results.push({ label, who, ...m });
}

if (WIDE) {
  for (const p of [ann, gm]) await p.evaluate(() => localStorage.setItem('table.chat.width', '860'));
  for (const p of [ann, gm]) { await click(p, '[data-act=chat-toggle]'); await sleep(300); await click(p, '[data-act=chat-toggle]'); }
  await sleep(800);
}

if (SPEAKER_TEST) {
  for (const p of [ann, gm]) await setLayout(p, 'speaker');
  for (const n of names) await mic(pages[n], false);
  await sleep(2500);
  await record('speaker_nobody-talks', ann, 'ann');
  const others = names.filter((n) => n !== 'Ann');
  const sequence = [...others.slice(0, 2), 'Ann'];
  for (const who of sequence) {
    for (const n of names) await mic(pages[n], n === who);
    const t0 = Date.now();
    let annMs = null, gmMs = null;
    while (Date.now() - t0 < 6000 && (annMs === null || gmMs === null)) {
      const [a, g] = await Promise.all([measure(ann), measure(gm)]);
      if (annMs === null && a.big?.includes(who)) annMs = Date.now() - t0;
      if (gmMs === null && g.big?.includes(who)) gmMs = Date.now() - t0;
      await sleep(150);
    }
    const lit = (pg) => pg.evaluate(() => [...document.querySelectorAll('.tile[data-speaking]')].map((t) => t.dataset.me ? 'ME' : t.querySelector('.nameplate')?.textContent).join(','));
    const micFlags = (pg) => pg.evaluate(() => [...document.querySelectorAll('.tile:not([data-me]) .nameplate')].map((t) => t.textContent).join(','));
    console.log(`  outlined now: Ann sees [${await lit(ann)}], GM sees [${await lit(gm)}]; Ann's nameplates: ${await micFlags(ann)}`);
    console.log(`  ${who} talks: big on Ann's page after ${annMs ?? 'never (6 s)'} ms, on GM's page after ${gmMs ?? 'never (6 s)'} ms`);
    await record(`speaker_${who}-talks`, ann, 'ann');
  }
  // A share while someone talks.
  for (const n of names) await mic(pages[n], n === others[0]);
  for (const s of ['screen', 'board', 'none']) {
    await setState(s);
    await record(`speaker_${s}_${others[0]}-talks`, ann, 'ann');
    await record(`speaker_${s}_${others[0]}-talks`, gm, 'gm');
  }
  for (const n of names) await mic(pages[n], false);
}

for (const s of STATES) {
  await setState(s);
  for (const l of LAYOUTS) {
    await setLayout(ann, l);
    await setLayout(gm, l);
    const label = `${l}_${s}${WIDE ? '_wide' : ''}`;
    await record(label, ann, 'ann');
    await record(label, gm, 'gm');
  }
}
console.log('page errors:', errors.slice(0, 10));
await browser.close();
