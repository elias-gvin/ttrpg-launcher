// M0: throwaway page that checks the VDO.Ninja SDK route.
// It is NOT the app. See web/docs/DEV-PLAN.md, "M0 · Proof that the SDK route works".
//
// One SDK object can publish only one stream (the SDK throws "Already publishing on this
// connection" otherwise), so this page uses one SDK object per stream it sends:
// camera (which also does all the viewing and data), screen, and music.

import VDONinjaSDK from '@vdoninja/sdk';

type SDK = InstanceType<typeof VDONinjaSDK>;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const roomEl = $<HTMLInputElement>('room');
const passEl = $<HTMLInputElement>('pass');
const nameEl = $<HTMLInputElement>('name');
const fakeEl = $<HTMLInputElement>('fake');
const joinBtn = $<HTMLButtonElement>('join');
const leaveBtn = $<HTMLButtonElement>('leave');
const screenBtn = $<HTMLButtonElement>('screen');
const musicBtn = $<HTMLButtonElement>('music');
const sendAllBtn = $<HTMLButtonElement>('sendAll');
const sendOneBtn = $<HTMLButtonElement>('sendOne');
const peerSel = $<HTMLSelectElement>('peer');
const stateEl = $('state');
const tilesEl = $('tiles');
const linkEl = $('link');
const statsEl = $('stats');
const logEl = $('log');

// ---------------------------------------------------------------------------
// Settings from the link: #room=...&pass=...&name=...&fake=1&auto=1
// (the fragment, so nothing is sent to the web host)
// ---------------------------------------------------------------------------
const params = new URLSearchParams(location.hash.slice(1));
roomEl.value = params.get('room') ?? 'ttrpg_m0_' + Math.random().toString(36).slice(2, 8);
passEl.value = params.get('pass') ?? 'm0test';
nameEl.value = params.get('name') ?? 'p' + Math.random().toString(36).slice(2, 5);
fakeEl.checked = params.get('fake') === '1';

// A stream ID that survives a reload of this tab, so "reload rejoins" can be checked.
const myId: string =
  sessionStorage.getItem('m0id') ?? 'u' + Math.random().toString(36).slice(2, 10);
sessionStorage.setItem('m0id', myId);
const SCREEN = '_screen';
const MUSIC = '_music';

function log(msg: string, cls = ''): void {
  const line = document.createElement('div');
  if (cls) line.className = cls;
  line.textContent = new Date().toLocaleTimeString() + '  ' + msg;
  logEl.append(line);
  logEl.scrollTop = logEl.scrollHeight;
  // Also on the console, so an automated run can read it.
  console.log('[m0] ' + msg);
}

// Results an automated run can read from the page.
const results = {
  joined: false,
  tracks: {} as Record<string, string[]>, // streamID -> kinds received
  dataFrom: {} as Record<string, number>, // sender name -> messages received
  privateFrom: {} as Record<string, number>,
  events: [] as string[],
  bitrate: null as unknown,
};
// Total video bitrate this page is sending right now, measured over two seconds.
async function outVideoKbps(): Promise<number | null> {
  const total = async (): Promise<number> => {
    if (!main) return 0;
    const all = await main.getStats();
    let bytes = 0;
    for (const reports of Object.values(all)) {
      for (const r of reports) {
        if (r.type === 'outbound-rtp' && (r.kind === 'video' || r.mediaType === 'video')) {
          bytes += Number(r.bytesSent ?? 0);
        }
      }
    }
    return bytes;
  };
  const a = await total();
  await new Promise((r) => setTimeout(r, 2000));
  const b = await total();
  return main ? Math.round(((b - a) * 8) / 2000) : null;
}
(window as unknown as { m0: unknown }).m0 = { results, myId, outVideoKbps };

// ---------------------------------------------------------------------------
// Media
// ---------------------------------------------------------------------------
function fakeCamera(label: string): MediaStream {
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 360;
  const ctx = canvas.getContext('2d')!;
  const hue = Math.floor(Math.random() * 360);
  let t = 0;
  setInterval(() => {
    t++;
    ctx.fillStyle = `hsl(${hue} 40% 20%)`;
    ctx.fillRect(0, 0, 640, 360);
    ctx.fillStyle = `hsl(${hue} 70% 60%)`;
    ctx.fillRect(((t * 6) % 700) - 60, 150, 60, 60);
    ctx.fillStyle = '#fff';
    ctx.font = '32px sans-serif';
    ctx.fillText(label + '  ' + t, 20, 50);
  }, 66);
  const stream = canvas.captureStream(15);
  const ac = new AudioContext();
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  gain.gain.value = 0.02;
  osc.frequency.value = 200 + Math.random() * 400;
  const dest = ac.createMediaStreamDestination();
  osc.connect(gain).connect(dest);
  osc.start();
  stream.addTrack(dest.stream.getAudioTracks()[0]);
  return stream;
}

