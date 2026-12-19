// Throwaway: what the players have while the GM is away, and how the GM comes back.
// BASE=... node test/_gmleave.mjs <players 1|2> <close|reload|settings|offline>
import { sleep, until, launch, makeOpen, click, fill, submit, has, text, attr, phase, tiles, setupGame, BASE } from './_lib.mjs';
const N = Number(process.argv[2] ?? 1);
const HOW = process.argv[3] ?? 'close';
const names = ['Ann', 'Bob'].slice(0, N);
const errors = [];
const browser = await launch({ realCam: false });
const open = makeOpen(browser, errors);
const GMURL = `${BASE}#store=test&auto=1`;
let gm = await open('gm', GMURL, { own: false, w: 1440, h: 900 });
const links = await setupGame(gm, 'Leave ' + Math.random().toString(36).slice(2, 6), names);
await click(gm, '[data-act=start-session]');
await until('GM in', async () => (await phase(gm)) === 'in', 30000);
const P = {};
for (const n of names) P[n] = await open(n, links[n] + '&auto=1', { w: 1280, h: 760 });
for (const n of names) await until(n + ' in', async () => (await phase(P[n])) === 'in', 60000);
for (const n of names) await until(n + ' sees all', async () => (await tiles(P[n])).filter((t) => t.playing).length === N, 90000);
const ann = P.Ann, bob = P.Bob;
const log = (...a) => console.log(...a);

// ---- helpers
const chatOpen = async (p) => { if ((await attr(p, '[data-act=chat-toggle]', 'aria-pressed')) !== 'true') await click(p, '[data-act=chat-toggle]'); await until('chat', () => has(p, '[data-chat-input]'), 5000); };
const say = async (p, t) => {
  await chatOpen(p);
  if (await p.evaluate(() => document.querySelector('[data-chat-input]').disabled)) return 'input disabled';
  await fill(p, '[data-chat-input]', t); await submit(p, '[data-chat-input]'); return 'sent';
};
const chatItems = (p) => p.evaluate(() => [...document.querySelectorAll('[data-chat-item]')].map((e) => ({ kind: e.dataset.chatItem, from: e.dataset.from ?? '', total: e.dataset.total ?? null, text: e.textContent })));
const shows = async (p, part) => (await chatItems(p)).some((m) => m.text.includes(part));
const banners = (p) => p.evaluate(() => [...document.querySelectorAll('.banner')].map((b) => b.textContent.trim()));
const notSent = (p) => p.evaluate(() => (document.querySelector('[data-chat]')?.innerText ?? '').match(/Not sent[^\n]*/)?.[0] ?? null);
const openFiles = async (p) => { if ((await attr(p, '[data-act=files-toggle]', 'aria-pressed')) !== 'true') await click(p, '[data-act=files-toggle]'); await until('files', () => has(p, '[data-files]'), 5000); };
const typeNote = (p, v) => p.evaluate((v) => { const el = document.querySelector('[data-file-text]'); if (!el) throw new Error('no note open'); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); }, v);
const saveState = async (p) => ({ state: await attr(p, '[data-file-save]', 'data-file-save'), says: (await text(p, '[data-file-save]')).trim() });
const listed = (p) => p.evaluate(() => { const l = document.querySelector('[data-files-list]'); if (!l) return 'no list'; if (l.dataset.filesList === 'loading') return 'loading'; return [...l.querySelectorAll('[data-file]')].map((r) => r.dataset.file).join(','); });
const music = (p) => p.evaluate(() => { const a = document.querySelector('audio[data-music-sound]'); const t = a?.srcObject?.getAudioTracks?.()[0]; return !!a && !a.paused && t?.readyState === 'live'; });
const share = (p) => p.evaluate(() => { const v = document.querySelector('[data-share-view] video'); return !!v && v.videoWidth > 0 && !v.paused && v.srcObject?.getVideoTracks()[0]?.readyState === 'live'; });
/** Inbound bytes per remote person over ms, by tile name (video and audio). */
const flows = (p, ms = 2500) => p.evaluate(async (ms) => {
  const nameOf = (pc) => {
    for (const r of pc.getReceivers()) {
      if (r.track?.kind !== 'video') continue;
      for (const v of document.querySelectorAll('.tile video')) if (v.srcObject?.getTracks().some((x) => x.id === r.track.id)) return v.closest('.tile').querySelector('.nameplate')?.textContent.replace('🔇', '') ?? '?';
    }
    return null;
  };
  const read = async () => { const out = new Map(); for (const pc of window.__pcs) { if (pc.connectionState === 'closed') continue; const n = nameOf(pc); if (!n) continue; let a = 0, v = 0; for (const r of (await pc.getStats()).values()) if (r.type === 'inbound-rtp') { if (r.kind === 'audio') a += r.bytesReceived; else v += r.bytesReceived; } const o = out.get(n) ?? { a: 0, v: 0 }; out.set(n, { a: o.a + a, v: o.v + v }); } return out; };
  const a = await read(); await new Promise((r) => setTimeout(r, ms)); const b = await read();
  const res = {}; for (const [n, x] of b) { const y = a.get(n) ?? { a: 0, v: 0 }; res[n] = { audioKbps: Math.round((x.a - y.a) * 8 / ms), videoKbps: Math.round((x.v - y.v) * 8 / ms) }; }
  return res;
}, ms);
const seesPlaying = async (p) => (await tiles(p)).filter((t) => t.playing).map((t) => t.name.replace('🔇', '')).join(',');

