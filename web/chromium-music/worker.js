import { readTrack, thumbnail, watchPlayback } from './tab.js';

// Only the selected player's document and an active GM table participate.
// Only the table name and origin are shown in the popup. Keep invitations private.
let current;

async function run(tab, func, ...args) {
  const target = { tabId: tab.id };
  if (tab.documentId) target.documentIds = [tab.documentId];
  const [call] = await chrome.scripting.executeScript({ target, world: 'MAIN', func, args });
  if (!call?.documentId) throw new Error('The selected tab is no longer available.');
  return call;
}

// A source that cannot provide a field is still a usable audio source.
async function optional(call) {
  let timer;
  try {
    const value = await Promise.race([call, new Promise(resolve => { timer = setTimeout(resolve, 4000); })]);
    return value?.result;
  } catch { return undefined; }
  finally { clearTimeout(timer); }
}

async function inspect(tabId) {
  const previous = current;
  if (previous?.connected) {
    const live = await run(previous.target, token => window.ttrpgMusic?.check(token), previous.token).catch(() => null);
    if (!live?.result) await stop(previous);
  }
  if (current) return { active: current.target.name, desktop: current.desktop };
  const sites = chrome.runtime.getManifest().host_permissions;
  // A local dev table is visible only after a click there grants activeTab.
  // Never request permanent access to localhost or arbitrary music sites.
  const tabs = await chrome.tabs.query({ url: [...sites, 'http://127.0.0.1/*'] });

  const targets = await Promise.all(tabs.map(async tab => {
    try {
      const { result, documentId } = await run(tab, () => {
        const input = window.ttrpgMusic;
        return input && { name: input.name, key: input.id, device: input.device };
      });
      if (result) return { ...result, id: tab.id, documentId, site: new URL(tab.url).host };
    } catch { /* An unsupported or closing tab is not a destination. */ }
  }));
  if (tabs.some(tab => tab.id === tabId)) {
    const table = targets.find(t => t?.id === tabId);
    if (table?.device?.label === 'TTRPG Music') return { desktop: true, tables: [table] };
    return { error: 'Share the TTRPG Music input here first, or open this extension on your music tab.' };
  }
  const { documentId } = await run({ id: tabId }, () => true);
  const result = await optional(run({ id: tabId, documentId }, readTrack));
  return { tables: targets.filter(Boolean), source: { id: tabId, documentId },
    caption: [result?.title, result?.artist, result?.album].filter(Boolean).join(' · ') };
}

async function connect(key, token, streamId) {
  const table = window.ttrpgMusic;
  if (!table || key !== table.id) return false;
  const audio = await navigator.mediaDevices.getUserMedia({
    video: false, audio: { mandatory: { chromeMediaSource: 'tab', chromeMediaSourceId: streamId } },
  });
  let accepted = false;
  try {
    if (window.ttrpgMusic === table) accepted = await table.connect(token, audio);
    return accepted;
  } finally {
    if (!accepted) audio.getTracks().forEach(track => track.stop());
  }
}

function watch(share, stop = false) {
  return chrome.scripting.executeScript({
    target: { tabId: share.source.id, documentIds: [share.source.documentId] },
    func: watchPlayback, args: [share.observer, stop],
  }).catch(() => {}); // Polling remains available if an event hook cannot be installed.
}

async function stop(share) {
  if (!share || current !== share) return;
  current = undefined;
  clearTimeout(share.timer);
  clearTimeout(share.guard);
  share.port?.disconnect();
  if (share.observer) void watch(share, true);
  await run(share.target, token => window.ttrpgMusic?.disconnect(token), share.token).catch(() => {});
}

// Tab capture can survive navigation. Validate the selected documents even
// when metadata is disabled, unreadable, or waiting on a slow cover.
async function guard(share) {
  if (current !== share) return;
  try {
    if (!share.desktop) await run(share.source, () => true);
    const { result } = await run(share.target, token => window.ttrpgMusic?.check(token), share.token);
    if (!result) return stop(share);
    if (share.pending) void label(share, share.pending, true);
    if (current === share) share.guard = setTimeout(() => guard(share), 5000);
  } catch { await stop(share); }
}

function label(share, track, retry = false) {
  // Preserve the order of provider observations, including when a lease check
  // retries a snapshot as the next one arrives.
  share.delivery = (share.delivery ?? Promise.resolve()).then(async () => {
    if (current !== share || (retry && share.pending !== track)) return;
    share.pending = track;
    const ack = await run(share.target, (token, value) => window.ttrpgMusic?.track(token, value),
      share.token, track).catch(() => null);
    if (ack?.result) share.pending = undefined;
  });
  return share.delivery;
}

function publish(share, track) {
  const key = JSON.stringify(track);
  if (key === share.published) return;
  share.published = key;
  void label(share, track);
}

