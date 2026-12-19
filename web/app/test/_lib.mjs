// Throwaway helpers for measuring (not part of the test suite).
import puppeteer from 'puppeteer-core';

export const BASE = process.env.BASE ?? 'http://127.0.0.1:5199/';
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export async function until(what, fn, timeoutMs = 45000, stepMs = 250) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try { if (await fn()) return Date.now() - t0; } catch { /* not yet */ }
    await sleep(stepMs);
  }
  throw new Error('timed out: ' + what);
}

export async function launch({ realCam = true, audio = '/tmp/qm/mic.wav' } = {}) {
  return puppeteer.launch({
    executablePath: '/usr/bin/chromium',
    headless: true,
    protocolTimeout: 240000,
    args: [
      '--autoplay-policy=no-user-gesture-required',
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      ...(realCam ? ['--use-file-for-fake-video-capture=/tmp/qm/cam.y4m', '--use-file-for-fake-audio-capture=' + audio] : []),
      '--no-first-run',
      '--disable-background-timer-throttling',
      '--disable-backgrounding-occluded-windows',
      '--disable-renderer-backgrounding',
    ],
  });
}

export function makeOpen(browser, errors) {
  return async function open(label, url, { own = true, w = 1280, h = 760 } = {}) {
    const ctx = own ? await browser.createBrowserContext() : browser.defaultBrowserContext();
    const page = await ctx.newPage();
    await page.setViewport({ width: w, height: h });
    await page.evaluateOnNewDocument(() => {
      const Orig = window.RTCPeerConnection;
      window.__pcs = [];
      window.RTCPeerConnection = function (...a) { const pc = new Orig(...a); window.__pcs.push(pc); return pc; };
      window.RTCPeerConnection.prototype = Orig.prototype;
      Object.setPrototypeOf(window.RTCPeerConnection, Orig);
      const sink = HTMLMediaElement.prototype.setSinkId;
      window.__sink = [];
      if (sink) HTMLMediaElement.prototype.setSinkId = function (id) { window.__sink.push(id); return sink.call(this, id); };
      const AC = window.AudioContext;
      if (AC && AC.prototype.setSinkId) {
        const s2 = AC.prototype.setSinkId;
        AC.prototype.setSinkId = function (id) { window.__sink.push('ctx:' + id); return s2.call(this, id); };
      }
      const gum = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      window.__gum = [];
      navigator.mediaDevices.getUserMedia = (c) => { window.__gum.push(JSON.stringify(c)); return gum(c); };
      // A "screen" from the file camera, so a share can carry a hard 1280x720 picture.
      navigator.mediaDevices.getDisplayMedia = () => gum({ video: { width: 1280, height: 720 } });
    });
    page.on('pageerror', (e) => errors.push(label + ': ' + e.message));
    await page.goto(url);
    return page;
  };
}

export const click = (page, sel) => page.evaluate((s) => {
  const el = document.querySelector(s);
  if (!el) throw new Error('no element ' + s);
  el.click();
}, sel);
export const fill = (page, sel, value) => page.evaluate((s, v) => {
  const el = document.querySelector(s);
  if (!el) throw new Error('no element ' + s);
  const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v);
  el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
}, sel, value);
export const submit = (page, sel) => page.evaluate((s) => document.querySelector(s).closest('form').requestSubmit(), sel);
export const has = (page, sel) => page.evaluate((s) => !!document.querySelector(s), sel);
export const text = (page, sel) => page.evaluate((s) => document.querySelector(s)?.textContent ?? '', sel);
export const attr = (page, sel, name) => page.evaluate((s, n) => document.querySelector(s)?.getAttribute(n) ?? null, sel, name);
export const phase = (page) => attr(page, '.table', 'data-phase');
export const tiles = (page) => page.evaluate(() =>
  [...document.querySelectorAll('.tile:not([data-me])')].map((t) => ({
    name: t.querySelector('.nameplate')?.textContent ?? '',
    playing: (() => { const v = t.querySelector('video'); return !!v && v.videoWidth > 0 && !v.paused; })(),
  })));

