// Automated check of N12: music from an input device or a browser tab.
// Needs the built site on http://127.0.0.1:5173 (npm run build && npm run preview)
// and a Chromium or Chrome on this machine.
//
//   node test/music.mjs
//   CHROME=/path/to/chromium node test/music.mjs
//   node test/music.mjs --show        with visible windows
//
// The GM page uses "store=test": a private folder inside the browser instead of a real
// folder, because a script cannot click through the browser's folder dialog.
//
// The music source is the browser's fake audio input (--use-fake-device-for-media-stream:
// a beep), and "a browser tab" is the page's own stereo tone (fake=1 in the GM's link),
// because a script cannot click through the browser's share picker. The sound itself is
// for ears, by day: these checks only see that it flows, how it is sent, and the controls.

import puppeteer from 'puppeteer-core';
import { existsSync } from 'node:fs';
import { execSync } from 'node:child_process';

const arg = (name, dflt) => {
  const i = process.argv.indexOf('--' + name);
  return i < 0 ? dflt : process.argv[i + 1] ?? true;
};
const SHOW = process.argv.includes('--show');
const BASE = arg('url', 'http://127.0.0.1:5173/');
const GAME = 'Music game ' + Math.random().toString(36).slice(2, 6);

function findChrome() {
  if (process.env.CHROME) return process.env.CHROME;
  for (const name of ['chromium', 'chromium-browser', 'google-chrome-stable', 'google-chrome', 'brave']) {
    try {
      const p = execSync('command -v ' + name, { encoding: 'utf8' }).trim();
      if (p && existsSync(p)) return p;
    } catch { /* try the next name */ }
  }
  throw new Error('No Chromium or Chrome found. Set CHROME=/path/to/browser');
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(what, fn, timeoutMs = 45000, stepMs = 200) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try { if (await fn()) return Date.now() - t0; } catch { /* not yet */ }
    await sleep(stepMs);
  }
  throw new Error('timed out: ' + what);
}

const outcome = [];
let stop = false;
async function check(title, fn, { needed = false } = {}) {
  if (stop) return;
  try {
    const note = await fn();
    outcome.push(true);
    console.log(`PASS  ${title}${note ? '  (' + note + ')' : ''}`);
  } catch (e) {
    outcome.push(false);
    console.log(`FAIL  ${title}  -> ${e.message}`);
    if (needed) { stop = true; console.log('STOPPED: the other checks need this one'); }
  }
}

const browser = await puppeteer.launch({
  executablePath: findChrome(),
  headless: !SHOW,
  args: [
    '--autoplay-policy=no-user-gesture-required',
    '--use-fake-ui-for-media-stream',
    // The GM's music input: Chrome's fake microphone (a beep) instead of a real device.
    '--use-fake-device-for-media-stream',
    '--no-first-run',
    '--disable-background-timer-throttling',
    '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding',
    ...(process.env.NO_SANDBOX ? ['--no-sandbox'] : []),
  ],
});

