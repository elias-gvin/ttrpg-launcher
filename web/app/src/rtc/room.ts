// The only file that talks to the VDO.Ninja SDK.
//
// Why one place: the SDK is young and may change (PRD §5.1); a change is then fixed
// here. It also keeps two usage rules of the hosted signalling server in one file:
// app messages go over peer-to-peer data channels only, never through the server, and
// there are no tight reconnect loops (PRD §5.2).

import VDONinjaSDK from '@vdoninja/sdk';
import { make, parse, type ByeMsg, type MediaMsg, type Msg, type PingMsg } from '../protocol/messages';

type SDK = InstanceType<typeof VDONinjaSDK>;

export interface Peer {
  /** Stream ID; stable for a person across reloads. */
  id: string;
  /** The SDK's ID of the current connection; changes when the person reloads. */
  uuid: string | null;
  name: string;
  /** Their picture for when the camera is off, if they chose one. */
  avatar?: string;
  stream: MediaStream;
  mic: boolean;
  cam: boolean;
  /** 'recovering' while nothing has been heard from the peer for a few seconds. */
  link: 'ok' | 'recovering';
  lastHeard: number;
}

export type RoomStatus = 'connecting' | 'connected' | 'reconnecting' | 'failed' | 'left';

export interface RoomOptions {
  room: string;
  password?: string;
  /** This page's stream ID. */
  id: string;
  name: string;
  avatar?: string;
  /** Watch-only: joins without sending camera or microphone. */
  watch?: boolean;
}

const PING_EVERY_MS = 2000;
/** No ping for this long: show "reconnecting…" on the tile. */
const QUIET_AFTER_MS = 6000;

export class Room {
  readonly peers = new Map<string, Peer>();
  status: RoomStatus = 'connecting';
  /** Set when a peer runs a newer version of the site than this page. */
  newerVersionSeen = false;
  /** Called after anything above changed. */
  onChange: () => void = () => undefined;
  /** Messages the room itself does not handle (hello, roster, ...), with the sender's connection ID. */
  onMessage: (msg: Msg, uuid: string) => void = () => undefined;
  /** Called every two seconds while joined. */
  onTick: () => void = () => undefined;

  private sdk: SDK | null = null;
  private local: MediaStream | null = null;
  private media = { mic: true, cam: true };
  private pinger: ReturnType<typeof setInterval> | null = null;
  private readonly onPageHide = () => this.sayBye();

  constructor(private readonly opts: RoomOptions) {}

  async join(stream: MediaStream, media: { mic: boolean; cam: boolean }): Promise<void> {
    this.local = stream;
    this.media = { ...media };
    const sdk = new VDONinjaSDK({
      password: this.opts.password || undefined,
      // "vdo.ninja", so ordinary VDO.Ninja view links can open our streams (M0, item 4).
      salt: 'vdo.ninja',
    });
    this.sdk = sdk;
    this.wire(sdk);
    await sdk.connect();
    await sdk.joinRoom({ room: this.opts.room });
    if (this.opts.watch) await sdk.announce({ streamID: this.opts.id, label: this.opts.name });
    else await sdk.publish(stream, { streamID: this.opts.id, label: this.opts.name });
    this.status = 'connected';
    this.pinger = setInterval(() => this.tick(), PING_EVERY_MS);
    // A closed or reloaded tab cannot wait for anything; say bye on the way out.
    window.addEventListener('pagehide', this.onPageHide);
    this.onChange();
  }

  /** Tell everyone the new microphone and camera state. The tracks are the caller's. */
  setMedia(media: { mic: boolean; cam: boolean }): void {
    this.media = { ...media };
    this.send(this.mediaMsg());
  }

  async replaceTrack(oldTrack: MediaStreamTrack | undefined, newTrack: MediaStreamTrack): Promise<void> {
    if (!this.sdk || !this.local) return;
    if (oldTrack) {
      await this.sdk.replaceTrack(oldTrack, newTrack);
      this.local.removeTrack(oldTrack);
      oldTrack.stop();
    } else {
      await this.sdk.addTrack(newTrack, this.local);
    }
    this.local.addTrack(newTrack);
  }