async function camera(): Promise<MediaStream> {
  if (fakeEl.checked) return fakeCamera(nameEl.value);
  return navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true },
    video: { width: 1280, height: 720 },
  });
}

// ---------------------------------------------------------------------------
// Tiles: one per remote stream ID
// ---------------------------------------------------------------------------
const tiles = new Map<string, { el: HTMLElement; video: HTMLVideoElement; cap: HTMLElement }>();

function tile(streamID: string, title?: string) {
  let t = tiles.get(streamID);
  if (!t) {
    const el = document.createElement('div');
    el.className = 'tile';
    const video = document.createElement('video');
    video.autoplay = true;
    video.playsInline = true;
    video.srcObject = new MediaStream();
    const cap = document.createElement('div');
    cap.className = 'cap';
    el.append(video, cap);
    tilesEl.append(el);
    t = { el, video, cap };
    tiles.set(streamID, t);
  }
  if (title !== undefined) t.cap.innerHTML = '';
  if (title !== undefined) {
    const b = document.createElement('b');
    b.textContent = title;
    const s = document.createElement('span');
    s.textContent = streamID;
    t.cap.append(b, s);
  }
  return t;
}

function dropTile(streamID: string): void {
  tiles.get(streamID)?.el.remove();
  tiles.delete(streamID);
}

// ---------------------------------------------------------------------------
// SDK objects
// ---------------------------------------------------------------------------
function makeSDK(): SDK {
  return new VDONinjaSDK({
    password: passEl.value,
    // "vdo.ninja" so that ordinary VDO.Ninja view links can open our streams (item 4).
    salt: 'vdo.ninja',
  });
}

let main: SDK | null = null;
let screenSDK: SDK | null = null;
let musicSDK: SDK | null = null;
let myCamera: MediaStream | null = null;
const names = new Map<string, string>(); // streamID -> label
const uuidOf = new Map<string, string>(); // streamID -> peer uuid (viewer side)
const viewing = new Set<string>();

function isMine(streamID: string): boolean {
  return streamID === myId || streamID === myId + SCREEN || streamID === myId + MUSIC;
}

async function viewStream(streamID: string | null | undefined): Promise<void> {
  if (!main || !streamID || isMine(streamID) || viewing.has(streamID)) return;
  viewing.add(streamID);
  log('viewing ' + streamID);
  try {
    await main.view(streamID, { audio: true, video: true });
  } catch (err) {
    viewing.delete(streamID);
    log('view failed for ' + streamID + ': ' + (err as Error).message, 'e');
  }
}

function refreshPeers(): void {
  const keep = peerSel.value;
  peerSel.innerHTML = '<option value="">(pick one person)</option>';
  for (const [streamID, uuid] of uuidOf) {
    if (streamID.endsWith(SCREEN) || streamID.endsWith(MUSIC)) continue;
    const o = document.createElement('option');
    o.value = uuid;
    o.textContent = names.get(streamID) ?? streamID;
    peerSel.append(o);
  }
  peerSel.value = keep;
}