// ---- before: a note open and saved, chat history, music, a shared screen
await openFiles(ann);
await until('Ann\'s list', async () => !['loading', 'no list'].includes(await listed(ann)), 15000);
await click(ann, '[data-act=file-new-note]');
await until('name field', () => has(ann, '[data-files-newname]'), 3000);
await fill(ann, '[data-files-newname]', 'Sheet');
await click(ann, '[data-act=file-create]');
await until('editor', () => has(ann, '[data-file-text]'), 15000);
await typeNote(ann, 'before');
await until('saved', async () => (await saveState(ann)).state === 'saved', 15000);
// Files to the side so the chat can open too.
if ((await attr(ann, '[data-files]', 'data-files-size')) === 'wide') await click(ann, '[data-act=files-size]');
await say(ann, 'hello before');
for (const p of [gm, ...Object.values(P)]) await until('chat before', () => shows(p, 'hello before'), 15000);
// Music from the GM's first input.
await click(gm, '[data-act=music-menu]'); await until('music menu', () => has(gm, '[data-act=music-device]'), 5000); await sleep(500);
await click(gm, '[data-act=music-device]');
await until('music on Ann', () => music(ann), 30000);
// Share the screen.
await click(gm, '[data-act=show-menu]'); await until('show menu', () => has(gm, '[data-menu=show]'), 3000); await click(gm, '[data-act=share]');
await until('share on Ann', () => share(ann), 30000);
await openFiles(ann); await sleep(1500);
const controlNoteKept = await has(ann, '[data-file-text]');
if (!controlNoteKept) { await click(ann, '[data-file="Sheet.md"] [data-act=file-open]'); await until('note again', () => has(ann, '[data-file-text]'), 10000); }
log('CONTROL (GM present): note still open after chat and back to files:', controlNoteKept);
for (const p of [gm, ...Object.values(P)]) await chatOpen(p);
const chatBefore = { gm: (await chatItems(gm)).length, ...Object.fromEntries(await Promise.all(names.map(async (n) => [n, (await chatItems(P[n])).length]))) };
log('BEFORE flows Ann', JSON.stringify(await flows(ann)), 'chat counts', JSON.stringify(chatBefore));

// ---- the GM goes away
const t0 = Date.now();
let cdp;
if (HOW === 'close') await gm.close();
else if (HOW === 'reload') await gm.reload({ waitUntil: 'domcontentloaded' }).catch((e) => log('reload err', e.message));
else if (HOW === 'settings') await click(gm, '[data-act=open-settings]');
else if (HOW === 'offline') { cdp = await gm.createCDPSession(); await cdp.send('Network.enable'); await cdp.send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 }); }
const noticeAt = {};
const tNotice = Date.now();
while (Date.now() - tNotice < (HOW === 'reload' ? 12000 : 20000)) {
  for (const n of names) if (noticeAt[n] === undefined && (await banners(P[n])).some((b) => b.includes('GM is not connected'))) noticeAt[n] = Date.now() - t0;
  if (names.every((n) => noticeAt[n] !== undefined)) break;
  if (HOW === 'reload' && (await gm.evaluate(() => document.querySelector('.table')?.dataset.phase).catch(() => null)) === 'in') break;
  await sleep(200);
}
log('NOTICE after ms', JSON.stringify(noticeAt), 'banners Ann:', JSON.stringify(await banners(ann)));

if (HOW !== 'reload') {
  // ---- what still works for the players while the GM is away
  const away = {};
  away.t = Date.now() - t0;
  away.annSeesPlaying = await seesPlaying(ann);
  away.annFlows = await flows(ann);
  if (bob) {
    away.bobSeesPlaying = await seesPlaying(bob);
    const r = await say(ann, 'chat while away');
    await sleep(3000);
    away.chatAnnToBob = { send: r, bobGotIt: await shows(bob, 'chat while away'), annShowsOwn: await shows(ann, 'chat while away'), annNote: await notSent(ann) };
  }
  const before = (await chatItems(ann)).filter((m) => m.kind === 'roll').length;
  const rr = await say(ann, '/r 1d6');
  await sleep(3000);
  away.dice = { send: rr, rollShownOnAnn: (await chatItems(ann)).filter((m) => m.kind === 'roll').length > before, annNote: await notSent(ann) };
  await openFiles(ann);
  await sleep(1500);
  away.filesList = await listed(ann);
  away.noteStillOpen = await has(ann, '[data-file-text]');
  if (!away.noteStillOpen) { await click(ann, '[data-file="Sheet.md"] [data-act=file-open]').catch((e) => { away.openErr = e.message; }); await sleep(3000); away.noteOpensAgain = await has(ann, '[data-file-text]'); }
  if (await has(ann, '[data-file-text]')) await typeNote(ann, 'typed while the GM was away');
  await sleep(6000);
  away.noteSave = await saveState(ann);
  away.music = await music(ann);
  away.share = await share(ann);
  log('AWAY', JSON.stringify(away));
}