function update(share, seeked = false) {
  if (current !== share) return;
  clearTimeout(share.timer);
  // Serialize player reads. Artwork runs independently, and cannot delay a seek.
  share.read = (share.read ?? Promise.resolve()).then(async () => {
    if (current !== share) return;
    const result = await optional(run(share.source, readTrack, share.observer ?? null, seeked)) ?? {};
    if (current !== share) return;
    if (!result.busy) display(share, result);
    clearTimeout(share.timer);
    share.timer = setTimeout(() => update(share), 2000);
  });
}

function display(share, result) {
  const track = share.details ? {
    title: result.title, artist: result.artist, album: result.album, state: result.state,
  } : {};
  const image = share.cover && result.image || undefined;
  // Ordinary progress alone must not trigger messages or log writes.
  const key = JSON.stringify({ track, image });
  if (key !== share.last?.key || (share.details && result.movement)) {
    if (share.details) {
      track.positionMs = result.positionMs;
      if (result.movement) {
        track.movement = result.movement;
        track.previousPositionMs = result.previousPositionMs;
        track.signal = crypto.randomUUID();
      }
    }
    const cover = share.last?.cover?.image === image ? share.last?.cover : image ? { image } : undefined;
    const observation = share.last = { key, cover };
    publish(share, cover?.artwork ? { ...track, artwork: cover.artwork } : track);
    if (cover && !cover.artwork) {
      cover.request ??= optional(run(share.source, thumbnail, image)).then(artwork => cover.artwork = artwork);
      void cover.request.then(artwork => {
        if (artwork && current === share && share.last === observation) publish(share, { ...track, artwork });
      });
    }
  }
}

async function observe(share) {
  share.token = share.target.device.id;
  const port = share.port = chrome.runtime.connectNative('ninja.ttrpg.music');
  return new Promise(resolve => {
    share.timer = setTimeout(() => {
      void stop(share);
      resolve({ error: 'Desktop helper did not respond. Music keeps playing.' });
    }, 8000);
    port.onDisconnect.addListener(() => {
      const error = chrome.runtime.lastError;
      void stop(share);
      resolve({ error: error ? 'Check the desktop helper installation. Music keeps playing.'
        : 'Desktop track details unavailable. Music keeps playing.' });
    });
    port.onMessage.addListener(track => {
      if (current !== share) return;
      if (!share.connected) {
        clearTimeout(share.timer);
        share.connected = true;
        void guard(share);
        resolve({ ok: true });
      }
      void label(share, track);
    });
    port.postMessage({ details: share.details, cover: share.cover });
  });
}

async function start(share) {
  if (current) return { error: 'Stop the previous music share first.' };
  current = share;
  share.token = crypto.randomUUID();
  try {
    if (share.desktop) return await observe(share);
    // Capture normally follows a tab across page loads. Stop when this
    // document goes away, including a same-origin navigation.
    await chrome.scripting.executeScript({
      target: { tabId: share.source.id, documentIds: [share.source.documentId] },
      func: () => {
        if (globalThis.watchingMusicPage) return;
        globalThis.watchingMusicPage = true;
        addEventListener('pagehide', () => {
          globalThis.watchingMusicPage = false;
          void chrome.runtime.sendMessage({ type: 'left' }).catch(() => {});
        }, { once: true });
      },
    });
    const id = await chrome.tabCapture.getMediaStreamId({ targetTabId: share.source.id, consumerTabId: share.target.id });
    if (!id || current !== share) throw new Error();
    const { result } = await run(share.target, connect, share.target.key, share.token, id);
    if (result && current !== share) {
      await run(share.target, token => window.ttrpgMusic?.disconnect(token), share.token);
    }
    if (!result || current !== share) throw new Error();
    share.connected = true;
    void guard(share);
    if (share.details || share.cover) {
      if (share.details) {
        share.observer = crypto.randomUUID();
        await watch(share);
      }
      void update(share);
    }
    return { ok: true };
  } catch {
    await stop(share);
    return { error: 'Could not share. Check the GM session, then reopen the extension on the music tab.' };
  }
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message.type === 'sample' && current?.observer && sender.documentId === current.source.documentId
      && message.observer === current.observer) {
    update(current, message.seeked === true);
    return;
  }
  if (message.type === 'left' && current && sender.documentId === current.source?.documentId) {
    void stop(current);
    return;
  }
  if (sender.url !== chrome.runtime.getURL('popup.html')) return;
  const task = message.type === 'inspect' ? inspect(message.tab)
    : message.type === 'start' ? start(message) : stop(current);
  task.then(result => respond(result ?? {}), () => respond({ error: 'Open the extension on a normal music tab.' }));
  return true;
});

chrome.tabs.onRemoved.addListener(id => {
  if (current && (id === current.source?.id || id === current.target.id)) void stop(current);
});
