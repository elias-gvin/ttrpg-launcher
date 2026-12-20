import { useEffect, useState } from 'react';
import { relayConfig } from '../rtc/relay';
import { Diagnostics, type Sample } from '../rtc/diagnostics';
import { features } from '../config';
import { videoRequest } from '../rtc/quality';
import { loadPrefs, savePrefs, type Prefs } from '../state/prefs';
import type { Session } from '../state/session';

export function MediaSettings({ session, watch }: { session: Session | null; watch?: boolean }) {
  const [prefs, set] = useState(loadPrefs);
  const save = (p: Partial<Prefs>) => set(savePrefs(p));
  return <details className="file-options media-options">
    <summary>Video on this device</summary>
    {!watch && <label>Camera target
      <select value={prefs.cameraHeight ?? 720} onChange={e => save({cameraHeight:Number(e.target.value) as Prefs['cameraHeight']})}>
        {[360,720,1080].map(h => <option value={h} key={h}>{h}p</option>)}
      </select>
    </label>}
    {(['sendLimit','receiveLimit'] as const).map(key => watch && key === 'sendLimit' ? null :
      <label key={key}>{key === 'sendLimit' ? 'Send per connection' : 'Receive per connection'}
        <select value={prefs[key] ?? ''} onChange={e => save({[key]:e.target.value || undefined})}>
          <option value="">No extra limit</option>
          <option value="low">Low</option><option value="balanced">Balanced</option><option value="high">High</option>
        </select>
      </label>)}
    {!watch && features.adaptiveBitrate && <label>Shared upload budget
      <select value={prefs.uploadKbps ?? 5000} onChange={e => save({uploadKbps:Number(e.target.value)})}>
        {[1000,2500,5000,10000].map(n => <option key={n} value={n}>{n/1000} Mbps</option>)}
      </select>
    </label>}
    <small>Camera changes apply when reopened. Bandwidth limits apply next join.</small>
    {!watch && features.browserRecording && <>
      <label>Local video per source
        <select value={prefs.clipRate ?? 950} onChange={e => save({clipRate:Number(e.target.value) as Prefs['clipRate']})}>
          {[500,950,2000].map(n => <option key={n} value={n}>{n} kbps</option>)}
        </select>
      </label>
      <small>Starts with your next local recording. Higher rates need more space and transfer time.</small>
    </>}
    {session && relayConfig && <RelayControls session={session} />}
    {session && <Network session={session} />}
    {session?.saveData && <small>Low bandwidth mode is on.</small>}
  </details>;
}

function RelayControls({session}: {session:Session}) {
  const [, update] = useState(0);
  useEffect(() => session.subscribe(() => update(n=>n+1)), [session]);
  const relay = session.room.relay;
  if (!relayConfig || !relay || !(session.isGm || session.personal) || session.startedAt === null) return null;
  const target = new URL(session.isGm ? relayConfig.whip : relayConfig.whep);
  const inactive = relay.state === 'direct';
  return <details>
    <summary>Experimental camera relay · {relay.state}</summary>
    <p>{target.host} will handle the GM camera. Voice, chat and files stay direct. Access depends on this server’s policy.</p>
    {relay.issue && <p role="alert">{relay.issue}</p>}
    {!inactive ? <button onClick={() => relay.stop()}>Return to direct video</button>
    : session.saveData ? <p>Turn off Low bandwidth mode to use the relay.</p>
    : !session.canRelay ? <p>Requires a live GM relay and full video.</p>
    : session.isGm && !session.room.outgoing?.getVideoTracks()[0]?.enabled ? <p>Turn on the camera first.</p>
    : <form onSubmit={e => {
      e.preventDefault();
      const token = new FormData(e.currentTarget).get('token');
      e.currentTarget.reset();
      void session.startRelay(String(token || '').trim());
    }}>
      <label>{session.isGm ? 'Publish' : 'View'} token (if required)
        <input type="password" autoComplete="off" name="token" maxLength={4096} />
      </label>
      <button type="submit">{session.isGm ? 'Publish my camera' : 'View GM camera'} via {target.host}</button>
    </form>}
  </details>;
}

function Network({ session }: { session:Session }) {
  const [open, expand] = useState(false);
  const [samples, show] = useState<Sample[]>([]);
  useEffect(() => {
    if (!open) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const stats = new Diagnostics();
    const room = session.room;
    async function read() {
      const peers = [...room.peers.values()];
      const groups = await Promise.all(room.connections().map(c => {
        const p = peers.find(p => p.uuid === c.uuid);
        const recorder = p && session.roster.get(p.id)?.rec;
        const label = recorder ? (session.isGm ? 'OBS ' + p.id : 'Recording') : p?.name || 'Table';
        return stats.read(c, label).catch(() => []);
      }));
      if (!active) return;
      show(groups.flat());
      timer = setTimeout(read, 2000);
    }
    void read();
    return () => { active = false; clearTimeout(timer); };
  }, [open, session]);
  const budget = session.room.budget;
  return <details onToggle={e => expand(e.currentTarget.open)}>
    <summary>Connection details</summary>
    {budget && <p>Upload budget · {budget.current} / {budget.limit} kbps · {session.room.priority}
      {budget.reduced && ' · Background transfers slowed'}</p>}
    <small>Measured media rates every two seconds. Caps are targets. Lost packets are cumulative. A dash means unavailable.</small>
    {!samples.length && <p>Waiting for active media…</p>}
    {samples.map((s,i) => <p key={i} style={{overflowWrap:'anywhere'}}>
      <b>{s.out ? 'To' : 'From'} {s.peer} · {s.source}</b><br/>
      {s.kbps ?? '–'} kbps {s.cap && ' · cap ' + s.cap + ' kbps'}
      {s.width && <><br/>{s.width}×{s.height} · {s.fps ?? '–'} fps</>}
      <br/>{s.route} · RTT {s.rtt ?? '–'} ms · lost {s.lost ?? '–'}
    </p>)}
  </details>;
}

export function ActiveRecordings({session}: {session: Session}) {
  const [, update] = useState(0);
  useEffect(() => features.liveStreamReconfiguration ? session.subscribe(() => update(n => n + 1)) : undefined, [session]);
  if (!features.liveStreamReconfiguration) return null;
  return <>{[...session.roster.values()].filter(e => e.rec).map(e =>
    <form className="row" key={e.id} onSubmit={event => {
      event.preventDefault();
      const value = new FormData(event.currentTarget).get('quality');
      if (window.confirm('Change live video for OBS ' + e.id + '? This can affect the recording immediately.'))
        session.updateRecordingSource(e.id, videoRequest(value));
    }}>
      <label>OBS · {e.id} <select name="quality" defaultValue={e.liveVideo ?? ''}>
        <option value="">Use link</option><option value="call">Call</option><option value="best">Best</option>
        <option value="low">Low</option><option value="balanced">Balanced</option>
      </select></label>
      <button>Apply to active source</button>
    </form>)}</>;
}
