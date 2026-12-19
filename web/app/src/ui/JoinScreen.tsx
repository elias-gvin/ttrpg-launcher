import { useEffect, useRef, useState } from 'react';
import type { JoinLink } from '../protocol/link';
import { canPickSpeakers, capture, fakeCapture, listDevices, watchLevel, type Devices } from '../rtc/media';
import { loadPrefs, savePrefs } from '../state/prefs';
import { pickAvatar } from './avatar';
import { Avatar } from './Tile';

export interface JoinResult {
  saveData?: boolean;
  name: string;
  avatar?: string;
  password?: string;
  stream: MediaStream;
  micOn: boolean;
  camOn: boolean;
  speakerId?: string;
}

interface Props {
  link: JoinLink;
  onJoin: (r: JoinResult) => void;
  /** Shown instead of "You are invited to" (the GM opens their own table). */
  intro?: string;
  action?: string;
  /** The name in the link wins over the one this browser remembers (the GM's name lives in the game). */
  nameFirst?: boolean;
  /** A picture decided elsewhere (the GM's, from Game settings); hides the picker here. */
  fixedAvatar?: string | null;
}

export function JoinScreen({ link, onJoin, intro, action, nameFirst, fixedAvatar }: Props) {
  const prefs = useRef(loadPrefs()).current;
  // With a personal or guest link, the name belongs to that link: the same browser can
  // hold links to several games. Without one, the last name used is offered.
  const linkId = link.id ?? link.guest;
  const nameKey = linkId ? `${link.room}:${linkId}` : null;
  const watch = link.role === 'watch';
  const player = !!link.gm && !nameFirst && !action;
  const [saveData, setSaveData] = useState(() => player && (link.saveData || (prefs.saveData ??
    matchMedia('(pointer: coarse) and (max-width: 700px)').matches)));
  // A shared link (guest or spectator) is used by different people, so nothing is
  // remembered for it beyond this tab: every guest starts with a blank name and picture
  // (GM, 2026-12-17). The tab keeps them, so a reload does not ask again.
  const shared = !!link.guest;
  const tabKey = `table.guest.${link.room}.${link.guest ?? ''}`;
  const tab = useRef<{ name?: string; avatar?: string }>(
    (() => { try { return shared ? JSON.parse(sessionStorage.getItem(tabKey) ?? '{}') : {}; } catch { return {}; } })(),
  ).current;
  const saveTab = (change: { name?: string; avatar?: string }) => {
    Object.assign(tab, change);
    try { sessionStorage.setItem(tabKey, JSON.stringify(tab)); } catch { /* not kept, that is all */ }
  };
  const [ownAvatar, setOwnAvatar] = useState(shared ? tab.avatar : prefs.avatar);
  const avatar = fixedAvatar !== undefined ? fixedAvatar ?? undefined : ownAvatar;
  const chooseAvatar = async (remove = false) => {
    const next = remove ? undefined : (await pickAvatar()) ?? ownAvatar;
    setOwnAvatar(next);
    if (shared) saveTab({ avatar: next });
    else savePrefs({ avatar: next });
  };
  const [name, setName] = useState(shared ? tab.name ?? link.name ?? '' : (nameFirst && link.name) || (nameKey ? prefs.names[nameKey] : prefs.name) || link.name || '');
  const [password, setPassword] = useState(link.password ?? '');
  const [micId, setMicId] = useState(prefs.micId);
  const [camId, setCamId] = useState(prefs.camId);
  const [speakerId, setSpeakerId] = useState(prefs.speakerId);
  const [micOn, setMicOn] = useState(prefs.micOn);
  const [camOn, setCamOn] = useState(!saveData && prefs.camOn);
  const [devices, setDevices] = useState<Devices>({ cameras: [], mics: [], speakers: [] });
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [problem, setProblem] = useState<string>();
  const [level, setLevel] = useState(0);
  const video = useRef<HTMLVideoElement>(null);
  const handedOver = useRef(false);

  // Open camera and microphone; again whenever a device is switched.
  useEffect(() => {
    let cancelled = false;
    let mine: MediaStream | null = null;
    (async () => {
      const c = watch ? { stream: new MediaStream(), problem: undefined }
        : link.fake ? fakeCapture(name || 'fake') : await capture(micId, camId, prefs.cleanup !== false, !saveData);
      if (saveData) for (const t of c.stream.getVideoTracks()) { c.stream.removeTrack(t); t.stop(); }
      if (cancelled) return c.stream.getTracks().forEach((t) => t.stop());
      mine = c.stream;
      setStream(c.stream);
      setProblem(c.problem);
      // Device names are only readable once permission was given.
      if (!watch) setDevices(await listDevices());
    })();
    return () => {
      cancelled = true;
      if (!handedOver.current) mine?.getTracks().forEach((t) => t.stop());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [micId, camId, link.fake, saveData]);

  useEffect(() => {
    if (video.current) video.current.srcObject = stream;
    return stream ? watchLevel(stream, setLevel) : undefined;
  }, [stream]);

  useEffect(() => {
    stream?.getAudioTracks().forEach((t) => (t.enabled = micOn));
    stream?.getVideoTracks().forEach((t) => (t.enabled = camOn));
  }, [stream, micOn, camOn]);

  const hasCam = !!stream?.getVideoTracks().length;
  const hasMic = !!stream?.getAudioTracks().length;
  const needsPassword = !link.password;
  const ready = !!stream && (watch || name.trim().length > 0);

  const join = () => {
    if (!stream || !ready) return;
    handedOver.current = true;
    if (shared) saveTab({ name: name.trim() });
    savePrefs({
      ...(shared ? {} : nameKey ? { names: { ...loadPrefs().names, [nameKey]: name.trim() } } : { name: name.trim() }),
      micId, camId, speakerId, micOn, camOn,
    });
    onJoin({
      saveData,
      name: name.trim(),
      avatar,
      password: password || undefined,
      stream,
      micOn: micOn && hasMic,
      camOn: camOn && hasCam,
      speakerId,
    });
  };

  // Automated runs: join without a click.
  useEffect(() => {
    if (link.auto && ready) join();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [link.auto, ready]);

  // Joining without a click (the GM's Start session): do not flash the preview form for
  // the moment the camera takes to open. It appears only when something needs the person.
  if (link.auto && !problem && (!stream || ready)) {
    return <div className="center"><div className="dim" data-starting="1">Starting…</div></div>;
  }

  return (
    <div className="center">
      <form className="card join" onSubmit={(e) => { e.preventDefault(); join(); }}>
        <div>
          <div className="dim small">{intro ?? (watch ? 'You are invited to watch' : 'You are invited to')}</div>
          <h1>{link.game ?? 'a table'} · {action ?? (watch ? 'watch the table' : 'join the table')}</h1>
        </div>
        <div className="join-cols">
          {!watch && <div className="join-preview">
            {!saveData && <div className="preview">
              <video ref={video} autoPlay playsInline muted style={{ visibility: hasCam && camOn ? 'visible' : 'hidden' }} />
              {(!hasCam || !camOn) && <Avatar name={name} image={avatar} />}
              <span className="nameplate">{name || 'You'}</span>
            </div>}
            <div className="row">
              {!saveData && <button type="button" className={camOn && hasCam ? '' : 'off'} disabled={!hasCam} onClick={() => setCamOn(!camOn)}>
                {hasCam ? (camOn ? 'Camera on' : 'Camera off') : 'No camera'}
              </button>}
              <button type="button" className={micOn && hasMic ? '' : 'off'} disabled={!hasMic} onClick={() => setMicOn(!micOn)}>
                {hasMic ? (micOn ? 'Mic on' : 'Mic off') : 'No microphone'}
              </button>
            </div>
            <div className="meter-row dim small">
              Mic level
              <div className="meter"><div style={{ width: `${Math.round((micOn ? level : 0) * 100)}%` }} /></div>
            </div>
            {fixedAvatar === undefined && (
              <div className="avatar-row dim small">
                <Avatar name={name} image={avatar} />
                <span className="grow">Picture others see when your camera is off</span>
                <button type="button" className="quiet" data-act="avatar" onClick={() => void chooseAvatar()}>{avatar ? 'Change…' : 'Choose…'}</button>
                {avatar && <button type="button" className="quiet dimmed" onClick={() => void chooseAvatar(true)}>Remove</button>}
              </div>
            )}
          </div>}
          <div className="join-fields">
            <label>{watch ? 'Name (optional)' : 'Name'}
              <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} autoFocus placeholder="How others see you" />
              {link.guest && !watch && <span className="faint small">You join as a guest: others see “{name.trim() || 'Guest'} (Guest)”.</span>}
              {watch && <span className="faint small">Everyone can see your name in the spectator list. Leave this blank for a generated label. Your microphone and camera stay off.</span>}
            </label>
            {needsPassword && (
              <label>Room password
                <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Ask your GM" />
              </label>
            )}
            {player && <label className="data-choice"><span><input type="checkbox" data-act="join-data" checked={saveData}
              onChange={e => { setStream(null); setCamOn(false); setSaveData(e.target.checked); savePrefs({ saveData: e.target.checked }); }} /> Save data</span>
              <span className="dim small">Voice, chat and board. No cameras. Screen and music on request.</span></label>}
            {!watch && !saveData && <DeviceSelect label="Camera" list={devices.cameras} value={camId} onChange={setCamId} />}
            {!watch && <DeviceSelect label="Microphone" list={devices.mics} value={micId} onChange={setMicId} />}
            {canPickSpeakers && devices.speakers.length > 0 && (
              <DeviceSelect label="Speakers" list={devices.speakers} value={speakerId} onChange={setSpeakerId} />
            )}
          </div>
        </div>
        {problem && <div className="warn">{problem}</div>}
        <div className="join-foot">
          <div className="dim small grow">
            {watch ? 'You will see and hear the table. Nobody sees or hears you.' : hasMic || hasCam || !stream
              ? 'Use headphones if you can: it keeps your voice from echoing back to the others.'
              : 'You can still join to listen and watch.'}
          </div>
          <button className="primary" disabled={!ready}>{action ? 'Open the table' : watch ? 'Watch the table' : 'Join the table'}</button>
        </div>
      </form>
    </div>
  );
}

function DeviceSelect(props: {
  label: string;
  list: MediaDeviceInfo[];
  value?: string;
  onChange: (id: string) => void;
}) {
  const { label, list, value, onChange } = props;
  return (
    <label>{label}
      <select value={value ?? ''} onChange={(e) => onChange(e.target.value)} disabled={list.length === 0}>
        {(!value || !list.some((d) => d.deviceId === value)) && <option value="">{list.length ? 'Default' : 'None found'}</option>}
        {list.map((d, i) => (
          <option key={d.deviceId || i} value={d.deviceId}>{d.label || `${label} ${i + 1}`}</option>
        ))}
      </select>
    </label>
  );
}