/** Creates a game with players; returns links. GM page must be at the new-game form. */
export async function setupGame(gm, game, players) {
  await until('the new game form', () => has(gm, '[data-section=new-game] input'));
  await fill(gm, '[data-section=new-game] input', game);
  await submit(gm, '[data-section=new-game] input');
  await until('the game page', async () => (await text(gm, '[data-act=picker]')).includes(game));
  const links = {};
  for (const name of players) {
    await fill(gm, '[data-section=players] form input', name);
    await submit(gm, '[data-section=players] form input');
    await until(name + ' in the list', () => has(gm, `[data-player="${name}"]`));
    links[name] = await attr(gm, `[data-player="${name}"] [data-link]`, 'data-link');
  }
  links.guest = await attr(gm, '[data-guest=guest] [data-link]', 'data-link');
  links.watch = await attr(gm, '[data-guest=watch] [data-link]', 'data-link');
  links.rec = await attr(gm, '[data-section=record-all] [data-link]', 'data-link');
  return links;
}

/** Raw counters of every video sender and receiver of a page, tagged with the remote name where we can tell. */
export const snap = (page) => page.evaluate(async () => {
  const nameOfTrack = (id) => {
    for (const t of document.querySelectorAll('.tile, [data-share-view], video')) {
      const v = t.tagName === 'VIDEO' ? t : t.querySelector('video');
      const s = v?.srcObject;
      if (s && s.getTracks().some((x) => x.id === id)) {
        const tile = v.closest('.tile');
        return (tile?.querySelector('.nameplate')?.textContent ?? '') || (v.closest('[data-share-view]') ? 'SCREEN' : '?');
      }
    }
    return '?';
  };
  const out = [];
  let i = 0;
  for (const pc of window.__pcs) {
    i++;
    if (pc.connectionState === 'closed') continue;
    const stats = await pc.getStats();
    const senders = pc.getSenders().filter((s) => s.track?.kind === 'video');
    const recv = pc.getReceivers().filter((r) => r.track?.kind === 'video' && r.track.readyState === 'live');
    const caps = senders.map((s) => s.getParameters().encodings?.map((e) => ({ maxBitrate: e.maxBitrate, maxFramerate: e.maxFramerate, scale: e.scaleResolutionDownBy })));
    for (const r of stats.values()) {
      if (r.type === 'outbound-rtp' && r.kind === 'video') {
        const src = r.mediaSourceId ? stats.get(r.mediaSourceId) : null;
        out.push({ pc: i, dir: 'out', bytes: r.bytesSent, t: r.timestamp, w: r.frameWidth, h: r.frameHeight, fps: r.framesPerSecond, lim: r.qualityLimitationReason, caps, srcW: src?.width, srcH: src?.height, trackLabel: senders[0]?.track?.label });
      }
      if (r.type === 'inbound-rtp' && r.kind === 'video') {
        out.push({ pc: i, dir: 'in', bytes: r.bytesReceived, t: r.timestamp, w: r.frameWidth, h: r.frameHeight, fps: r.framesPerSecond, from: recv.map((x) => nameOfTrack(x.track.id)).join('|'), trackId: r.trackIdentifier });
      }
    }
  }
  return out;
});

/** Two snapshots `ms` apart; kbps per stream. */
export async function rates(page, ms = 10000) {
  const a = await snap(page);
  await sleep(ms);
  const b = await snap(page);
  return b.map((x) => {
    const y = a.find((z) => z.pc === x.pc && z.dir === x.dir);
    const kbps = y ? Math.round(((x.bytes - y.bytes) * 8) / (x.t - y.t)) : null;
    return { ...x, kbps };
  });
}
export const fmt = (r) => `${r.dir} pc${r.pc}${r.from ? ' from ' + r.from : ''} ${r.kbps}kbps ${r.w}x${r.h}@${r.fps ?? '-'}${r.lim ? ' lim=' + r.lim : ''}${r.caps ? ' cap=' + JSON.stringify(r.caps) : ''}`;
