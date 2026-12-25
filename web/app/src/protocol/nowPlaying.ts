/** The only metadata allowed onto the table. No player URLs, HTML or remote images. */
export interface TrackDetails {
  title?: string;
  artist?: string;
  album?: string;
}

export interface NowPlaying extends TrackDetails {
  artwork?: string;
}

export const trackFields = ['title', 'artist', 'album'] as const;

export function nowPlaying(input: unknown): NowPlaying | undefined {
  if (!input || typeof input !== 'object') return;
  const raw = input as Record<string, unknown>;
  const track: NowPlaying = {};
  for (const key of trackFields) {
    const value = raw[key];
    if (typeof value !== 'string') continue;
    const text = value.slice(0, 160).replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, ' ').trim();
    if (text) track[key] = text;
  }
  const art = raw.artwork;
  if (typeof art === 'string' && art.length <= 8192 && /^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(art)) {
    track.artwork = art;
  }
  return Object.keys(track).length ? track : undefined;
}
