// Music (N12): the GM's 🎵 menu in the bottom bar, and the small music bar everyone sees
// while music plays. The GM's page opens the source and its level here (rtc/music.ts);
// the session sends it. Players only choose what they hear: their own volume and "Mute
// for me" (V1-SCOPE v1.2: they cannot stop the music).

import { useEffect, useRef, useState } from 'react';
import { canPickSpeakers, listDevices } from '../rtc/media';
import { captureMusic, clampLevel, isMusicDevice, isOutputMonitor, MUSIC_DEVICE, MusicMix, pickMusicDevice, type MusicSource } from '../rtc/music';
import { loadPrefs, savePrefs } from '../state/prefs';
import type { Session } from '../state/session';
import { ChevronIcon, MusicIcon } from './icons';

/** Under the voices by default: music at full level drowns the table. */
const DEFAULT_VOLUME = 0.7;

/** GM: the music source, its level and the calls to start and stop it. */
export function useGmMusic(session: Session, away: boolean, fake?: boolean) {
  const mix = useRef<MusicMix | null>(null);
  const [level, setLevelState] = useState(() => clampLevel(loadPrefs().musicLevel ?? 1));
  const [deviceId, setDeviceId] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  // Whether the GM's page plays what it sends. Only the music device by default: any other
  // input (a microphone, "Monitor of" the real speakers) already reaches the GM, and
  // playing it again here would feed it back into itself.
  const [hear, setHear] = useState(false);
  const [label, setLabel] = useState<string | undefined>();
  /** The music is sent but the browser holds its sound until a click on this page (a page opened again). */
  const [held, setHeld] = useState(false);

  const close = () => {
    mix.current?.close();
    mix.current = null;
    setHeld(false);
    setDeviceId(undefined);
    setLabel(undefined);
  };

  const stop = async () => {
    close();
    await session.stopMusic();
  };

  const start = async (source: MusicSource) => {
    if (busy) return;
    setBusy(true);
    session.setMusicProblem(undefined);
    let input: MediaStream;
    try {
      input = await captureMusic(source, fake);
    } catch (err) {
      setBusy(false);
      const name = (err as DOMException)?.name;
      // Closing the browser's picker is a "no", not a problem.
      if (name === 'NotAllowedError' && source.kind === 'tab') return;
      if (name === 'AbortError') return;
      const why = name === 'NotReadableError' ? 'it is in use by another program'
        : name === 'NotFoundError' || name === 'OverconstrainedError' ? 'it is not there any more'
        : (err as Error)?.message || String(err);
      session.setMusicProblem(`Could not open the music source: ${why}`);
      return;
    }
    const next = new MusicMix(input, level);
    next.setPaused(away);
    // The tab was closed or "Stop sharing" was pressed, or the device went away. Listened
    // for before the wait below, and checked after it, so an end during the wait counts.
    const ended = () => input.getAudioTracks().some((t) => t.readyState === 'ended');
    for (const t of input.getAudioTracks()) {
      t.addEventListener('ended', () => {
        if (mix.current === next) void stop();
      });
    }
    const ok = await session.startMusic(next.output, source.kind);
    setBusy(false);
    if (!ok) return next.close();
    // The old mix's output was stopped by the room when the new stream took its place.
    mix.current?.close();
    mix.current = next;
    next.onState = () => { if (mix.current === next) setHeld(!next.running); };
    setHeld(!next.running);
    const name = input.getAudioTracks()[0]?.label ?? '';
    setLabel(source.kind === 'device' ? name : undefined);
    setHear(source.kind === 'device' && isMusicDevice(name));
    // The ID the browser actually opened (the one asked for, or the default input when none was).
    const opened = source.kind === 'device' ? input.getAudioTracks()[0]?.getSettings().deviceId || source.deviceId : undefined;
    setDeviceId(opened);
    if (opened) savePrefs({ musicId: opened });
    if (ended()) void stop();
  };

  const setLevel = (v: number) => {
    const l = clampLevel(v);
    setLevelState(l);
    savePrefs({ musicLevel: l });
    mix.current?.setLevel(l);
  };

  // ☕ Away (N5): what the GM sends is paused, as the GM's other sound is.
  useEffect(() => mix.current?.setPaused(away), [away]);
  // The table closes: let go of the source.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => () => close(), []);
  // The session ended or the room dropped the stream.
  useEffect(() => {
    if (!session.musicOn && mix.current) close();
  });

  return { level, setLevel, start, stop, deviceId, busy, hear, setHear, label, held };
}

