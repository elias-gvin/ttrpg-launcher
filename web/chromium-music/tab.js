// These functions run in the corresponding tab's main world. Media Session
// belongs to the page. Only read standard fields, never scrape the tab title.
export function readTrack(observer, seeked = false) {
  const reading = {};
  if (observer) {
    const key = Symbol.for('ttrpg.ninja.musicPlayback');
    const previous = window[key]?.observer === observer ? window[key] : undefined;
    const lastElement = previous?.element.deref();
    const audible = [...document.querySelectorAll('audio, video')].filter(el => !el.muted && el.volume > 0);
    const playing = audible.filter(el => !el.paused && !el.ended);
    // Do not assign a position to one of several simultaneous players.
    const element = playing.length === 1 ? playing[0] : audible.length === 1 ? audible[0]
      : !playing.length && audible.includes(lastElement) ? lastElement : undefined;
    if (element && !element.seeking) {
      reading.state = element.ended ? 'ended' : element.paused ? 'paused' : 'playing';
      const position = Math.round(element.currentTime * 1000);
      if (Number.isSafeInteger(position) && position >= 0) reading.positionMs = position;
      const now = performance.now();
      if (previous && lastElement !== element) reading.movement = 'item';
      else if (seeked) reading.movement = 'seek';
      else if (previous && previous.state !== 'ended' && reading.positionMs !== undefined) {
        const delta = position - previous.positionMs;
        const expected = (now - previous.at) * (element.playbackRate || 1);
        if (delta < -250 || delta > expected + 1000) reading.movement = 'jump';
      }
      if (reading.movement && lastElement === element) reading.previousPositionMs = previous.positionMs;
      // The player can remove a media element with a large buffer at any time.
      window[key] = { observer, element: new WeakRef(element), state: reading.state, at: now, positionMs: reading.positionMs };
      if (element.ended) return reading;
    } else if (element?.seeking) {
      // A seek in progress is neither a gap nor a pause.
      return { busy: true };
    } else {
      window[key] = undefined;
    }
  }
  let m;
  try { m = navigator.mediaSession?.metadata; } catch { return reading; }
  if (!m) return reading;
  const artwork = m.artwork?.find(a => a.sizes?.includes('128x128')) || m.artwork?.[0];
  return { ...reading, title: m.title.slice(0, 160), artist: m.artist.slice(0, 160), album: m.album.slice(0, 160),
    image: artwork?.src?.length <= 4096 ? artwork.src : '' };
}

// Installed in Chromium's isolated world. Wake the reader on transitions
// between polls. Nothing here changes the player's controls or audio.
export function watchPlayback(observer, stop) {
  const active = globalThis.musicEvents;
  if (stop && active?.observer !== observer) return;
  active?.controller.abort();
  if (stop) {
    delete globalThis.musicEvents;
    return;
  }
  const controller = new AbortController();
  globalThis.musicEvents = { observer, controller };
  const notify = event => {
    const el = event.target;
    if (!(el instanceof HTMLMediaElement) || el.muted || !el.volume) return;
    if (event.type === 'seeked' && [...document.querySelectorAll('audio, video')].some(other =>
      other !== el && !other.muted && other.volume && !other.paused && !other.ended)) return;
    void chrome.runtime.sendMessage({ type: 'sample', observer, seeked: event.type === 'seeked' })
      .catch(() => controller.abort());
  };
  for (const type of ['play', 'pause', 'ended', 'seeked']) {
    document.addEventListener(type, notify, { capture: true, signal: controller.signal });
  }
  addEventListener('pagehide', () => controller.abort(), { once: true, signal: controller.signal });
}

export async function thumbnail(url) {
  // Read only artwork the source page can load anonymously. Players never
  // request the original image, which might carry a private access token.
  try {
    if (!/^(https:|blob:|data:image\/(png|jpeg|webp);)/i.test(url)) return;
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.referrerPolicy = 'no-referrer';
    image.src = url;
    const timer = setTimeout(() => image.removeAttribute('src'), 3000);
    try { await image.decode(); } finally { clearTimeout(timer); }
    const canvas = document.createElement('canvas');
    const side = Math.min(image.naturalWidth, image.naturalHeight);
    canvas.width = canvas.height = 96;
    canvas.getContext('2d').drawImage(image, (image.naturalWidth - side) / 2, (image.naturalHeight - side) / 2, side, side, 0, 0, 96, 96);
    for (const q of [0.8, 0.55, 0.32]) {
      const jpeg = canvas.toDataURL('image/jpeg', q);
      if (jpeg.length <= 8192) return jpeg;
    }
  } catch { /* Missing or CORS-restricted artwork never blocks audio. */ }
}