function wireMain(sdk: SDK): void {
  const note = (name: string) =>
    sdk.addEventListener(name, (e) => {
      results.events.push(name);
      const d = (e as CustomEvent).detail;
      let extra = '';
      try {
        extra = d && typeof d === 'object' ? ' ' + JSON.stringify(d, (k, v) => (k === 'connection' || k === 'raw' || k === 'list' ? undefined : v)).slice(0, 160) : '';
      } catch {
        /* not serialisable; the name is enough */
      }
      log(name + extra, name.includes('ail') || name === 'error' ? 'e' : '');
      stateEl.textContent = name;
    });
  [
    'connected', 'disconnected', 'reconnecting', 'reconnected', 'reconnectFailed',
    'connectionRecovering', 'connectionRecovered', 'connectionFailed',
    'relayEscalated', 'relayRestored', 'roomJoined', 'peerConnected', 'peerDisconnected',
    'iceRestart', 'error', 'alert',
  ].forEach(note);

  // Who is in the room: existing streams, then streams that appear later.
  sdk.addEventListener('listing', (e) => {
    const d = (e as CustomEvent).detail as { streamID?: string; list?: unknown[] };
    if (d.streamID) void viewStream(d.streamID);
    for (const item of d.list ?? []) {
      void viewStream(typeof item === 'string' ? item : (item as { streamID?: string }).streamID);
    }
  });
  sdk.addEventListener('videoaddedtoroom', (e) => {
    void viewStream((e as CustomEvent).detail.streamID);
  });

  sdk.addEventListener('peerInfo', (e) => {
    const { streamID, uuid, info } = (e as CustomEvent).detail as {
      streamID: string | null; uuid: string; info: { label?: string };
    };
    if (!streamID || isMine(streamID)) return;
    if (info?.label) names.set(streamID, info.label);
    uuidOf.set(streamID, uuid);
    tile(streamID, names.get(streamID) ?? '?');
    refreshPeers();
  });

  sdk.addEventListener('track', (e) => {
    const { track, streamID, uuid } = (e as CustomEvent).detail as {
      track: MediaStreamTrack; streamID: string | null; uuid: string;
    };
    if (!streamID) return;
    uuidOf.set(streamID, uuid);
    const t = tile(streamID, names.get(streamID) ?? streamID);
    (t.video.srcObject as MediaStream).addTrack(track);
    void t.video.play().catch(() => undefined);
    (results.tracks[streamID] ??= []).push(track.kind);
    log(`track ${track.kind} from ${streamID}`, 'ok');
    refreshPeers();
  });

  sdk.addEventListener('peerDisconnected', (e) => {
    const { uuid } = (e as CustomEvent).detail as { uuid: string };
    for (const [streamID, u] of uuidOf) {
      if (u !== uuid) continue;
      uuidOf.delete(streamID);
      viewing.delete(streamID);
      dropTile(streamID);
    }
    refreshPeers();
  });

  sdk.addEventListener('dataReceived', (e) => {
    const { data } = (e as CustomEvent).detail as { data: unknown };
    const m = data as { m0?: string; from?: string; n?: number } | null;
    if (!m || typeof m !== 'object' || !m.m0) return;
    const from = m.from ?? '?';
    if (m.m0 === 'all') results.dataFrom[from] = (results.dataFrom[from] ?? 0) + 1;
    if (m.m0 === 'one') results.privateFrom[from] = (results.privateFrom[from] ?? 0) + 1;
    log(`data (${m.m0 === 'one' ? 'ONLY to me' : 'to everyone'}) from ${from}: #${m.n}`, 'd');
  });
}

function viewLink(streamID: string): string {
  // VDO.Ninja decodes the password one extra time, hence the double encoding
  // (SDK docs/connecting.md).
  const q = new URLSearchParams({
    view: streamID,
    room: roomEl.value,
    password: encodeURIComponent(passEl.value),
  });
  return 'https://vdo.ninja/?' + q.toString() + '&scene';
}

function setJoined(on: boolean): void {
  results.joined = on;
  joinBtn.disabled = on;
  leaveBtn.disabled = !on;
  for (const b of [screenBtn, musicBtn, sendAllBtn, sendOneBtn]) b.disabled = !on;
  document.querySelectorAll<HTMLButtonElement>('.br').forEach((b) => (b.disabled = !on));
  for (const el of [roomEl, passEl, nameEl, fakeEl]) el.disabled = on;
}

async function join(): Promise<void> {
  joinBtn.disabled = true;
  location.hash = new URLSearchParams({
    room: roomEl.value, pass: passEl.value, name: nameEl.value, fake: fakeEl.checked ? '1' : '0',
    // keep auto=1, so a reloaded automated page joins again by itself
    ...(params.get('auto') === '1' ? { auto: '1' } : {}),
  }).toString();
  try {
    myCamera = await camera();
    const me = tile(myId, nameEl.value + ' (me)');
    me.video.muted = true;
    me.video.srcObject = myCamera;

    main = makeSDK();
    wireMain(main);
    await main.connect();
    await main.joinRoom({ room: roomEl.value });
    await main.publish(myCamera, { streamID: myId, label: nameEl.value });
    setJoined(true);
    const url = viewLink(myId);
    linkEl.innerHTML = '';
    const a = document.createElement('a');
    a.href = url;
    a.target = '_blank';
    a.textContent = url;
    linkEl.append(a);
    log('joined room ' + roomEl.value + ' as ' + myId, 'ok');
  } catch (err) {
    log('join failed: ' + (err as Error).message, 'e');
    joinBtn.disabled = false;
  }
}

async function leave(): Promise<void> {
  for (const sdk of [musicSDK, screenSDK, main]) await sdk?.disconnect().catch(() => undefined);
  main = screenSDK = musicSDK = null;
  myCamera?.getTracks().forEach((t) => t.stop());
  for (const id of [...tiles.keys()]) dropTile(id);
  uuidOf.clear();
  viewing.clear();
  screenBtn.classList.remove('on');
  musicBtn.classList.remove('on');
  setJoined(false);
  log('left');
}

// A second (third) SDK object that only publishes one extra stream.
async function extraStream(suffix: string, stream: MediaStream, label: string): Promise<SDK> {
  const sdk = makeSDK();
  sdk.addEventListener('error', (e) => log(label + ' error: ' + JSON.stringify((e as CustomEvent).detail).slice(0, 160), 'e'));
  await sdk.connect();
  await sdk.joinRoom({ room: roomEl.value });
  await sdk.publish(stream, { streamID: myId + suffix, label: nameEl.value + ' · ' + label });
  log(label + ' stream published as ' + myId + suffix, 'ok');
  return sdk;
}

