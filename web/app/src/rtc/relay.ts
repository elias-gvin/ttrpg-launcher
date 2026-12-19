import { config, features } from '../config';

export function endpoints(input = config.sfu) {
  function check(text?: string) {
    if (!text || typeof text !== 'string' || text.split('{stream}').length !== 2) return;
    try {
      const url = new URL(text.replace('{stream}', 'channel'));
      if (url.protocol === 'https:' && !url.search && !url.hash && !url.username && !url.password &&
          text.startsWith(url.origin + '/') && url.pathname.includes('channel')) return text;
    } catch { /* Missing or invalid deployment. */ }
  }
  const whip = check(input?.whip), whep = check(input?.whep);
  return whip && whep ? {whip,whep} : undefined;
}

export const relayConfig = features.sfu ? endpoints() : undefined;
export const channelId = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{32}$/.test(v);

/** A single video track, non-trickle WHIP/WHEP. Keep credentials and cleanup
 * URLs in memory, pinned to the operator's endpoint. No implicit ICE servers. */
export class CameraRelay {
  pc?: RTCPeerConnection;
  channel = '';
  state: 'direct'|'connecting'|'active' = 'direct';
  issue = '';
  private input?: MediaStreamTrack;
  private output?: MediaStreamTrack;
  private mixed?: MediaStream;
  private cleanup?: () => void;
  private generation = 0;
  private lastFrame = 0;
  private decoded = 0;
  private reading = false;
  constructor(private changed: () => void) {}

  get sending() { return !!this.input; }
  get publishing() { return this.state === 'active' && this.sending; }
  get receiving() { return this.state === 'active' && !!this.output; }
  stream(original:MediaStream) {
    if (!this.receiving) return original;
    if (!this.mixed || this.mixed.getAudioTracks()[0] !== original.getAudioTracks()[0])
      this.mixed = new MediaStream([...original.getAudioTracks(), this.output!]);
    return this.mixed;
  }

  stop(issue = '') {
    if (this.state === 'direct') return;
    this.generation++;
    this.state = 'direct';
    this.channel = '';
    this.issue = issue;
    this.cleanup?.();
    this.cleanup = undefined;
    this.pc?.close();
    this.pc = this.input = this.output = this.mixed = undefined;
    this.changed();
  }

  async connect(channel:string, token:string, camera?: MediaStreamTrack) {
    if (!relayConfig || !channelId(channel) || this.state !== 'direct') return;
    if (camera && (camera.kind !== 'video' || !camera.enabled || camera.readyState !== 'live')) return;
    const url = new URL((camera ? relayConfig.whip : relayConfig.whep).replace('{stream}',channel));
    const gen = ++this.generation;
    this.channel = channel;
    this.input = camera;
    this.state = 'connecting';
    this.decoded = 0;
    this.changed();
    const controller = new AbortController();
    const headers: Record<string,string> = token ? { Authorization:'Bearer ' + token } : {};
    const request: RequestInit = {credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',cache:'no-store'};
    const fail = () => {
      if (gen === this.generation) this.stop('Camera relay unavailable. Returning to direct video.');
    };
    const timeout = setTimeout(fail, 15000);
    let resource: URL | undefined;
    this.cleanup = () => {
      clearTimeout(timeout);
      controller.abort();
      if (resource) void fetch(resource,{...request,method:'DELETE',headers,keepalive:true}).catch(() => undefined);
    };
    try {
      const pc = this.pc = new RTCPeerConnection({iceServers:[]});
      pc.onconnectionstatechange = () => {
        if (['failed','disconnected','closed'].includes(pc.connectionState)) fail();
      };
      if (camera) pc.addTransceiver(camera, {direction:'sendonly', streams:[new MediaStream([camera])]});
      else {
        pc.addTransceiver('video',{direction:'recvonly'});
        pc.ontrack = e => {
          if (gen !== this.generation || e.track.kind !== 'video') return;
          this.output = e.track;
          e.track.onended = fail;
        };
      }
      await pc.setLocalDescription(await pc.createOffer());
      if (pc.iceGatheringState !== 'complete') await new Promise<void>((resolve,reject) => {
        pc.onicegatheringstatechange = () => { if (pc.iceGatheringState === 'complete') resolve(); };
        if (controller.signal.aborted) reject();
        controller.signal.addEventListener('abort', () => reject(), {once:true});
      });
      const response = await fetch(url,{...request,method:'POST',signal:controller.signal,
        headers:{...headers,'Content-Type':'application/sdp'},body:pc.localDescription!.sdp});
      if (!response.ok || gen !== this.generation) return fail();
      const location = response.headers.get('Location');
      if (location) {
        const target = new URL(location,url);
        if (target.origin === url.origin && !target.username && !target.password && target.href !== url.href) resource = target;
      }
      await pc.setRemoteDescription({type:'answer',sdp:await response.text()});
      while (gen === this.generation) {
        // A connected WHEP transport can still be waiting for its first keyframe.
        // Leave the direct camera running until this browser has decoded video.
        if (pc.connectionState === 'connected' && (camera || (this.output && !this.output.muted && await this.decodedFrame(pc)))) {
          if (gen !== this.generation) return;
          clearTimeout(timeout);
          this.lastFrame = Date.now();
          this.state = 'active';
          this.changed();
          return;
        }
        await new Promise(resolve => setTimeout(resolve,100));
      }
    } catch { fail(); }
  }

  private async decodedFrame(pc: RTCPeerConnection) {
    const stats = await pc.getStats();
    if (pc !== this.pc) return false;
    for (const s of stats.values()) {
      if (s.type === 'inbound-rtp' && s.framesDecoded > this.decoded) {
        this.decoded = s.framesDecoded;
        return true;
      }
    }
    return false;
  }

  async check(camera?: MediaStreamTrack) {
    if (this.input && (camera !== this.input || !camera?.enabled || camera.readyState === 'ended')) return this.stop();
    const pc = this.pc;
    if (!pc || !this.receiving || this.reading) return;
    this.reading = true;
    try {
      if (await this.decodedFrame(pc)) this.lastFrame = Date.now();
    } catch { /* Treat unavailable statistics like a missed frame. */ }
    finally { this.reading = false; }
    if (pc === this.pc && Date.now() - this.lastFrame > 8000) this.stop('Relay video stalled. Returning to direct video.');
  }
}
