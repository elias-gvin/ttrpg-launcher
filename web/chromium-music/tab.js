// These functions run in the corresponding tab's main world. Media Session
// belongs to the page. Only read standard fields, never scrape the tab title.
export function readTrack(observer) {
  let playback;
  if (observer) {
    // Media Session has labels but no playback-instance identifier. Observe a
    // single audible media element and treat a return to the start as a replay.
    const key = Symbol.for('ttrpg.ninja.musicPlayback');
    const state = window[key]?.observer === observer ? window[key] : { observer, plays: 0 };
    const audible = [...document.querySelectorAll('audio, video')].filter(el => !el.muted && el.volume > 0);
    const playing = audible.filter(el => !el.paused && !el.ended);
    window[key] = state;
    if (playing.length === 0 && audible.includes(state.element) && (state.element.ended || state.stopped)) {
      state.stopped = true;
      return { stopped: true, playback: observer + ':' + state.plays };
    }
    const [element] = playing.length === 1 ? playing : [];
    if (element && !element.seeking) {
      const position = element.currentTime;
      if (state.element === element && (state.stopped || (position < 2.5 && state.position - position >= 2.5))) {
        state.plays++;
      }
      state.position = position;
      state.element = element;
    } else if (!element && playing.length > 1) {
      state.element = undefined;
    }
    state.stopped = false;
    playback = observer + ':' + state.plays;
  }
  const m = navigator.mediaSession?.metadata;
  if (!m) return {};
  const artwork = m.artwork?.find(a => a.sizes?.includes('128x128')) || m.artwork?.[0];
  return { title: m.title.slice(0, 160), artist: m.artist.slice(0, 160), album: m.album.slice(0, 160),
    image: artwork?.src?.length <= 4096 ? artwork.src : '', playback };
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
