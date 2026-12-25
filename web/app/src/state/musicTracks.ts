import { make, type RosterMsg, type TrackMsg, type TrackRequest } from '../protocol/messages';
import { nowPlaying, type NowPlaying } from '../protocol/nowPlaying';
import type { LogEvent } from './chat';
import type { Membership } from './membership';

/** Metadata only. Losing an observer or a packet has no authority over audio. */
export class MusicTracks {
  private output?: MediaStream;
  private revision = 0;
  private source?: string;
  private track?: NowPlaying;
  private playback?: string;
  private stopped = false;
  private stoppedTrack?: NowPlaying;

  constructor(
    private readonly from: string,
    private readonly members: Membership,
    private readonly send: (msg: TrackMsg | TrackRequest, uuid: string) => void,
    private readonly changed: () => void,
    private readonly observed?: (output: MediaStream, event: Extract<LogEvent, { type: 'music-track' }>) => void,
  ) {}

  get id() { return this.source; }
  get current() { return this.track; }
  get announcement() { return { musicId: this.source, trackRevision: this.revision || undefined }; }

  reset(output?: MediaStream) {
    this.output = output;
    this.source = output && crypto.randomUUID();
    this.track = undefined;
    this.playback = undefined;
    this.stopped = false;
    this.stoppedTrack = undefined;
    this.revision = 0;
  }

  update(output: MediaStream, input: unknown) {
    if (!this.source || this.output !== output) return;
    const signal = input as { playback?: unknown; stopped?: unknown } | null;
    const stopped = signal?.stopped === true;
    const next = stopped ? undefined : nowPlaying(input);
    const playback = signal?.playback;
    const observation = typeof playback === 'string' && playback.length <= 80 ? playback : undefined;
    const { artwork: _artwork, ...details } = next ?? {};
    const { title, artist, album } = details;
    const known = !!(title || artist || album);
    const previous = this.track;
    const lastPlayed = this.stoppedTrack ?? previous;
    const repeat = known && observation !== undefined && this.playback !== undefined && this.playback !== observation &&
      title === lastPlayed?.title && artist === lastPlayed?.artist && album === lastPlayed?.album;
    this.playback = observation;
    this.stoppedTrack = stopped ? lastPlayed : undefined;
    const changed = JSON.stringify(previous) !== JSON.stringify(next);
    if (changed) {
      this.track = next;
      this.revision++;
      for (const id of this.members.roster.keys()) {
        const uuid = this.members.connection(id);
        if (uuid) this.sync(uuid);
      }
    }
    if (stopped) {
      if (!this.stopped) this.observed?.(output, { type: 'music-track', track: null, stopped: true });
    } else if (repeat) {
      this.observed?.(output, { type: 'music-track', track: details, repeat: true });
    } else if (title !== previous?.title || artist !== previous?.artist || album !== previous?.album) {
      this.observed?.(output, known ? { type: 'music-track', track: details } : { type: 'music-track', track: null });
    }
    this.stopped = stopped;
    if (changed) this.changed();
  }

  sync(uuid: string) {
    if (!this.source || !this.output || !this.revision) return;
    this.send(make<TrackMsg>(this.from, {
      t: 'track', source: this.source, revision: this.revision, track: this.track,
    }), uuid);
  }

  /** A late join or lost update is repaired by the next regular roster.
   * Covers travel only on a change or an explicit request from an admitted peer. */
  follow(roster: RosterMsg, uuid: string) {
    const source = roster.music ? roster.musicId : undefined;
    if (this.source !== source) {
      this.source = source;
      this.track = undefined;
      this.revision = 0;
    }
    if (source && roster.trackRevision && roster.trackRevision > this.revision) {
      this.track = undefined;
      // Discard any older packet still in flight while awaiting the snapshot.
      this.revision = roster.trackRevision - 1;
      this.send(make<TrackRequest>(this.from, { t: 'trackGet' }), uuid);
    }
  }

  receive(msg: TrackMsg) {
    if (this.output || !this.source || msg.source !== this.source || msg.revision <= this.revision) return;
    this.revision = msg.revision;
    this.track = msg.track;
    this.changed();
  }
}
