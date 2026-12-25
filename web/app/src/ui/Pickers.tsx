// The pickers and device rows shared by the settings panel at the table (players and the
// GM) and the GM's Game settings sheet. One set of components, so both places look and
// behave the same (GM, 2026-12-18: "GM picture, name, camera and so on must look the same
// as the players' settings", and the layout drawings and theme cards go to both).

import { useEffect, useId, useRef, useState, type CSSProperties } from 'react';
import { canPickSpeakers, explainMediaError, openTrack, playTestSound, watchLevel, type Devices, type SoundTest } from '../rtc/media';
import { BACKGROUND_LABELS, type CameraBackground } from '../rtc/cameraBackground';
import { CameraPreview, type CameraFiles } from './CameraPreview';
import { BASES, isHex, READY_TINTS, tintOf, tintPreview } from './colors';
import { GRID_SHARE_SPAN, LAYOUTS, type LayoutPref } from './layout';
import { CameraResolution } from './MediaSettings';
import { FONTS, SCALE_MAX, SCALE_MIN, type FontId, type ThemePref } from './theme';

/** The base shown now, for "System". */
const shownBase = (): 'dark' | 'light' => (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');
/** The accent a theme has of its own. */
export const accentOfTheme = (t: ThemePref) => BASES[t === 'system' ? shownBase() : t].accent;

/** A miniature of the screen: the big box is the shared screen, the small ones are faces. */
function LayoutIcon({ id }: { id: LayoutPref }) {
  const face = (x: number, y: number, w: number, h: number) => <rect key={`${x}-${y}`} x={x} y={y} width={w} height={h} rx={1.5} className="f" />;
  const share = (x: number, y: number, w: number, h: number) => <rect x={x} y={y} width={w} height={h} rx={2} className="s" />;
  return (
    <svg viewBox="0 0 48 30" width={48} height={30} aria-hidden>
      {id === 'side' && <>{[2, 11, 20].map((y) => face(2, y, 10, 7))}{share(14, 2, 32, 26)}</>}
      {id === 'top' && <>{[2, 14, 26, 38].map((x) => face(x, 2, 9, 6))}{share(2, 10, 44, 18)}</>}
      {id === 'grid' && (GRID_SHARE_SPAN > 1
        ? <>{share(2, 2, 28.6, 26)}{[2, 16].map((y) => face(32.7, y, 13.3, 12))}</>
        : <>{share(2, 2, 13.3, 12)}{[17.3, 32.7].map((x) => face(x, 2, 13.3, 12))}{[2, 17.3, 32.7].map((x) => face(x, 16, 13.3, 12))}</>)}
      {/* "Speaker big": a person in the big box, the others beside it. */}
      {id === 'speaker' && <>{[2, 11, 20].map((y) => face(2, y, 10, 7))}{share(14, 2, 32, 26)}<circle cx={30} cy={12} r={4} className="a" /><path d="M22 26a8 7 0 0 1 16 0z" className="a" /></>}
      {id === 'auto' && <>{[2, 11, 20].map((y) => face(2, y, 10, 7))}{share(14, 2, 32, 26)}<text x={30} y={20} textAnchor="middle" className="a">A</text></>}
    </svg>
  );
}

/** Where the faces go: small drawings of the screen (GM, 2026-12-17 and 12-18). */
export function LayoutPicker(p: { value: LayoutPref; onChange: (l: LayoutPref) => void }) {
  return (
    <div className="layout-icons" role="radiogroup" aria-label="Layout">
      {LAYOUTS.map((l) => (
        <button key={l.id} type="button" role="radio" aria-checked={p.value === l.id} className={p.value === l.id ? 'on' : ''} data-layout-pick={l.id} title={l.what} onClick={() => p.onChange(l.id)}>
          <LayoutIcon id={l.id} />
          <span>{l.label}</span>
        </button>
      ))}
    </div>
  );
}

/** A small picture of the app in one base theme; the colours are the theme's real ones. */
function ThemeArt({ base, half }: { base: 'dark' | 'light'; half?: boolean }) {
  const c = BASES[base];
  return (
    <span className={'theme-art' + (half ? ' half' : '')} style={{ background: c.bg, borderColor: c.lineStrong }} aria-hidden>
      <span className="bar" style={{ background: c.panel, borderColor: c.line }} />
      <span className="tiles">
        <span style={{ background: c.tile }} />
        <span style={{ background: c.tile }} />
      </span>
      <span className="txt" style={{ background: c.text }} />
      <span className="txt short" style={{ background: c.dim }} />
      <span className="dot" style={{ background: c.accent }} />
    </span>
  );
}

const THEMES: { id: ThemePref; label: string }[] = [
  { id: 'system', label: 'System' },
  { id: 'dark', label: 'Dark' },
  { id: 'light', label: 'Light' },
];

/**
 * The theme as preview cards (GM, 2026-12-18, after the example he sent). `locked` greys
 * every card out (a player while the GM's theme is on); `noSystem` greys out "System"
 * only (the GM choosing the theme for everyone: a game cannot follow each computer).
 */
export function ThemePicker(p: { value: ThemePref | undefined; onChange: (t: ThemePref) => void; locked?: boolean; noSystem?: boolean }) {
  return (
    <div className="theme-cards" role="radiogroup" aria-label="Theme">
      {THEMES.map((t) => {
        const off = !!p.locked || (!!p.noSystem && t.id === 'system');
        const on = !p.locked && p.value === t.id;
        return (
          <button key={t.id} type="button" role="radio" aria-checked={on} className={on ? 'on' : ''} data-theme-pick={t.id} disabled={off} onClick={() => p.onChange(t.id)}>
            {t.id === 'system' ? <span className="theme-split"><ThemeArt base="dark" half /><ThemeArt base="light" half /></span> : <ThemeArt base={t.id} />}
            <span>{t.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/** Ready accent colours: readable on both bases after the contrast correction in colors.ts. */
export const ACCENTS = ['#e0a64a', '#e2674f', '#d9558f', '#9b6fe0', '#4f8fe6', '#2aa6a0', '#4faa5d'];

/**
 * "Own colour" (2026-12-19): a round swatch at the end of a row, a rainbow until a colour
 * is picked, then that colour. The browser's colour input lies over it, invisible, so a
 * click opens the browser's own picker.
 */
function OwnColour(p: { value: string | undefined; start: string; on: boolean; label: string; locked?: boolean; square?: boolean; pickedStyle?: CSSProperties; hook: Record<string, string>; onChange: (hex: string) => void }) {
  return (
    <label className={'swatch own-pick' + (p.square ? ' bg' : '') + (p.on ? ' on picked' : '')} title={p.on && p.value ? `${p.label}: ${p.value}` : p.label} style={p.on && p.value ? (p.pickedStyle ?? ({ '--picked': p.value } as CSSProperties)) : undefined}>
      <span>+</span>
      <input type="color" {...p.hook} aria-label={p.label} disabled={!!p.locked} value={p.value ?? p.start} onChange={(e) => p.onChange(e.target.value.toLowerCase())} />
    </label>
  );
}

/**
 * The accent colour: the theme's own first, then ready colours, then "own colour".
 * `own` is the colour of the first swatch (the theme's accent).
 */
export function AccentPicker(p: { value: string | undefined; own: string; onChange: (a: string | undefined) => void; locked?: boolean }) {
  const mine = !!p.value && !ACCENTS.includes(p.value);
  return (
    <div className="swatches" role="radiogroup" aria-label="Accent colour">
      <button type="button" role="radio" aria-checked={!p.value} className={'swatch' + (!p.value ? ' on' : '')} data-act="accent-reset" disabled={!!p.locked} title="The theme's own accent colour" style={{ background: p.own }} onClick={() => p.onChange(undefined)}>
        <span className="swatch-own">A</span>
      </button>
      {ACCENTS.map((a) => (
        <button key={a} type="button" role="radio" aria-checked={p.value === a} className={'swatch' + (p.value === a ? ' on' : '')} data-accent-swatch={a} disabled={!!p.locked} title={a} style={{ background: a }} onClick={() => p.onChange(a)} />
      ))}
      <OwnColour value={p.value} start={p.own} on={mine} label="Own accent colour" locked={p.locked} hook={{ 'data-accent-pick': '' }} onChange={p.onChange} />
    </div>
  );
}

/**
 * The background (2026-12-19): the theme's own first, then ready tints made for this base,
 * then "own colour". `value` is what is stored: a ready tint's id or "#rrggbb". Each swatch
 * shows the result on this base (page colour with a tile corner), not the raw tint.
 */
export function BackgroundPicker(p: { base: 'dark' | 'light'; value: string | undefined; onChange: (v: string | undefined) => void; locked?: boolean }) {
  const ready = READY_TINTS[p.base];
  const tint = tintOf(p.base, p.value);
  const readyOn = (id: string, hex: string) => p.value === id || (isHex(p.value) && p.value.toLowerCase() === hex);
  const mine = !!tint && !ready.some((t) => readyOn(t.id, t.hex));
  const face = (t: string | undefined) => {
    const v = tintPreview(p.base, t);
    return { background: `linear-gradient(135deg, ${v.bg} 0 55%, ${v.tile} 55% 100%)`, borderColor: v.line };
  };
  return (
    <div className="swatches" role="radiogroup" aria-label="Background">
      <button type="button" role="radio" aria-checked={!tint} className={'swatch bg' + (!tint ? ' on' : '')} data-act="bg-reset" disabled={!!p.locked} title="The theme's own background" style={face(undefined)} onClick={() => p.onChange(undefined)} />
      {ready.map((t) => (
        <button key={t.id} type="button" role="radio" aria-checked={readyOn(t.id, t.hex)} className={'swatch bg' + (readyOn(t.id, t.hex) ? ' on' : '')} data-bg-swatch={t.id} disabled={!!p.locked} title={t.name} style={face(t.hex)} onClick={() => p.onChange(t.id)} />
      ))}
      <OwnColour value={mine ? tint : undefined} start={BASES[p.base].bg} on={mine} label="Own background colour" locked={p.locked} square pickedStyle={mine ? face(tint) : undefined} hook={{ 'data-bg-pick': '' }} onChange={p.onChange} />
    </div>
  );
}

/** The interface font (2026-12-19): each choice drawn in its own face. */
export function FontPicker(p: { value: FontId; onChange: (f: FontId) => void }) {
  return (
    <div className="font-picks" role="radiogroup" aria-label="Interface font">
      {FONTS.map((f) => (
        <button key={f.id} type="button" role="radio" aria-checked={p.value === f.id} className={p.value === f.id ? 'on' : ''} data-font-pick={f.id} title={f.what} style={{ fontFamily: f.stack }} onClick={() => p.onChange(f.id)}>
          <b>Aa</b>
          <span>{f.label}</span>
        </button>
      ))}
    </div>
  );
}

/** Reset colours and font, leaving layout, theme and scale alone. */
export function ResetLook(p: { onReset: () => void; note?: string; fontOnly?: boolean }) {
  return (
    <button type="button" className="set-step" data-act="look-reset" onClick={p.onReset}
      title={p.note ?? 'Reset font, accent colour and background'}>
      {p.fontOnly ? 'Reset font' : 'Reset appearance'}
    </button>
  );
}

/** The size of the whole interface. */
export function ScaleRow(p: { scale: number; onScale: (s: number) => void }) {
  return (
    <div className="set-row">
      <span className="set-label grow">Interface size</span>
      <button type="button" className="set-step" data-act="scale-down" aria-label="Smaller" disabled={p.scale <= SCALE_MIN} onClick={() => p.onScale(p.scale - 0.1)}>A−</button>
      <button type="button" className="set-step pct" data-act="scale-reset" data-scale={Math.round(p.scale * 100)} title="Back to 100%" onClick={() => p.onScale(1)}>{Math.round(p.scale * 100)}%</button>
      <button type="button" className="set-step" data-act="scale-up" aria-label="Bigger" disabled={p.scale >= SCALE_MAX} onClick={() => p.onScale(p.scale + 0.1)}>A+</button>
    </div>
  );
}

export interface DeviceProps {
  devices: Devices;
  micId?: string;
  camId?: string;
  hasMic: boolean;
  hasCam: boolean;
  onDevice: (kind: 'mic' | 'cam', deviceId: string) => void;
  /** The microphone as it comes from the device, for the level bar. */
  micTrack?: MediaStreamTrack;
  camTrack?: MediaStreamTrack;
  liveCamera?: MediaStreamTrack | null;
  cameraBackground?: CameraBackground;
  cameraFiles?: CameraFiles;
  onPictureError?: (message: string) => void;
  onCameraBackground?: (setting: CameraBackground) => Promise<boolean>;
  micOn: boolean;
  cleanup: boolean;
  onCleanup: (on: boolean) => void;
  /** Sensitivity set by hand, 0 to 1 on the level bar; undefined: auto. */
  gate?: number;
  onGate: (level: number | undefined) => void;
  speakerId?: string;
  onSpeaker: (deviceId: string) => void;
  /** Refresh device names after the first permission grant before joining. */
  onMicOpened?: () => void;
  /** Under the test sound button. */
  soundNote?: string;
}

const DEFAULT_GATE = 0.12;

/** Only the local meter ever receives the test track. The call owns micTrack. */
function useMicLevel({ micOn, micTrack, micId, cleanup, onMicOpened }: DeviceProps) {
  const [checking, setChecking] = useState(false);
  const [level, setLevel] = useState(0);
  const [problem, setProblem] = useState('');
  useEffect(() => {
    setLevel(0);
    if (micOn) {
      setChecking(false);
      setProblem('');
      if (micTrack) return watchLevel(new MediaStream([micTrack]), setLevel);
      return;
    }
    if (!checking) return;

    let closed = false;
    let local: MediaStreamTrack | undefined;
    let stopMeter: (() => void) | undefined;
    const ended = () => {
      setProblem('The microphone stopped. Try again.');
      setChecking(false);
    };
    async function start() {
      setProblem('');
      try {
        if (micTrack?.readyState === 'live') {
          local = micTrack.clone();
          local.enabled = true;
        } else {
          local = await openTrack('audio', micId, cleanup);
          if (closed) return local.stop();
          onMicOpened?.();
        }
        local.addEventListener('ended', ended);
        stopMeter = watchLevel(new MediaStream([local]), setLevel);
      } catch (error) {
        if (closed) return;
        setProblem(explainMediaError(error, 'microphone'));
        setChecking(false);
      }
    }
    void start();
    return () => {
      closed = true;
      stopMeter?.();
      local?.removeEventListener('ended', ended);
      local?.stop();
    };
  }, [micOn, micTrack, micId, cleanup, checking, onMicOpened]);
  return { checking, level, problem, toggle: () => setChecking(!checking) };
}

/** Microphone, camera and sound: three blocks, the same wherever they are shown. */
export function DevicePreview({ devices: p, close }: { devices: DeviceProps; close: () => void }) {
  return <CameraPreview track={p.camTrack} deviceId={p.camId} liveCamera={p.liveCamera}
    background={p.cameraBackground} files={p.cameraFiles} onSaveError={p.onPictureError} onApply={p.onCameraBackground} onClose={close} />;
}

export function DeviceSettings(p: DeviceProps) {
  const microphoneId = useId();
  const cameraId = useId();
  const [preview, setPreview] = useState(false);
  const { checking, level: shown, problem, toggle } = useMicLevel(p);
  const manual = p.gate !== undefined;
  const speakers = p.devices.speakers;
  return (
    <>
      <section className="set" data-set="mic">
        <div className="set-title">Microphone{checking && <span role="status"> · Local test</span>}</div>
        <div className="set-row device-row">
          <label htmlFor={microphoneId} className="set-label grow">Device</label>
          <select id={microphoneId} data-set-mic value={p.micId ?? ''} disabled={p.devices.mics.length === 0} onChange={(e) => p.onDevice('mic', e.target.value)}>
            {p.devices.mics.length === 0 && <option value="">{p.hasMic ? 'Default microphone' : 'No microphone'}</option>}
            {p.devices.mics.map((d, i) => <option key={d.deviceId || i} value={d.deviceId}>{d.label || `Microphone ${i + 1}`}</option>)}
          </select>
          {!p.micOn && <button type="button" className="set-step" data-act="check-level" onClick={toggle}
            title={checking ? 'Stop microphone test' : 'Check your level without sending sound to the table'}>{checking ? 'Stop' : 'Check mic'}</button>}
        </div>
        {/* One row, one bar (GM, 2026-12-17: "why two sliders?"): the level, and on the same scale the handle of the threshold. */}
        <div className="set-row">
          <span className="set-label grow">Sensitivity</span>
          <div className={'gate-bar' + (manual ? ' manual' : '')}>
            <div className={'meter big' + (manual && shown < p.gate! ? ' closed' : '')} data-set-level>
              <div style={{ width: `${Math.round(shown * 100)}%` }} />
            </div>
            {manual && (
              <input
                type="range"
                className="gate-mark"
                data-set-gate-level
                min={0}
                max={100}
                value={Math.round(p.gate! * 100)}
                onChange={(e) => p.onGate(Math.min(80, Math.max(1, Number(e.target.value))) / 100)}
                aria-label="Sensitivity threshold"
                title="Drag: sound quieter than this is not sent"
              />
            )}
          </div>
          <select data-set-gate aria-label="Mic sensitivity" value={manual ? 'hand' : 'auto'} disabled={!p.hasMic} onChange={(e) => p.onGate(e.target.value === 'hand' ? DEFAULT_GATE : undefined)}>
            <option value="auto">Auto</option>
            <option value="hand">Manual</option>
          </select>
        </div>
        {problem && <div role="alert" className="small warn-text">{problem}</div>}
        {manual && <div className="faint small">Drag the mark just below your speaking level. Quieter sounds stay muted.</div>}
        <label className="set-row">
          <span className="set-label grow">Noise suppression and echo cancellation</span>
          <input type="checkbox" className="toggle" data-set-cleanup checked={p.cleanup} disabled={!p.hasMic} onChange={(e) => p.onCleanup(e.target.checked)} />
        </label>
      </section>

      <section className="set" data-set="cam">
        <div className="set-title">Camera</div>
        <div className="set-row device-row">
          <label htmlFor={cameraId} className="set-label grow">Device</label>
          <select id={cameraId} data-set-cam value={p.camId ?? ''} disabled={p.devices.cameras.length === 0} onChange={(e) => p.onDevice('cam', e.target.value)}>
            {p.devices.cameras.length === 0 && <option value="">{p.hasCam ? 'Default camera' : 'No camera'}</option>}
            {p.devices.cameras.map((d, i) => <option key={d.deviceId || i} value={d.deviceId}>{d.label || `Camera ${i + 1}`}</option>)}
          </select>
          <button type="button" className="set-step" data-act="preview-camera" aria-haspopup="dialog"
            onClick={() => setPreview(true)}>{p.onCameraBackground ? 'Preview & background' : 'Preview camera'}</button>
        </div>
        {p.cameraBackground && <div className="faint small">Background · {BACKGROUND_LABELS[p.cameraBackground.mode]}</div>}
        {preview && <DevicePreview devices={p} close={() => setPreview(false)} />}
        <CameraResolution />
      </section>

      <SoundSettings speakers={speakers} speakerId={p.speakerId} onSpeaker={p.onSpeaker} note={p.soundNote} />
    </>
  );
}

/** Where the sound plays; on its own because spectators get this block only. */
export function SoundSettings(p: { speakers: MediaDeviceInfo[]; speakerId?: string; onSpeaker: (deviceId: string) => void; note?: string }) {
  const outputId = useId();
  const selectable = canPickSpeakers && p.speakers.length > 0;
  const sink = selectable ? p.speakers.find(d => d.deviceId === p.speakerId)?.deviceId ?? p.speakers[0].deviceId : undefined;
  const stop = useRef<() => void>(undefined);
  const [test, setTest] = useState<SoundTest | 'Starting'>();
  useEffect(() => {
    setTest(undefined);
    return () => stop.current?.();
  }, [sink]);
  const playing = !!test && test !== 'error';
  return (
    <section className="set" data-set="sound">
      <div className="set-title">Sound</div>
      <div className="set-row device-row">
        {selectable ? <>
          <label htmlFor={outputId} className="set-label grow">Speakers</label>
          <select id={outputId} data-set-speaker value={sink} onChange={(e) => p.onSpeaker(e.target.value)}>
            {p.speakers.map((d, i) => <option key={d.deviceId || i} value={d.deviceId}>{d.label || `Speakers ${i + 1}`}</option>)}
          </select>
        </> : (
          <span className="set-label grow">Speakers · System default</span>
        )}
        <button type="button" className="set-step" data-act="test-sound" disabled={playing}
          aria-live="polite" title="Play a tone on the left, then the right" onClick={() => {
            setTest('Starting');
            stop.current = playTestSound(sink, setTest);
          }}>{playing ? test : 'Test sound'}</button>
      </div>
      {test === 'error' && <div role="alert" className="small warn-text">Could not play audio on these speakers.</div>}
      <div className="faint small">{p.note ?? "Each person's volume is in the ⋮ menu on their tile."}</div>
    </section>
  );
}
