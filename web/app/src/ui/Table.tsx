import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { buildLink, type JoinLink } from '../protocol/link';
import { listDevices, openTrack, type Devices } from '../rtc/media';
import { Room } from '../rtc/room';
import { loadPrefs, savePrefs } from '../state/prefs';
import type { JoinResult } from './JoinScreen';
import { Tile } from './Tile';

interface Props {
  link: JoinLink;
  id: string;
  joined: JoinResult;
  onLeft: () => void;
}

/** Re-render whenever the room reports a change. */
function useRoom(room: Room): number {
  const version = useRef(0);
  return useSyncExternalStore(
    (notify) => {
      room.onChange = () => {
        version.current++;
        notify();
      };
      return () => {
        room.onChange = () => undefined;
      };
    },
    () => version.current,
  );
}

export function Table({ link, id, joined, onLeft }: Props) {
  const room = useMemo(
    () => new Room({ room: link.room, password: joined.password, id, name: joined.name }),
    // One room object for the life of this screen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  useRoom(room);
  const [micOn, setMicOn] = useState(joined.micOn);
  const [camOn, setCamOn] = useState(joined.camOn);
  const [error, setError] = useState<string>();
  const [volumes, setVolumes] = useState(() => loadPrefs().volumes);
  const [devices, setDevices] = useState<Devices>({ cameras: [], mics: [], speakers: [] });
  const [open, setOpen] = useState<'mic' | 'cam' | null>(null);
  const [copied, setCopied] = useState(false);
  const [, bump] = useState(0);
  const stream = joined.stream;

  useEffect(() => {
    let alive = true;
    room.join(stream, { mic: joined.micOn, cam: joined.camOn }).catch((err: unknown) => {
      if (alive) setError((err as Error)?.message || 'Could not connect to the room.');
    });
    void listDevices().then((d) => alive && setDevices(d));
    const onDevices = () => void listDevices().then((d) => alive && setDevices(d));
    navigator.mediaDevices.addEventListener('devicechange', onDevices);
    return () => {
      alive = false;
      navigator.mediaDevices.removeEventListener('devicechange', onDevices);
      void room.leave();
      stream.getTracks().forEach((t) => t.stop());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [open]);

  const hasMic = stream.getAudioTracks().length > 0;
  const hasCam = stream.getVideoTracks().length > 0;

  const toggle = (kind: 'mic' | 'cam') => {
    const next = { mic: kind === 'mic' ? !micOn : micOn, cam: kind === 'cam' ? !camOn : camOn };
    stream.getAudioTracks().forEach((t) => (t.enabled = next.mic));
    stream.getVideoTracks().forEach((t) => (t.enabled = next.cam));
    setMicOn(next.mic);
    setCamOn(next.cam);
    savePrefs({ micOn: next.mic, camOn: next.cam });
    room.setMedia({ mic: next.mic && hasMic, cam: next.cam && hasCam });
  };

  const switchDevice = async (kind: 'mic' | 'cam', deviceId: string) => {
    setOpen(null);
    try {
      const track = await openTrack(kind === 'mic' ? 'audio' : 'video', deviceId);
      track.enabled = kind === 'mic' ? micOn : camOn;
      const old = kind === 'mic' ? stream.getAudioTracks()[0] : stream.getVideoTracks()[0];
      await room.replaceTrack(old, track);
      savePrefs(kind === 'mic' ? { micId: deviceId } : { camId: deviceId });
      bump((n) => n + 1);
    } catch (err) {
      setError(`Could not switch the ${kind === 'mic' ? 'microphone' : 'camera'}: ${(err as Error).message}`);
    }
  };

  const setVolume = (peerId: string, v: number) => {
    const next = { ...volumes, [peerId]: v };
    setVolumes(next);
    savePrefs({ volumes: next });
  };

  const copyInvite = async () => {
    const url = buildLink(location.href, { room: link.room, password: joined.password, game: link.game });
    await navigator.clipboard.writeText(url).catch(() => undefined);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const leave = () => {
    void room.leave();
    stream.getTracks().forEach((t) => t.stop());
    onLeft();
  };

  const peers = [...room.peers.values()].sort((a, b) => a.name.localeCompare(b.name));
  const count = peers.length + 1;
  const cols = Math.ceil(Math.sqrt(count));
  const currentMic = stream.getAudioTracks()[0]?.getSettings().deviceId;
  const currentCam = stream.getVideoTracks()[0]?.getSettings().deviceId;

  return (
    <div className="table" data-status={room.status} data-peers={peers.length}>
      <header className="topbar">
        <span className="game">{link.game ?? 'Table'}</span>
        <span className="grow" />
        {/* Temporary until the GM's Game settings page hands out links (M2). */}
        <button className="quiet" onClick={() => void copyInvite()}>{copied ? 'Copied ✓' : '⧉ Copy invite link'}</button>
      </header>

      {room.status === 'reconnecting' && <div className="banner">Connection to the room was lost. Reconnecting… People you already see stay connected.</div>}
      {room.status === 'failed' && <div className="banner bad">Could not reconnect to the room. <button className="quiet" onClick={() => location.reload()}>Reload</button></div>}
      {room.newerVersionSeen && <div className="banner">Someone at the table uses a newer version of this page. <button className="quiet" onClick={() => location.reload()}>Reload to update</button></div>}
      {error && <div className="banner bad">{error} <button className="quiet" onClick={() => setError(undefined)}>Dismiss</button></div>}

      <main className="grid" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
        <Tile id={id} name={joined.name} stream={stream} mic={micOn && hasMic} cam={camOn && hasCam} me />
        {peers.map((p) => (
          <Tile
            key={p.id}
            id={p.id}
            name={p.name}
            stream={p.stream}
            mic={p.mic}
            cam={p.cam}
            link={p.link}
            volume={volumes[p.id] ?? 1}
            onVolume={(v) => setVolume(p.id, v)}
            speakerId={joined.speakerId}
          />
        ))}
        {room.status === 'connecting' && !error && <div className="hint">Connecting…</div>}
        {room.status === 'connected' && peers.length === 0 && <div className="hint">Nobody else is here yet.</div>}
      </main>

      <footer className="bottombar">
        <span className="grow" />
        <DeviceButton
          label={hasMic ? (micOn ? '🎤 Mic' : '🎤 Mic off') : '🎤 No mic'}
          on={micOn && hasMic}
          disabled={!hasMic}
          onToggle={() => toggle('mic')}
          open={open === 'mic'}
          onOpen={() => setOpen(open === 'mic' ? null : 'mic')}
          list={devices.mics}
          current={currentMic}
          onPick={(d) => void switchDevice('mic', d)}
          kind="mic"
        />
        <DeviceButton
          label={hasCam ? (camOn ? '📷 Camera' : '📷 Camera off') : '📷 No camera'}
          on={camOn && hasCam}
          disabled={!hasCam}
          onToggle={() => toggle('cam')}
          open={open === 'cam'}
          onOpen={() => setOpen(open === 'cam' ? null : 'cam')}
          list={devices.cameras}
          current={currentCam}
          onPick={(d) => void switchDevice('cam', d)}
          kind="cam"
        />
        <button className="leave" onClick={leave}>Leave</button>
        <span className="grow" />
      </footer>
    </div>
  );
}

function DeviceButton(p: {
  label: string;
  on: boolean;
  disabled: boolean;
  onToggle: () => void;
  open: boolean;
  onOpen: () => void;
  list: MediaDeviceInfo[];
  current?: string;
  onPick: (deviceId: string) => void;
  kind: 'mic' | 'cam';
}) {
  return (
    <div className={'split' + (p.on ? '' : ' off')} data-kind={p.kind} onClick={(e) => e.stopPropagation()}>
      <button className="split-main" onClick={p.onToggle} disabled={p.disabled} aria-pressed={p.on}>{p.label}</button>
      <button className="split-arrow" onClick={p.onOpen} disabled={p.list.length === 0} aria-label="Choose device">▾</button>
      {p.open && (
        <div className="popover up">
          {p.list.map((d, i) => (
            <button key={d.deviceId || i} className={'item' + (d.deviceId === p.current ? ' current' : '')} onClick={() => p.onPick(d.deviceId)}>
              {d.label || `Device ${i + 1}`}{d.deviceId === p.current ? ' ✓' : ''}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