  async leave(): Promise<void> {
    window.removeEventListener('pagehide', this.onPageHide);
    if (this.pinger) clearInterval(this.pinger);
    this.pinger = null;
    this.sayBye();
    const sdk = this.sdk;
    this.sdk = null;
    this.status = 'left';
    this.peers.clear();
    this.onChange();
    // disconnect() also sends the SDK's own bye and resolves when teardown is done.
    await sdk?.disconnect().catch(() => undefined);
  }

  // -------------------------------------------------------------------------

  private mediaMsg(): MediaMsg {
    return make<MediaMsg>(this.opts.id, { t: 'media', ...this.media, name: this.opts.name, avatar: this.opts.avatar });
  }

  /** This page's name or picture changed during the call: tell everyone at once. */
  setProfile(name: string, avatar: string | undefined): void {
    if (name === this.opts.name && avatar === this.opts.avatar) return;
    this.opts.name = name;
    this.opts.avatar = avatar;
    this.send(this.mediaMsg());
  }

  /** To everyone, or to one connection. Goes over peer-to-peer data channels only. */
  send(msg: Msg, uuid?: string): void {
    try {
      this.sdk?.sendData(msg, uuid);
    } catch {
      /* no open channel yet; state is sent again when one opens */
    }
  }

  private sayBye(): void {
    this.send(make<ByeMsg>(this.opts.id, { t: 'bye' }));
  }

  private tick(): void {
    this.send(make<PingMsg>(this.opts.id, { t: 'ping' }));
    const now = Date.now();
    let changed = false;
    for (const peer of this.peers.values()) {
      const link = now - peer.lastHeard > QUIET_AFTER_MS ? 'recovering' : 'ok';
      if (link !== peer.link) {
        peer.link = link;
        changed = true;
      }
    }
    if (changed) this.onChange();
    this.onTick();
  }

  private peer(id: string): Peer {
    let p = this.peers.get(id);
    if (!p) {
      p = { id, uuid: null, name: '', stream: new MediaStream(), mic: true, cam: true, link: 'ok', lastHeard: Date.now() };
      this.peers.set(id, p);
    }
    return p;
  }

  private drop(id: string): void {
    const p = this.peers.get(id);
    if (!p) return;
    this.peers.delete(id);
    try {
      this.sdk?.stopViewing(id);
    } catch {
      /* already gone */
    }
    this.onChange();
  }

  /** Extra streams of a person (screen, music) come in later milestones. */
  private isPerson(id: string): boolean {
    return id !== this.opts.id && !id.endsWith('_screen') && !id.endsWith('_music');
  }

  private async view(id: string | null | undefined, uuid?: string): Promise<void> {
    const sdk = this.sdk;
    if (!sdk || !id || !this.isPerson(id)) return;
    const known = this.peers.get(id);
    if (known) {
      // Same person, new connection: they reloaded. Drop the dead view and view again,
      // instead of waiting for the old connection to time out.
      if (!uuid || !known.uuid || known.uuid === uuid) return;
      try {
        sdk.stopViewing(id);
      } catch {
        /* already gone */
      }
      known.stream = new MediaStream();
      known.uuid = uuid;
    } else {
      this.peer(id).uuid = uuid ?? null;
    }
    this.onChange();
    try {
      await sdk.view(id, { audio: true, video: true });
    } catch {
      // The stream left again before we got to it; a later listing brings it back.
      if (!this.peers.get(id)?.stream.getTracks().length) this.peers.delete(id);
      this.onChange();
    }
  }