async function toggleScreen(): Promise<void> {
  if (screenSDK) {
    await screenSDK.disconnect();
    screenSDK = null;
    screenBtn.classList.remove('on');
    log('screen stream stopped');
    return;
  }
  try {
    const stream = fakeEl.checked
      ? fakeCamera('SCREEN of ' + nameEl.value)
      : await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
    stream.getAudioTracks().forEach((t) => stream.removeTrack(t));
    screenSDK = await extraStream(SCREEN, stream, 'screen');
    screenBtn.classList.add('on');
    stream.getVideoTracks()[0].addEventListener('ended', () => {
      if (screenSDK) void toggleScreen();
    });
  } catch (err) {
    log('screen share failed: ' + (err as Error).message, 'e');
  }
}

async function toggleMusic(): Promise<void> {
  if (musicSDK) {
    await musicSDK.disconnect();
    musicSDK = null;
    musicBtn.classList.remove('on');
    log('music stream stopped');
    return;
  }
  try {
    let audioOnly: MediaStream;
    if (fakeEl.checked) {
      audioOnly = new MediaStream(fakeCamera('music').getAudioTracks());
    } else {
      // The browser only gives tab audio together with a video track; pick a TAB in the
      // prompt and tick "Also share tab audio". The video track is dropped right away.
      const constraints = {
        video: true,
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      } as DisplayMediaStreamOptions;
      const tab = await navigator.mediaDevices.getDisplayMedia(constraints);
      const audio = tab.getAudioTracks();
      if (!audio.length) {
        tab.getTracks().forEach((t) => t.stop());
        throw new Error('no audio track: pick a browser TAB and tick "Also share tab audio"');
      }
      tab.getVideoTracks().forEach((t) => t.stop());
      audioOnly = new MediaStream(audio);
      log('music source: ' + audio[0].label);
    }
    musicSDK = await extraStream(MUSIC, audioOnly, 'music');
    musicBtn.classList.add('on');
  } catch (err) {
    log('music share failed: ' + (err as Error).message, 'e');
  }
}

// ---------------------------------------------------------------------------
// Buttons
// ---------------------------------------------------------------------------
let counter = 0;
joinBtn.addEventListener('click', () => void join());
leaveBtn.addEventListener('click', () => void leave());
screenBtn.addEventListener('click', () => void toggleScreen());
musicBtn.addEventListener('click', () => void toggleMusic());
sendAllBtn.addEventListener('click', () => {
  const ok = main?.sendData({ m0: 'all', from: nameEl.value, n: ++counter });
  log('sent to everyone #' + counter + (ok ? '' : ' (no open channel!)'), ok ? '' : 'e');
});
sendOneBtn.addEventListener('click', () => {
  if (!peerSel.value) return log('pick a person first', 'e');
  const ok = main?.sendData({ m0: 'one', from: nameEl.value, n: ++counter }, peerSel.value);
  log('sent to one #' + counter + (ok ? '' : ' (no open channel!)'), ok ? '' : 'e');
});
document.querySelectorAll<HTMLButtonElement>('.br').forEach((b) =>
  b.addEventListener('click', async () => {
    const kbps = Number(b.dataset.k);
    try {
      const r = await main?.updatePublisherMedia(kbps ? { videoBitrate: kbps } : { clear: true });
      results.bitrate = r ?? null;
      log('bitrate ' + (kbps ? kbps + ' kbps' : 'cleared') + ' -> ' + JSON.stringify(r).slice(0, 200), 'ok');
    } catch (err) {
      log('bitrate change failed: ' + (err as Error).message, 'e');
    }
  }),
);

// Connection quality per person, every 3 s. Shows whether a bitrate change took effect.
const lastBytes = new Map<string, number>();
setInterval(async () => {
  if (!main) return;
  const lines: string[] = [];
  for (const [streamID, uuid] of uuidOf) {
    const q = await main.getPeerQuality(uuid).catch(() => null);
    if (!q) continue;
    const sent = q.bytesSent ?? 0;
    const prev = lastBytes.get(uuid);
    lastBytes.set(uuid, sent);
    const kbps = prev === undefined ? '…' : Math.round(((sent - prev) * 8) / 3000);
    lines.push(
      `${(names.get(streamID) ?? streamID).padEnd(18)} rtt ${String(q.rttMs ?? '?').padStart(4)} ms  ` +
        `${q.candidatePairType ?? '?'}${q.relayed ? ' RELAY' : ''}  up ${kbps} kbps`,
    );
  }
  statsEl.textContent = lines.join('\n') || '(nobody else yet)';
}, 3000);

// Automated runs open the page with &auto=1.
if (params.get('auto') === '1') void join();