// ---- the GM comes back
let tBack;
const back = {};
if (HOW === 'close') {
  await sleep(2000);
  tBack = Date.now();
  gm = await open('gm2', GMURL, { own: false, w: 1440, h: 900 });
  await sleep(8000);
  back.gmLandsOn = (await has(gm, '.table')) ? 'table:' + (await phase(gm)) : (await has(gm, '.settings-page')) ? 'game settings' : 'other';
  back.startButton = await has(gm, '[data-act=start-session]');
  back.goTable = await has(gm, '[data-act=go-table]');
  back.annBannersAfter8s = await banners(ann);
  tBack = Date.now();
  if (back.startButton) { back.pressed = 'Start session'; await click(gm, '[data-act=start-session]'); }
  else if (back.goTable) { back.pressed = 'Go to the table'; await click(gm, '[data-act=go-table]'); }
} else if (HOW === 'reload') {
  tBack = t0;
} else if (HOW === 'settings') {
  tBack = Date.now();
  await click(gm, '[data-act=show-table]');
} else if (HOW === 'offline') {
  const left = 30000 - (Date.now() - t0);
  if (left > 0) await sleep(left);
  tBack = Date.now();
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
}
const gmIn = await until('GM in again', async () => (await phase(gm)) === 'in', 90000).catch(() => null);
back.gmInAfterMs = gmIn === null ? 'never (90 s)' : Date.now() - tBack;
back.gmPageAt = (await has(gm, '.table')) ? 'table' : 'not table';
for (const n of names) {
  const ms = await until(n + ' notice gone', async () => !(await banners(P[n])).some((b) => b.includes('GM is not connected')), 90000).catch(() => null);
  back[n + 'NoticeGoneMs'] = ms === null ? 'still there after 90 s' : Date.now() - tBack;
  const s = await until(n + ' sees the GM', async () => (await tiles(P[n])).some((t) => t.playing && t.name.includes('GM')), 90000).catch(() => null);
  back[n + 'SeesGmMs'] = s === null ? 'not after 90 s' : Date.now() - tBack;
  back[n + 'Phase'] = await phase(P[n]);
}
await sleep(3000);
back.annFlows = await flows(ann);
back.music = await music(ann);
back.share = await share(ann);
back.gmMusicState = await attr(gm, '[data-act=music-menu]', 'data-music');
await openFiles(ann).catch(() => undefined); await sleep(1500);
back.filesList = await listed(ann);
back.noteOpen = await has(ann, '[data-file-text]');
back.noteText = await ann.evaluate(() => document.querySelector('[data-file-text]')?.value ?? null);
back.noteSave = await saveState(ann);
back.noteOpenAfterClick = back.noteOpen ? 'was open' : await (async () => { await click(ann, '[data-file="Sheet.md"] [data-act=file-open]').catch(() => undefined); await sleep(3000); return { open: await has(ann, '[data-file-text]'), text: await ann.evaluate(() => document.querySelector('[data-file-text]')?.value ?? null) }; })();
for (const p of [gm, ...Object.values(P)]) await chatOpen(p);
back.chatCounts = { gm: (await chatItems(gm)).length, ...Object.fromEntries(await Promise.all(names.map(async (n) => [n, (await chatItems(P[n])).length]))) };
back.gmHasHelloBefore = await shows(gm, 'hello before');
back.annHasHelloBefore = await shows(ann, 'hello before');
const r2 = await say(ann, 'chat after return');
await sleep(3000);
back.chatAfter = { send: r2, gmGotIt: await shows(gm, 'chat after return'), ...(bob ? { bobGotIt: await shows(bob, 'chat after return') } : {}) };
const nr = (await chatItems(ann)).filter((m) => m.kind === 'roll').length;
await say(ann, '/r 1d6'); await sleep(3000);
back.diceAfter = (await chatItems(ann)).filter((m) => m.kind === 'roll').length > nr;
back.timer = await text(gm, '.timer');
log('BACK', JSON.stringify(back));
log('page errors:', JSON.stringify(errors.slice(0, 8)));
await browser.close();
