// The pickers and device rows shared by the settings panel at the table (players and the
// GM) and the GM's Game settings sheet. One set of components, so both places look and
// behave the same (GM, 2026-12-18: "GM picture, name, camera and so on must look the same
// as the players' settings", and the layout drawings and theme cards go to both).

import { useEffect, useState, type CSSProperties } from 'react';
import { canPickSpeakers, playTestSound, watchLevel, type Devices } from '../rtc/media';
import { BASES, isHex, READY_TINTS, tintOf, tintPreview } from './colors';
import { GRID_SHARE_SPAN, LAYOUTS, type LayoutPref } from './layout';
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
export function LayoutPicker(p: { value: LayoutPref; onChange: (l: LayoutPref) => void; full?: boolean }) {
  return (
    <>
      <div className={'layout-icons' + (p.full ? ' full' : '')} role="radiogroup" aria-label="Layout">
        {LAYOUTS.map((l) => (
          <button key={l.id} type="button" role="radio" aria-checked={p.value === l.id} className={p.value === l.id ? 'on' : ''} data-layout-pick={l.id} title={l.what} onClick={() => p.onChange(l.id)}>
            <LayoutIcon id={l.id} />
            <span>{p.full ? l.label : l.short}</span>
          </button>
        ))}
      </div>
      <div className="faint small">{LAYOUTS.find((l) => l.id === p.value)?.what}.{p.value !== 'speaker' && ' Without a shared screen the faces always fill the space.'}</div>
    </>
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
  const what = FONTS.find((f) => f.id === p.value)?.what;
  return (
    <>
      <div className="font-picks" role="radiogroup" aria-label="Interface font">
        {FONTS.map((f) => (
          <button key={f.id} type="button" role="radio" aria-checked={p.value === f.id} className={p.value === f.id ? 'on' : ''} data-font-pick={f.id} title={f.what} style={{ fontFamily: f.stack }} onClick={() => p.onChange(f.id)}>
            <b>Aa</b>
            <span>{f.label}</span>
          </button>
        ))}
      </div>
      <div className="faint small" data-font-what>{what}. Only faces already on this computer; nothing is downloaded.</div>
    </>
  );
}

/**
 * "Back to the theme's own": font, accent and background at once. `note` says what it
 * puts back where that is not all three (a player under the GM's theme: the font only).
 */
export function ResetLook(p: { changed: boolean; onReset: () => void; note?: string }) {
  return (
    <div className="look-reset">
      <button type="button" className="set-step" data-act="look-reset" disabled={!p.changed} onClick={p.onReset}>Back to the theme's own</button>
      <span className="faint small">{p.changed ? (p.note ?? 'Font, accent colour and background') : "Font, accent colour and background are the theme's own"}</span>
    </div>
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
  micOn: boolean;
  cleanup: boolean;
  onCleanup: (on: boolean) => void;
  /** Sensitivity set by hand, 0 to 1 on the level bar; undefined: auto. */
  gate?: number;
  onGate: (level: number | undefined) => void;
  speakerId?: string;
  onSpeaker: (deviceId: string) => void;
  /**
   * Where no call is running (Game settings before Start session): the microphone is
   * opened only while the level is being checked, with this button.
   */
  check?: { on: boolean; toggle: () => void; problem?: string };
  /** Under the camera choice. */
  camNote?: string;
  /** Under the test sound button. */
  soundNote?: string;
}

const DEFAULT_GATE = 0.12;

/** Microphone, camera and sound: three blocks, the same wherever they are shown. */
export function DeviceSettings(p: DeviceProps) {
  const [level, setLevel] = useState(0);
  useEffect(() => {
    if (!p.micTrack) return setLevel(0);
    return watchLevel(new MediaStream([p.micTrack]), setLevel);
  }, [p.micTrack]);
  const shown = p.micOn && p.micTrack ? level : 0;
  const manual = p.gate !== undefined;
  const speakers = p.devices.speakers;
  return (
    <>
      <section className="set" data-set="mic">
        <div className="set-title">Microphone</div>
        <label className="set-row">
          <span className="set-label grow">Device</span>
          <select data-set-mic value={p.micId ?? ''} disabled={p.devices.mics.length === 0} onChange={(e) => p.onDevice('mic', e.target.value)}>
            {p.devices.mics.length === 0 && <option value="">{p.hasMic ? 'Default microphone' : 'No microphone'}</option>}
            {p.devices.mics.map((d, i) => <option key={d.deviceId || i} value={d.deviceId}>{d.label || `Microphone ${i + 1}`}</option>)}
          </select>
        </label>
        {/* One row, one bar (GM, 2026-12-17: "why two sliders?"): the level, and on the same scale the handle of the threshold. */}
        <div className="set-row">
          <span className="set-label grow">
            Mic sensitivity
            <span className="faint"> · {p.check ? (p.check.on ? 'speak now' : 'press Check to see your level') : !p.micOn && p.hasMic ? 'your microphone is off' : manual ? 'sounds below the mark are not sent' : 'the browser decides what is voice'}</span>
          </span>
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
            <option value="hand">By hand</option>
          </select>
          {p.check && <button type="button" className="set-step" data-act="check-level" onClick={p.check.toggle}>{p.check.on ? 'Stop' : 'Check'}</button>}
        </div>
        {p.check?.problem && <div className="small warn-text">{p.check.problem}</div>}
        {manual && <div className="faint small">Speak normally and drag the mark just under where your voice reaches; the bar turns grey while nothing is sent.</div>}
        <label className="set-row">
          <span className="set-label grow">Noise suppression and echo cancelling<span className="faint"> · turn off for music or a studio microphone</span></span>
          <input type="checkbox" className="toggle" data-set-cleanup checked={p.cleanup} disabled={!p.hasMic} onChange={(e) => p.onCleanup(e.target.checked)} />
        </label>
      </section>

      <section className="set" data-set="cam">
        <div className="set-title">Camera</div>
        <label className="set-row">
          <span className="set-label grow">Device</span>
          <select data-set-cam value={p.camId ?? ''} disabled={p.devices.cameras.length === 0} onChange={(e) => p.onDevice('cam', e.target.value)}>
            {p.devices.cameras.length === 0 && <option value="">{p.hasCam ? 'Default camera' : 'No camera'}</option>}
            {p.devices.cameras.map((d, i) => <option key={d.deviceId || i} value={d.deviceId}>{d.label || `Camera ${i + 1}`}</option>)}
          </select>
        </label>
        <div className="faint small">{p.camNote ?? 'Your own tile shows what the others see.'}</div>
      </section>

      <SoundSettings speakers={speakers} speakerId={p.speakerId} onSpeaker={p.onSpeaker} note={p.soundNote} />
    </>
  );
}

/** Where the sound plays; on its own because spectators get this block only. */
export function SoundSettings(p: { speakers: MediaDeviceInfo[]; speakerId?: string; onSpeaker: (deviceId: string) => void; note?: string }) {
  return (
    <section className="set" data-set="sound">
      <div className="set-title">Sound</div>
      <label className="set-row">
        <span className="set-label grow">Speakers</span>
        {canPickSpeakers && p.speakers.length > 0 ? (
          <select data-set-speaker value={p.speakerId ?? p.speakers[0]?.deviceId ?? ''} onChange={(e) => p.onSpeaker(e.target.value)}>
            {p.speakers.map((d, i) => <option key={d.deviceId || i} value={d.deviceId}>{d.label || `Speakers ${i + 1}`}</option>)}
          </select>
        ) : (
          <span className="faint small">the computer's usual ones{canPickSpeakers ? '' : '; this browser cannot choose others'}</span>
        )}
      </label>
      <div className="set-row">
        <span className="set-label grow">Check that you hear the table</span>
        <button type="button" className="set-step" data-act="test-sound" onClick={() => void playTestSound(p.speakerId)}>Test sound</button>
      </div>
      <div className="faint small">{p.note ?? "Each person's volume is in the ⋮ menu on their tile."}</div>
    </section>
  );
}