const errors = [];
const contexts = [];
/** A page in its own browser profile, like a separate person. */
async function open(label, url, own = true, init) {
  const ctx = own ? await browser.createBrowserContext() : browser.defaultBrowserContext();
  if (own) contexts.push(ctx);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(label + ': ' + e.message));
  await page.setViewport({ width: 1280, height: 760 });
  if (init) await page.evaluateOnNewDocument(init);
  await page.goto(url);
  return page;
}
const click = (page, sel) => page.evaluate((s) => {
  const el = document.querySelector(s);
  if (!el) throw new Error('no element ' + s);
  el.click();
}, sel);
/** Types into a React input without needing the tab to be in front. */
const fill = (page, sel, value) => page.evaluate((s, v) => {
  const el = document.querySelector(s);
  if (!el) throw new Error('no element ' + s);
  const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v);
  el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
}, sel, value);
const submit = (page, sel) => page.evaluate((s) => document.querySelector(s).closest('form').requestSubmit(), sel);
const has = (page, sel) => page.evaluate((s) => !!document.querySelector(s), sel);
const text = (page, sel) => page.evaluate((s) => document.querySelector(s)?.textContent ?? '', sel);
const attr = (page, sel, name) => page.evaluate((s, n) => document.querySelector(s)?.getAttribute(n) ?? null, sel, name);
const phase = (page) => attr(page, '.table', 'data-phase');
const left = (page) => attr(page, '[data-left]', 'data-left');
const test = (link, extra = '') => link + '&fake=1&auto=1' + extra;
const playerLinkOf = (name) => attr(gm, `[data-player="${name}"] [data-link]`, 'data-link');
const showSettings = () => click(gm, '[data-act=open-settings]');
const showTable = () => click(gm, '[data-act=start-session]');
const logText = () => sleep(800).then(() => gm.evaluate(async () => {
  const root = await navigator.storage.getDirectory();
  let out = '';
  async function walk(dir) {
    for await (const [name, h] of dir) {
      if (h.kind === 'directory') await walk(h);
      else if (name.endsWith('.jsonl')) out += await (await h.getFile()).text();
    }
  }
  await walk(root);
  return out;
}));

/** The GM's 🎵 menu: open it and click one of its entries. */
const musicPick = async (sel) => {
  await click(gm, '[data-act=music-menu]');
  await until('the music menu', () => has(gm, '[data-menu=music]'), 3000);
  // The menu lists the inputs again when it opens.
  await sleep(500);
  if (await gm.$eval(sel, el => el.closest('[data-music-other]')?.open === false)) {
    await click(gm, '[data-music-other] summary');
  }
  await click(gm, sel);
};
const musicState = () => attr(gm, '[data-act=music-menu]', 'data-music');
/** The music as a page plays it: present, playing, its own volume and mute. */
const music = (page) => page.evaluate(() => {
  const a = document.querySelector('audio[data-music-sound]');
  const t = a?.srcObject?.getAudioTracks?.()[0];
  return {
    bar: !!document.querySelector('[data-music-bar]'),
    playing: !!a && !a.paused && t?.readyState === 'live',
    volume: a?.volume ?? null,
    muted: a?.muted ?? null,
  };
});
/** The loudest sample of the music this page receives, over a second (0 to 1). */
const loudness = (page) => page.evaluate(async () => {
  const a = document.querySelector('audio[data-music-sound]');
  if (!a?.srcObject) return -1;
  const ctx = new AudioContext();
  const src = ctx.createMediaStreamSource(a.srcObject);
  const an = ctx.createAnalyser();
  an.fftSize = 2048;
  src.connect(an);
  const buf = new Float32Array(an.fftSize);
  let peak = 0;
  for (let i = 0; i < 25; i++) {
    await new Promise((r) => setTimeout(r, 60));
    an.getFloatTimeDomainData(buf);
    for (const s of buf) peak = Math.max(peak, Math.abs(s));
  }
  void ctx.close();
  return peak;
});

/** Keeps every connection a page makes in window.__pcs, to look at how the music comes in or goes out. */
const trackPcs = () => {
  const Orig = window.RTCPeerConnection;
  window.__pcs = [];
  window.RTCPeerConnection = function (...a) { const pc = new Orig(...a); window.__pcs.push(pc); return pc; };
  window.RTCPeerConnection.prototype = Orig.prototype;
};
/** How far apart the left and right of the music this page receives are, over a second (0: mono). */
const leftRight = (page) => page.evaluate(async () => {
  const a = document.querySelector('audio[data-music-sound]');
  if (!a?.srcObject) return -1;
  const ctx = new AudioContext();
  const src = ctx.createMediaStreamSource(a.srcObject);
  const split = ctx.createChannelSplitter(2);
  const l = ctx.createAnalyser();
  const r = ctx.createAnalyser();
  src.connect(split);
  split.connect(l, 0);
  split.connect(r, 1);
  const bl = new Float32Array(l.fftSize);
  const br = new Float32Array(r.fftSize);
  let diff = 0;
  for (let i = 0; i < 20; i++) {
    await new Promise((res) => setTimeout(res, 50));
    l.getFloatTimeDomainData(bl);
    r.getFloatTimeDomainData(br);
    for (let k = 0; k < bl.length; k++) diff = Math.max(diff, Math.abs(bl[k] - br[k]));
  }
  void ctx.close();
  return diff;
});