export type GmMusic = ReturnType<typeof useGmMusic>;

const MONITOR_WARNING = 'This is everything your computer plays, the players’ voices too: they will hear themselves. Use “TTRPG Music” or a browser tab.';

/** GM: the 🎵 button in the bottom bar and its menu. */
export function MusicMenu(p: { session: Session; music: GmMusic; inputs: MediaDeviceInfo[]; open: boolean; onOpen: () => void; onClose: () => void }) {
  const { session, music } = p;
  // Listed again whenever the menu opens: the GM may have just made the music device, and
  // a page that never opened a microphone gets names only after the first input is opened.
  const [fresh, setFresh] = useState<MediaDeviceInfo[] | null>(null);
  useEffect(() => {
    if (!p.open) return;
    let alive = true;
    void listDevices().then((d) => alive && setFresh(d.mics)).catch(() => undefined);
    return () => { alive = false; };
  }, [p.open]);
  const list = fresh ?? p.inputs;
  const on = session.musicOn;
  const suggested = pickMusicDevice(list, loadPrefs().musicId);
  // The music device first, then the rest as the browser lists them.
  const inputs = [...list].sort((a, b) => Number(isMusicDevice(b.label)) - Number(isMusicDevice(a.label)));
  const hasDevice = list.some((d) => isMusicDevice(d.label));
  const pick = (source: MusicSource) => {
    p.onClose();
    void music.start(source);
  };
  const name = on
    ? `Music is playing for everyone, from ${session.musicSource === 'tab' ? 'a browser tab' : 'a sound device'}. Click for the music menu`
    : 'Music for everyone: from a sound device or a browser tab';
  return (
    <div className={'split music' + (on ? ' on' : '')} onClick={(e) => e.stopPropagation()}>
      <button
        className="music-btn ico menu"
        data-act="music-menu"
        data-music={on ? session.musicSource ?? 'on' : 'off'}
        aria-haspopup="menu"
        aria-expanded={p.open}
        title={name}
        aria-label={name}
        onClick={p.onOpen}
      ><MusicIcon /><span className="caret"><ChevronIcon size={12} /></span></button>
      {p.open && (
        <div className="popover up music-menu" data-menu="music" role="menu">
          <span className="small dim menu-head">Music source</span>
          {inputs.map((d, i) => {
            const current = on && session.musicSource === 'device' && music.deviceId === d.deviceId;
            return (
              <button
                key={d.deviceId || i}
                className={'item' + (current ? ' current' : '') + (!on && d.deviceId === suggested ? ' accent' : '')}
                data-act="music-device"
                data-device-id={d.deviceId}
                data-suggested={d.deviceId === suggested ? '1' : undefined}
                role="menuitemradio"
                aria-checked={current}
                disabled={music.busy}
                title={isOutputMonitor(d.label) ? MONITOR_WARNING : undefined}
                data-music-monitor={isOutputMonitor(d.label) ? '1' : undefined}
                onClick={() => pick({ kind: 'device', deviceId: d.deviceId })}
              >🎚 {d.label || `Input ${i + 1}`}{isOutputMonitor(d.label) ? ' ⚠' : ''}{current ? ' ✓' : ''}</button>
            );
          })}
          <button
            className={'item' + (on && session.musicSource === 'tab' ? ' current' : '')}
            data-act="music-tab"
            role="menuitemradio"
            aria-checked={on && session.musicSource === 'tab'}
            disabled={music.busy}
            onClick={() => pick({ kind: 'tab' })}
          >🌐 {on && session.musicSource === 'tab' ? 'Another browser tab…' : 'Music from a browser tab…'}</button>
          {!hasDevice && (
            <span className="small dim note" data-music-no-device>
              No “{MUSIC_DEVICE}” device found. Any input works; a browser tab works without setting anything up.
            </span>
          )}
          {on && (
            <>
              <hr />
              <LevelSlider music={music} />
              <button className="item danger" data-act="music-stop" onClick={() => { p.onClose(); void music.stop(); }}>⏹ Stop music</button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function LevelSlider({ music }: { music: GmMusic }) {
  return (
    <label className="music-level" title="How loud the music is for everyone, before their own volume">
      <span className="small">Sent to everyone</span>
      <input type="range" min={0} max={1} step={0.05} value={music.level} data-music-level onChange={(e) => music.setLevel(Number(e.target.value))} />
    </label>
  );
}

/**
 * The music bar: shown while music plays. Everyone: "🎵 Music", their own volume and
 * "Mute for me", kept on this device. The GM also: the level sent to everyone and Stop.
 * It plays the music too (silent while away).
 */
export function MusicBar(p: { session: Session; music?: GmMusic; away: boolean; speakerId?: string }) {
  const { session } = p;
  const [volume, setVolume] = useState(() => clampLevel(loadPrefs().musicVolume ?? DEFAULT_VOLUME));
  const [muted, setMuted] = useState(() => loadPrefs().musicMuted === true);
  if (!session.musicOn) return null;
  const stream = session.musicStream;
  // The GM playing a tab hears the tab itself; playing it here as well would double it.
  const fromTab = session.isGm && session.musicSource === 'tab';
  // The GM's page plays a device's sound only when asked (useGmMusic: feedback otherwise).
  const play = !session.isGm || !!p.music?.hear;
  const monitor = session.isGm && !fromTab && !!p.music?.label && isOutputMonitor(p.music.label);
  return (
    <div className="music-bar" data-music-bar data-music-playing={stream ? '1' : '0'}>
      <span className="music-name" title={fromTab ? 'Music from a browser tab' : 'Music from the GM'}>🎵<span className="wide-only"> Music</span></span>
      {fromTab ? (
        <span className="small dim" data-music-from-tab>from a tab · you hear the tab itself</span>
      ) : (
        <>
          {play && (<>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={volume}
            disabled={muted}
            data-music-volume
            aria-label="Music volume for me"
            title="Music volume, on this device only"
            onChange={(e) => {
              const v = clampLevel(Number(e.target.value));
              setVolume(v);
              savePrefs({ musicVolume: v });
            }}
          />
          <button
            className={'quiet music-mute' + (muted ? ' on' : '')}
            data-act="music-mute"
            aria-pressed={muted}
            title={muted ? 'Play the music on this device again' : 'No music on this device; the others still hear it'}
            onClick={() => {
              setMuted(!muted);
              savePrefs({ musicMuted: !muted });
            }}
          >{muted ? '🔇' : '🔈'}<span className="wide-only">{muted ? ' Unmute' : ' Mute for me'}</span></button>
          </>)}
          {session.isGm && p.music && (
            <label className="small music-hear" title="Play what you send on this page too. Leave off when you already hear the source, or it loops back.">
              <input type="checkbox" checked={p.music.hear} data-music-hear onChange={(e) => p.music!.setHear(e.target.checked)} /> Hear it here
            </label>
          )}
          {stream && play && <MusicSound stream={stream} volume={volume} muted={muted || p.away} speakerId={p.speakerId} />}
        </>
      )}
      {monitor && <span className="small warn" data-music-monitor-warning title={MONITOR_WARNING}>⚠ Players will hear themselves</span>}
      {session.isGm && p.music && (
        <>
          <span className="sep" />
          <LevelSlider music={p.music} />
          <button className="quiet danger" data-act="music-stop-bar" title="Stop the music for everyone" onClick={() => void p.music!.stop()}>⏹ Stop</button>
        </>
      )}
      {!stream && !session.isGm && <span className="small dim">connecting…</span>}
    </div>
  );
}

/** Plays the music on this page, at this person's own volume, through their chosen speakers. */
export function MusicSound(p: { stream: MediaStream; volume: number; muted: boolean; speakerId?: string }) {
  const el = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    const a = el.current;
    if (!a) return;
    if (a.srcObject !== p.stream) a.srcObject = p.stream;
    // A page that was not clicked yet may not start sound: the first click starts it.
    let undo: (() => void) | undefined;
    void a.play().catch(() => {
      const again = () => { void a.play().catch(() => undefined); undo?.(); };
      window.addEventListener('pointerdown', again);
      undo = () => window.removeEventListener('pointerdown', again);
    });
    return () => undo?.();
  }, [p.stream]);
  useEffect(() => {
    const a = el.current;
    if (!a) return;
    a.volume = p.volume;
    a.muted = p.muted;
  }, [p.volume, p.muted]);
  useEffect(() => {
    const a = el.current as (HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> }) | null;
    if (a && canPickSpeakers && p.speakerId) void a.setSinkId?.(p.speakerId).catch(() => undefined);
  }, [p.speakerId]);
  return <audio ref={el} autoPlay data-music-sound />;
}
