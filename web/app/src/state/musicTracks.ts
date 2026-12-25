import { make, type RosterMsg, type TrackMsg, type TrackRequest } from '../protocol/messages';
import { nowPlaying, type NowPlaying } from '../protocol/nowPlaying';
import { MusicTimeline, type MusicEvent } from './musicTimeline';
import type { Membership } from './membership';

/** Metadata only. Losing an observer or a packet has no authority over audio. */
export class MusicTracks {
  private output?: MediaStream;
  private revision = 0;
  private source?: string;
  private track?: NowPlaying;
  private timeline = new MusicTimeline();

  constructor(
    private readonly from: string,
    private readonly members: Membership,
    private readonly send: (msg: TrackMsg | TrackRequest, uuid: string) => void,
    private readonly changed: () => void,
    private readonly observed?: (output: MediaStream, event: MusicEvent) => void,
  ) {}

  get id() { return this.source; }
  get current() { return this.track; }
  get announcement() { return { musicId: this.source, trackRevision: this.revision || undefined }; }

  reset(output?: MediaStream) {
    this.output = output;
    this.source = output && crypto.randomUUID();
    this.track = undefined;
    this.timeline = new MusicTimeline();
    this.revision = 0;
  }

  update(output: MediaStream, input: unknown) {
    if (!this.source || this.output !== output) return;
    const next = nowPlaying(input);
    const changed = JSON.stringify(this.track) !== JSON.stringify(next);
    if (changed) {
      this.track = next;
      this.revision++;
      for (const id of this.members.roster.keys()) {
        const uuid = this.members.connection(id);
        if (uuid) this.sync(uuid);
      }
    }
    // A seek can leave the label unchanged. Keep archive delivery behind live updates.
    if (this.observed) {
      const event = this.timeline.observe(input, next);
      if (event) this.observed(output, event);
    }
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