  private wire(sdk: SDK): void {
    const on = <T>(name: string, fn: (detail: T) => void) =>
      sdk.addEventListener(name, (e) => fn((e as CustomEvent).detail as T));

    on<{ streamID?: string; uuid?: string; list?: unknown[] }>('listing', (d) => {
      if (d.streamID) void this.view(d.streamID, d.uuid);
      else for (const item of d.list ?? []) {
        void this.view(typeof item === 'string' ? item : (item as { streamID?: string }).streamID);
      }
    });
    on<{ streamID?: string; uuid?: string }>('videoaddedtoroom', (d) => void this.view(d.streamID, d.uuid));

    on<{ streamID: string | null; uuid: string; info: { label?: string } }>('peerInfo', (d) => {
      if (!d.streamID || !this.isPerson(d.streamID)) return;
      const p = this.peer(d.streamID);
      p.uuid = d.uuid;
      if (d.info?.label && !p.name) p.name = d.info.label;
      this.onChange();
    });

    on<{ track: MediaStreamTrack; streamID: string | null; uuid: string }>('track', (d) => {
      if (!d.streamID || !this.isPerson(d.streamID)) return;
      const p = this.peer(d.streamID);
      p.uuid = d.uuid;
      p.lastHeard = Date.now();
      for (const old of p.stream.getTracks()) {
        if (old.kind === d.track.kind) p.stream.removeTrack(old);
      }
      p.stream.addTrack(d.track);
      // A new MediaStream object, so the <video> element picks the change up.
      p.stream = new MediaStream(p.stream.getTracks());
      this.onChange();
    });

    // A data channel opened: tell that peer our state, so late joiners know it too.
    on<{ uuid: string }>('dataChannelOpen', (d) => this.send(this.mediaMsg(), d.uuid));

    on<{ data: unknown; uuid: string }>('dataReceived', (d) => {
      const r = parse(d.data);
      if (!r.ok) {
        if (r.reason === 'newer-version' && !this.newerVersionSeen) {
          this.newerVersionSeen = true;
          this.onChange();
        }
        return;
      }
      const msg = r.msg;
      if (!this.isPerson(msg.from)) return;
      if (msg.t === 'bye') return this.drop(msg.from);
      const p = this.peers.get(msg.from);
      // Only believe "from" when the message came over that person's own connection.
      if (!p || (p.uuid && p.uuid !== d.uuid)) return;
      p.uuid = d.uuid;
      p.lastHeard = Date.now();
      let changed = p.link !== 'ok';
      p.link = 'ok';
      if (msg.t === 'media') {
        changed ||= p.mic !== msg.mic || p.cam !== msg.cam || p.name !== msg.name || p.avatar !== msg.avatar;
        p.avatar = msg.avatar;
        p.mic = msg.mic;
        p.cam = msg.cam;
        p.name = msg.name;
      } else if (msg.t !== 'ping') {
        this.onMessage(msg, d.uuid);
      }
      if (changed) this.onChange();
    });

    // The SDK gave up on a connection (or got its own bye).
    on<{ uuid: string; type?: string }>('peerDisconnected', (d) => {
      if (d.type === 'publisher') return; // someone stopped watching us; not a person leaving
      for (const p of [...this.peers.values()]) if (p.uuid === d.uuid) this.drop(p.id);
    });
    on<{ streamID?: string; type?: string }>('connectionRecovering', (d) => {
      const p = d.type === 'viewer' && d.streamID ? this.peers.get(d.streamID) : undefined;
      if (p && p.link !== 'recovering') {
        p.link = 'recovering';
        this.onChange();
      }
    });

    // Our own link to the signalling server.
    const status = (s: RoomStatus) => () => {
      if (this.status === 'left') return;
      this.status = s;
      this.onChange();
    };
    sdk.addEventListener('reconnecting', status('reconnecting'));
    sdk.addEventListener('reconnected', status('connected'));
    sdk.addEventListener('reconnectFailed', status('failed'));
    on<{ intentional?: boolean; willReconnect?: boolean }>('disconnected', (d) => {
      if (d?.intentional) return;
      status(d?.willReconnect === false ? 'failed' : 'reconnecting')();
    });
  }
}
