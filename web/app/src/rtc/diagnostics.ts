import type { Room } from './room';

export interface Sample {
  peer: string; source: string; out: boolean; route: string;
  kbps?: number; width?: number; height?: number; fps?: number;
  cap?: number; rtt?: number; lost?: number;
}
type Connection = ReturnType<Room['connections']>[number];

/** Only keep counters while the diagnostics panel is open. Never expose
 * candidate addresses, invitation keys, SDP or raw connection identifiers. */
export class Diagnostics {
  private history = new WeakMap<RTCPeerConnection, Map<string, { bytes:number; time:number }>>();
  async read(c: Connection, peer: string): Promise<Sample[]> {
    const { pc, out } = c;
    const previous = this.history.get(pc);
    const next = new Map<string, { bytes:number; time:number }>();
    const report = await pc.getStats();
    const entries = Array.from(report.values());
    const transport = entries.find(s => s.type === 'transport' && s.selectedCandidatePairId);
    const pair = transport ? report.get(transport.selectedCandidatePairId)
      : entries.find(s => s.type === 'candidate-pair' && s.nominated && s.state === 'succeeded');
    const local = pair && report.get(pair.localCandidateId);
    const remote = pair && report.get(pair.remoteCandidateId);
    const route = c.source === 'SFU' ? 'SFU' : local?.candidateType === 'relay' || remote?.candidateType === 'relay' ? 'TURN'
      : local && remote ? 'Direct' : 'Unknown';
    const rows: Sample[] = [];
    for (const s of entries) {
      if (s.type !== (out ? 'outbound-rtp' : 'inbound-rtp')) continue;
      const bytes = out ? s.bytesSent : s.bytesReceived;
      if (!Number.isFinite(bytes)) continue;
      const old = previous?.get(s.id);
      next.set(s.id, { bytes, time:s.timestamp });
      const kbps = old && s.timestamp > old.time && bytes >= old.bytes
        ? Math.round((bytes - old.bytes) * 8 / (s.timestamp - old.time)) : undefined;
      const feedback = out ? report.get(s.remoteId) : s;
      const seconds = feedback?.roundTripTime ?? pair?.currentRoundTripTime;
      const kind = s.kind ?? s.mediaType;
      const source = c.source === 'camera' && kind === 'audio' ? 'voice' : c.source + ' ' + kind;
      const cap = out ? pc.getSenders().find(t => t.track?.kind === kind)?.getParameters().encodings?.[0]?.maxBitrate : undefined;
      rows.push({peer, out, source, route, kbps, width:s.frameWidth, height:s.frameHeight, fps:s.framesPerSecond,
        rtt:Number.isFinite(seconds) ? Math.round(1000 * seconds) : undefined, lost:feedback?.packetsLost,
        cap:cap ? Math.round(cap/1000) : undefined});
    }
    this.history.set(pc,next);
    return rows;
  }
}