/**
 * The Opus fmtp parameters of a session description, as name -> value. Chrome writes a
 * description back with these sorted by name, so they are read one by one, not in order.
 */
const opusParams = (sdp) => {
  const pts = [...sdp.matchAll(/^a=rtpmap:(\d+) opus\/48000/gim)].map((m) => m[1]);
  const out = {};
  for (const pt of pts) {
    const line = sdp.split(/\r?\n/).find((l) => l.startsWith(`a=fmtp:${pt} `));
    for (const kv of (line?.slice(`a=fmtp:${pt} `.length) ?? '').split(';')) {
      const [k, v] = kv.split('=').map((x) => x.trim());
      if (k) out[k.toLowerCase()] = v;
    }
  }
  return out;
};
const isStereo = (sdp) => { const p = opusParams(sdp); return p.stereo === '1' && p['sprop-stereo'] === '1'; };
const isMusic = (sdp) => isStereo(sdp) && opusParams(sdp).maxaveragebitrate === '128000';

let gm, ann, bob, eye, rec;
try {
  // Every connection the GM's page makes, to look at how the music is sent. Given to open()
  // rather than added with a reload right after the first load: that reload can cut the
  // first write of the test folder's table.json short and leave it empty.
  gm = await open('gm', `${BASE}#store=test&fake=1&auto=1`, false, trackPcs);

  await check('a table with the GM, two players, a spectator and a recording link with sound', async () => {
    await until('the new game form', () => has(gm, '[data-section=new-game] input'));
    await fill(gm, '[data-section=new-game] input', GAME);
    await submit(gm, '[data-section=new-game] input');
    await until('the game page', async () => (await text(gm, '[data-act=picker]')).includes(GAME));
    for (const name of ['Ann', 'Bob']) {
      await fill(gm, '[data-section=players] form input', name);
      await submit(gm, '[data-section=players] form input');
      await until(name + ' in the list', () => has(gm, `[data-player="${name}"]`));
    }
    const annLink = await playerLinkOf('Ann');
    const bobLink = await playerLinkOf('Bob');
    const watchUrl = await attr(gm, '[data-guest=watch] [data-link]', 'data-link');
    await until('the recording section', () => has(gm, '[data-section=recording] [data-link]'), 5000);
    await fill(gm, '[data-rec-show]', 'faces');
    const recUrl = await attr(gm, '[data-section=recording] [data-link]', 'data-link');
    await showTable();
    await until('the GM at the table', async () => (await phase(gm)) === 'in', 30000);
    ann = await open('ann', test(annLink), true, trackPcs);
    bob = await open('bob', test(bobLink));
    eye = await open('eye', test(watchUrl, '&name=Eye'));
    rec = await open('rec', recUrl);
    for (const p of [ann, bob, eye]) await until('a page is let in', async () => (await phase(p)) === 'in');
    await until('the recording page is let in', async () => (await attr(rec, '.recorder', 'data-phase')) === 'in', 60000);
  }, { needed: true });

  await check('only the GM has the 🎵 menu; it lists the inputs and the browser tab', async () => {
    for (const p of [ann, eye]) if (await has(p, '[data-act=music-menu]')) throw new Error('someone else has the music button');
    for (const p of [gm, ann, eye]) if (await has(p, '[data-music-bar]')) throw new Error('a music bar before any music');
    await click(gm, '[data-act=music-menu]');
    await until('the music menu with inputs', async () => (await gm.$$('[data-act=music-device]')).length > 0, 5000);
    if (!(await has(gm, '[data-act=music-tab]'))) throw new Error('no "Music from a browser tab…"');
    const names = await gm.evaluate(() => [...document.querySelectorAll('[data-act=music-device]')].map((b) => b.textContent));
    if (await has(gm, '[data-music-no-device]')) throw new Error('missing optional device shown as a problem');
    if (!await has(gm, '[data-menu=music] button:first-of-type[data-act=music-tab]')) throw new Error('browser tab should be first');
    if (!await has(gm, '[data-menu=music] [data-music-other]:not([open])')) throw new Error('other inputs should start collapsed');
    if (await attr(gm, '[data-menu=music] .music-help', 'href') !== './guide/music/') throw new Error('music guide link missing');
    await click(gm, '[data-music-other] summary');
    if (!await has(gm, '[data-music-other][open] [data-act=music-device]')) throw new Error('other inputs should open');
    await click(gm, '[data-act=music-menu]');
    return names.join(', ');
  });

  let first;
  await check('the GM picks an input: everyone at the table, the spectator and the recording page play it', async () => {
    // The inputs are in the menu only while it is open.
    await click(gm, '[data-act=music-menu]');
    await until('the music menu', () => has(gm, '[data-act=music-device]'), 3000);
    // As in musicPick: the menu lists the inputs again when it opens.
    await sleep(500);
    first = await attr(gm, '[data-act=music-device]', 'data-device-id');
    await click(gm, '[data-act=music-menu]');
    if (!first) throw new Error('the first input has no device id');
    await musicPick(`[data-act=music-device][data-device-id="${first}"]`);
    await until('the GM sends music from a device', async () => (await musicState()) === 'device', 15000);
    for (const p of [ann, bob, eye]) await until('the music plays', async () => (await music(p)).playing, 30000);
    await until('the recording page plays it', () => rec.evaluate(() => [...document.querySelectorAll('[data-rec-sound]')]
      .some((a) => !a.paused && a.srcObject?.getAudioTracks()[0]?.readyState === 'live' && a.srcObject.getVideoTracks().length === 0)), 30000);
    // Chrome's fake input beeps about once a second, so a second of listening hears it. The
    // first second after the music starts playing can still be silent on a player's page
    // (seen in about one run in three), so listen again for a while, as the tab check does.
    let peak = 0;
    await until('Ann hears the music', async () => (peak = await loudness(ann)) > 0.005, 15000).catch(() => {
      throw new Error('Ann hears nothing: peak ' + peak);
    });
    if (!(await attr(gm, '[data-act=music-menu]', 'aria-label')).includes('Music is playing')) throw new Error('the button does not say the music is playing');
    if (await has(gm, 'audio[data-music-sound]')) throw new Error('the GM hears a new source by default');
    await click(gm, '[data-act=music-mute]');
    await until('the GM hears it after unmuting', async () => (await music(gm)).playing, 5000);
    await click(gm, '[data-act=music-mute]');
    await until('the GM muted only local playback', async () => !(await has(gm, 'audio[data-music-sound]')), 5000);
    return `peak ${peak.toFixed(3)}`;
  });

  await check('the music goes out as stereo Opus with a 128 kbps cap; the voices are left as they were', async () => {
    const out = await gm.evaluate(() => window.__pcs.filter((pc) => pc.connectionState === 'connected').map((pc) => ({
      sdp: pc.remoteDescription?.sdp ?? '',
      audio: pc.getSenders().filter((s) => s.track?.kind === 'audio').map((s) => ({ max: s.getParameters().encodings?.[0]?.maxBitrate ?? 0, settings: s.track.getSettings() })),
    })));
    const musicConns = out.filter((c) => isMusic(c.sdp));
    if (musicConns.length < 3) throw new Error(`${musicConns.length} music connections asked for stereo; expected the players, the spectator and the recording page`);
    if (!musicConns.every((c) => c.audio.length === 1 && c.audio[0].max === 128000)) throw new Error('caps: ' + JSON.stringify(musicConns.map((c) => c.audio)));
    // The voice connections stay as they were.
    if (out.some((c) => !isMusic(c.sdp) && (isStereo(c.sdp) || opusParams(c.sdp).maxaveragebitrate))) throw new Error('a voice connection was changed');
    return `${musicConns.length} music connections`;
  });

  await check('a player\'s own answer for the music asks for stereo (Chrome decodes by it); its voice answers do not', async () => {
    const out = await ann.evaluate(() => window.__pcs.filter((pc) => pc.connectionState === 'connected').map((pc) => ({
      sdp: pc.localDescription?.sdp ?? '',
      type: pc.localDescription?.type,
      video: pc.getReceivers().some((r) => r.track?.kind === 'video' && r.track.readyState === 'live'),
    })));
    const stereo = out.filter((c) => c.type === 'answer' && isStereo(c.sdp));
    if (stereo.length !== 1) throw new Error(`${stereo.length} of Ann's answers ask for stereo; expected 1 (the music)`);
    if (stereo[0].video) throw new Error('the stereo answer is for a connection with a picture, not the music');
    return `${out.length} connections`;
  });

  await check('a player: own volume and "Mute for me", on this device only and kept after a reload; no Stop', async () => {
    if (await has(ann, '[data-act=music-stop-bar]') || await has(ann, '[data-music-level]')) throw new Error('Ann can stop the music or set the sent level');
    await fill(ann, '[data-music-volume]', '0.3');
    await until('the volume follows', async () => Math.abs((await music(ann)).volume - 0.3) < 0.01, 3000);
    await click(ann, '[data-act=music-mute]');
    await until('muted for Ann', async () => (await music(ann)).muted === true, 3000);
    if ((await music(bob)).muted) throw new Error('Bob was muted too');
    if (!(await music(bob)).playing) throw new Error('Bob stopped hearing it');
    await ann.reload();
    await until('Ann is back with the music', async () => (await phase(ann)) === 'in' && (await music(ann)).bar, 60000);
    await until('still muted, at 0.3', async () => { const m = await music(ann); return m.muted === true && Math.abs(m.volume - 0.3) < 0.01; }, 30000);
    await click(ann, '[data-act=music-mute]');
    await until('Ann hears it again', async () => { const m = await music(ann); return m.playing && m.muted === false; }, 30000);
  });

  await check('☕ Away silences the music for that person; the GM away sends silence', async () => {
    await click(ann, '[data-act=away]');
    await until('muted while away', async () => (await music(ann)).muted === true, 3000);
    await click(ann, '[data-act=back]');
    await until('back', async () => (await music(ann)).muted === false, 3000);
    await click(gm, '[data-act=away]');
    await sleep(1500);
    const quiet = await loudness(bob);
    await click(gm, '[data-act=back]');
    if (!(quiet < 0.002)) throw new Error('Bob still hears music while the GM is away: ' + quiet);
    await until('music again after the GM is back', async () => (await loudness(bob)) > 0.005, 10000);
  });

  await check('the level sent to everyone: down to 0 is silence for the players, back up is heard', async () => {
    await click(gm, '[data-act=music-menu]');
    await until('the menu', () => has(gm, '[data-menu=music] [data-music-level]'), 3000);
    await fill(gm, '[data-menu=music] [data-music-level]', '0');
    await click(gm, '[data-act=music-menu]');
    await sleep(800);
    const quiet = await loudness(bob);
    if (!(quiet < 0.002)) throw new Error('still heard at level 0: ' + quiet);
    await fill(gm, '[data-music-bar] [data-music-level]', '1');
    await until('heard again', async () => (await loudness(bob)) > 0.005, 10000);
    return `peak at 0: ${quiet.toFixed(4)}`;
  });

  await check('"Music from a browser tab…" replaces the device for everyone', async () => {
    await musicPick('[data-act=music-tab]');
    await until('the GM sends a tab', async () => (await musicState()) === 'tab', 15000);
    if (!(await has(gm, '[data-music-from-tab]'))) throw new Error('the GM\'s bar does not say the tab plays itself');
    if (await has(gm, 'audio[data-music-sound]')) throw new Error('the GM\'s page plays the tab again');
    for (const p of [ann, bob, eye]) await until('the tab\'s music plays', async () => (await music(p)).playing && (await loudness(p)) > 0.005, 30000);
    // The test tab's tone differs per ear: a player decoding in mono would hear the same on both.
    const lr = await leftRight(ann);
    if (!(lr > 0.01)) throw new Error('left and right are the same for Ann (mono?): ' + lr);
    // Back to the input the GM picked first, which the menu now marks.
    await musicPick(`[data-act=music-device][data-device-id="${first}"]`);
    await until('the device again', async () => (await musicState()) === 'device', 15000);
    for (const p of [ann, bob]) await until('the music plays', async () => (await music(p)).playing, 30000);
  });

  await check('the GM page closes while music plays from an input: opened again, the music plays again by itself (2026-12-19)', async () => {
    await gm.close();
    gm = await open('gm (opened again)', `${BASE}#store=test&fake=1&auto=1`, false, trackPcs);
    await until('the GM at the table again by itself', async () => (await phase(gm)) === 'in', 60000);
    const t0 = Date.now();
    await until('the GM sends the input again', async () => (await musicState()) === 'device', 30000);
    for (const p of [ann, bob]) await until('the music plays again', async () => (await music(p)).playing, 60000);
    if (await has(gm, '[data-music-lost]')) throw new Error('the GM was told the music stopped although it came back');
    return `playing for the players ${Date.now() - t0} ms after the GM was at the table`;
  });

  await check('Stop: the bar goes away everywhere; the log has the music on and off', async () => {
    await click(gm, '[data-act=music-stop-bar]');
    await until('off', async () => (await musicState()) === 'off', 5000);
    for (const p of [gm, ann, bob, eye]) await until('no music bar', async () => !(await music(p)).bar, 15000);
    const lines = (await logText()).split('\n').filter((l) => l.includes('"type":"music"')).map((l) => JSON.parse(l));
    if (lines[0]?.action !== 'start' || lines[0]?.source !== 'device' || lines.at(-1)?.action !== 'end') throw new Error('music lines in the log: ' + JSON.stringify(lines));
  });

  await check('ending the session while music plays ends it cleanly', async () => {
    await musicPick('[data-act=music-device]');
    await until('the music plays', async () => (await music(ann)).playing, 30000);
    await click(gm, '[data-act=end]');
    await click(gm, '[data-act=end-yes]');
    for (const p of [gm, ann, bob]) await until('idle table', () => has(p, '.table[data-session=idle]'), 15000);
    await until('spectator sees End', async () => (await left(eye)) === 'ended', 15000);
    const lines = (await logText()).split('\n').filter((l) => l.includes('"type":"music"')).map((l) => JSON.parse(l).action);
    if (lines.at(-1) !== 'end') throw new Error('the log does not show the music ending: ' + JSON.stringify(lines));
  });
} catch (e) {
  console.log('STOPPED: ' + e.message);
} finally {
  if (errors.length) console.log('page errors:\n  ' + [...new Set(errors)].join('\n  '));
  await browser.close();
}

const TOTAL = 12;
console.log(`\n${outcome.filter(Boolean).length} of ${TOTAL} passed`);
process.exit(outcome.length === TOTAL && outcome.every(Boolean) ? 0 : 1);
