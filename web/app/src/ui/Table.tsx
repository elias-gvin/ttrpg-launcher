import { useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { buildLink, type JoinLink } from '../protocol/link';
import { listDevices, openTrack, type Devices } from '../rtc/media';
import { loadPrefs, savePrefs } from '../state/prefs';
import type { ChatItem } from '../state/chat';
import { Session, type GmSide, type Phase } from '../state/session';
import { Chat } from './Chat';
import type { JoinResult } from './JoinScreen';
import { Tile } from './Tile';

export type LeftReason = 'left' | 'denied' | 'removed' | 'ended';

interface Props {
  link: JoinLink;
  id: string;
  joined: JoinResult;
  onLeft: (reason: LeftReason) => void;
  /** Present on the GM's page. */
  gm?: GmSide;
  /** The GM's page puts its Table / Game settings switch here. */
  topSlot?: ReactNode;
  /** Lets the GM's Game settings page see who is at the table. */
  onSession?: (s: Session | null) => void;
  /** GM only: continue the timer of a session that ran before a reload. */
  startedAt?: number;
  /** GM only: the chat of that session so far. */
  history?: ChatItem[];
}

/** Re-render whenever the session reports a change. */
export function useSession(session: Session | null): number {
  const store = useMemo(() => {
    let version = 0;
    return {
      subscribe: (notify: () => void) => session?.subscribe(() => { version++; notify(); }) ?? (() => undefined),
      get: () => version,
    };
  }, [session]);
  return useSyncExternalStore(store.subscribe, store.get);
}

export function Table({ link, id, joined, onLeft, gm, topSlot, onSession, startedAt, history }: Props) {
  const session = useMemo(
    () => new Session({
      room: link.room, password: joined.password, id, name: joined.name, avatar: joined.avatar,
      gmId: link.gm, key: link.key, guest: link.guest, watch: link.role === 'watch', gm, startedAt, history,
    }),
    // One session object for the life of this screen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  useSession(session);
  const room = session.room;
  const watch = link.role === 'watch';
  const [micOn, setMicOn] = useState(joined.micOn);
  const [camOn, setCamOn] = useState(joined.camOn);
  const [error, setError] = useState<string>();
  const [volumes, setVolumes] = useState(() => loadPrefs().volumes);
  const [devices, setDevices] = useState<Devices>({ cameras: [], mics: [], speakers: [] });
  const [open, setOpen] = useState<'mic' | 'cam' | 'end' | null>(null);
  const [copied, setCopied] = useState(false);
  const [, bump] = useState(0);
  const [chatOpen, setChatOpen] = useState(() => localStorage.getItem('table.chat') !== 'closed');
  const [chatSeen, setChatSeen] = useState(0);
  const stream = joined.stream;

  useEffect(() => {
    let alive = true;
    onSession?.(session);
    room.join(stream, { mic: joined.micOn, cam: joined.camOn }).catch((err: unknown) => {
      if (alive) setError((err as Error)?.message || 'Could not connect to the room.');
    });
    const refresh = () => { if (!watch) void listDevices().then((d) => alive && setDevices(d)); };
    refresh();
    navigator.mediaDevices.addEventListener('devicechange', refresh);
    return () => {
      alive = false;
      navigator.mediaDevices.removeEventListener('devicechange', refresh);
      onSession?.(null);
      void room.leave();
      stream.getTracks().forEach((t) => t.stop());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The GM said no, removed this page, or ended the session.
  const phase: Phase = session.phase;
  useEffect(() => {
    if (phase === 'denied' || phase === 'removed' || phase === 'ended') {
      stream.getTracks().forEach((t) => t.stop());
      onLeft(phase);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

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
    onLeft('left');
  };

  const peers = session.visible().sort((a, b) =>
    a.id === session.gmId ? -1 : b.id === session.gmId ? 1 : a.name.localeCompare(b.name));
  const count = peers.length + (watch ? 0 : 1);
  const cols = Math.max(1, Math.ceil(Math.sqrt(count)));
  const currentMic = stream.getAudioTracks()[0]?.getSettings().deviceId;
  const currentCam = stream.getVideoTracks()[0]?.getSettings().deviceId;
  const watchers = session.watchers();
  const connected = room.status === 'connected';

  // A free room has no GM page, and the chat runs through the GM's page.
  const hasChat = phase !== 'free';
  const chatCount = session.chatView().length;
  useEffect(() => {
    if (chatOpen) setChatSeen(chatCount);
  }, [chatOpen, chatCount]);
  const unread = chatOpen ? 0 : Math.max(0, chatCount - chatSeen);
  const toggleChat = () => {
    localStorage.setItem('table.chat', chatOpen ? 'closed' : 'open');
    setChatOpen(!chatOpen);
  };

  let hint: string | null = null;
  if (room.status === 'connecting' && !error) hint = 'Connecting…';
  else if (connected && phase === 'waiting') {
    hint = session.gmPresent ? 'Waiting for the GM to let you in…' : null;
  } else if (connected && peers.length === 0) hint = 'Nobody else is here yet.';

  return (
    <div className="table" data-status={room.status} data-phase={phase} data-peers={peers.length}>
      <header className="topbar">
        <span className="game">{link.game ?? 'Table'}</span>
        {watchers > 0 && <span className="dim small" data-spectators={watchers} title="Spectators watch and listen; they cannot be seen or heard">👁 {watchers} {watchers === 1 ? 'spectator' : 'spectators'}</span>}
        <span className="grow" />
        {topSlot}
        {/* A free room has no GM page to hand out links. */}
        {phase === 'free' && <button className="quiet" onClick={() => void copyInvite()}>{copied ? 'Copied ✓' : '⧉ Copy invite link'}</button>}
      </header>

      {room.status === 'reconnecting' && <div className="banner">Connection to the room was lost. Reconnecting… People you already see stay connected.</div>}
      {room.status === 'failed' && <div className="banner bad">Could not reconnect to the room. <button className="quiet" onClick={() => location.reload()}>Reload</button></div>}
      {room.newerVersionSeen && <div className="banner">Someone at the table uses a newer version of this page. <button className="quiet" onClick={() => location.reload()}>Reload to update</button></div>}
      {connected && phase === 'in' && !session.gmPresent && <div className="banner">The GM is not connected right now. The call goes on; new people can join when the GM is back.</div>}
      {error && <div className="banner bad">{error} <button className="quiet" onClick={() => setError(undefined)}>Dismiss</button></div>}

      <div className="middle">
      <div className="stage">
      {/* Above the tiles, not over them: the person's own camera picture made it hard to read (GM, 2026-12-16). */}
      {connected && phase === 'waiting' && !session.gmPresent && (
        <div className="not-started" data-waiting="1">
          <b>The game has not started yet</b>
          <span>This page joins by itself when the GM starts the session. You can leave it open.</span>
          <span className="small">If the GM says the session is already running, this link is out of date: ask for the current one.</span>
        </div>
      )}

      <main className="grid" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
        {!watch && <Tile id={id} name={session.selfName} avatar={session.selfAvatar} stream={stream} mic={micOn && hasMic} cam={camOn && hasCam} me />}
        {peers.map((p) => (
          <Tile
            key={p.id}
            id={p.id}
            name={p.name}
            avatar={p.avatar}
            stream={p.stream}
            mic={p.mic}
            cam={p.cam}
            link={p.link}
            volume={volumes[p.id] ?? 1}
            onVolume={(v) => setVolume(p.id, v)}
            speakerId={joined.speakerId}
            onRemove={session.isGm ? () => session.remove(p.id) : undefined}
          />
        ))}
        {hint && <div className="hint">{hint}</div>}
      </main>
      </div>
      {hasChat && chatOpen && <Chat session={session} me={id} watch={watch} />}
      {hasChat && (
        <nav className="rail">
          <button className={'rail-btn' + (chatOpen ? ' on' : '')} data-act="chat-toggle" aria-pressed={chatOpen} title={chatOpen ? 'Hide the chat' : 'Show the chat'} onClick={toggleChat}>
            💬{unread > 0 && <span className="badge" data-unread={unread}>{unread > 99 ? '99+' : unread}</span>}
          </button>
        </nav>
      )}
      </div>

      <footer className="bottombar">
        <span className="side">
          {watch && <span className="spectator" title="You came in through a spectator link">👁 Spectator · you see and hear the table; nobody sees or hears you</span>}
        </span>
        {!watch && (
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
        )}
        {!watch && (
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
        )}
        {session.isGm ? (
          <div className="split" onClick={(e) => e.stopPropagation()}>
            <button className="leave" data-act="end" onClick={() => setOpen(open === 'end' ? null : 'end')}>End session…</button>
            {open === 'end' && (
              <div className="popover up confirm">
                End the session for everyone?
                <div className="row">
                  <button className="item danger" data-act="end-yes" onClick={() => void session.end()}>End session</button>
                  <button className="item" onClick={() => setOpen(null)}>Cancel</button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <button className="leave" onClick={leave}>Leave</button>
        )}
        <span className="side right">{session.startedAt !== null && <Timer since={session.startedAt} />}</span>
      </footer>
    </div>
  );
}

/** How long the session has been going. It never pauses (GM's decision, OPEN-QUESTIONS 50). */
function Timer({ since }: { since: number }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const s = Math.max(0, Math.floor((now - since) / 1000));
  const pad = (n: number) => String(n).padStart(2, '0');
  return <span className="timer" title="Session time">⏱ {Math.floor(s / 3600)}:{pad(Math.floor(s / 60) % 60)}:{pad(s % 60)}</span>;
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
