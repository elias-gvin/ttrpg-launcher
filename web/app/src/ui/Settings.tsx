// The settings panel, opened from the ⚙ in the side rail. The same panel for players
// and the GM, in the groups decided on 2026-12-17 (OPEN-QUESTIONS 60): "you in this
// game" (name, picture) and "this device" (microphone, camera, sound, layout, theme).
// The GM's two other groups, the game and the workspace, are on the Game settings page.

import { useEffect, useState } from 'react';
import { canPickSpeakers, playTestSound, watchLevel, type Devices } from '../rtc/media';
import { pickAvatar } from './avatar';
import { ReportProblem } from './Report';
import { LAYOUTS, type LayoutPref } from './layout';
import { usePanelWidth } from './Panel';
import { BASES } from './colors';
import { SCALE_MAX, SCALE_MIN, type ThemePref } from './theme';

/** The accent the colour picker starts from: the one of the theme shown now. */
const accentOfTheme = (t: ThemePref) => BASES[t === 'system' ? (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark') : t].accent;
import { Avatar } from './Tile';

export interface SettingsProps {
  /** Spectators send nothing: they get sound, layout and theme only. */
  watch: boolean;
  isGm: boolean;
  name: string;
  avatar?: string;
  onProfile: (name: string, avatar: string | undefined) => void;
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
  layout: LayoutPref;
  onLayout: (l: LayoutPref) => void;
  theme: ThemePref;
  onTheme: (t: ThemePref) => void;
  /** Size of the whole interface, 0.8 to 1.5. */
  scale: number;
  onScale: (s: number) => void;
  /** Set by the GM for everyone at this table; the person's own switch is then greyed out. */
  enforcedTheme?: 'dark' | 'light';
  /** The GM's theme is custom (N7): its own colours over that base. */
  enforcedCustom?: boolean;
  /** This person's own accent colour, "#rrggbb" (N7); absent: the theme's own. */
  accent?: string;
  onAccent: (a: string | undefined) => void;
  /** How this page is at the table, in words, for "Report a problem": GM, player, guest player, spectator. */
  role: string;
}

const DEFAULT_GATE = 0.12;

export function Settings(p: SettingsProps) {
  const { width, handle } = usePanelWidth('panel-resize');
  const [name, setName] = useState(p.name);
  const [level, setLevel] = useState(0);

  // The name can also change from outside (the GM's, in Game settings).
  useEffect(() => setName(p.name), [p.name]);

  useEffect(() => {
    if (!p.micTrack) return;
    return watchLevel(new MediaStream([p.micTrack]), setLevel);
  }, [p.micTrack]);

  const commitName = () => {
    const next = name.trim().slice(0, 40);
    if (!next) return setName(p.name);
    if (next !== p.name) p.onProfile(next, p.avatar);
  };
  const shown = p.micOn ? level : 0;
  const manual = p.gate !== undefined;
  const speakers = p.devices.speakers;

  return (
    <aside className="chat settings-panel" data-settings style={{ width }}>
      {handle}
      <div className="chat-head"><b>Settings</b></div>
      <div className="set-list">
        {!p.watch && (
          <>
            <div className="set-group">You in this game</div>
            <section className="set" data-set="you">
              <div className="set-you">
                <Avatar name={name || p.name} image={p.avatar} />
                <div className="set-col">
                  <label className="set-label" htmlFor="set-name">Name</label>
                  <input
                    id="set-name"
                    data-set-name
                    value={name}
                    maxLength={40}
                    onChange={(e) => setName(e.target.value)}
                    onBlur={commitName}
                    onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
                  />
                </div>
              </div>
              <div className="set-row">
                <span className="dim small grow">Picture others see when your camera is off</span>
                <button className="quiet" data-act="set-avatar" onClick={async () => {
                  const next = await pickAvatar();
                  if (next) p.onProfile(p.name, next);
                }}>{p.avatar ? 'Change…' : 'Choose…'}</button>
                {p.avatar && <button className="quiet dimmed" data-act="set-avatar-remove" onClick={() => p.onProfile(p.name, undefined)}>Remove</button>}
              </div>
              <div className="faint small">
                Everyone sees a change at once.{p.isGm ? ' The same name and picture are in Game settings, under “You, the GM”.' : ''}
              </div>
            </section>
          </>
        )}

        <div className="set-group">This device</div>

        {!p.watch && (
          <section className="set" data-set="mic">
            <div className="set-title">🎤 Microphone</div>
            <select data-set-mic value={p.micId ?? ''} disabled={p.devices.mics.length === 0} onChange={(e) => p.onDevice('mic', e.target.value)}>
              {p.devices.mics.length === 0 && <option value="">{p.hasMic ? 'Default microphone' : 'No microphone'}</option>}
              {p.devices.mics.map((d, i) => <option key={d.deviceId || i} value={d.deviceId}>{d.label || `Microphone ${i + 1}`}</option>)}
            </select>
            <div className="set-label">Level{!p.micOn && p.hasMic ? ' · your microphone is off' : ''}</div>
            {/* One bar (GM, 2026-12-17: "why two sliders?"): the level, and on the same scale the handle of the threshold. */}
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
            <label className="set-row">
              <span className="set-label grow">Sensitivity</span>
              <select data-set-gate value={manual ? 'hand' : 'auto'} disabled={!p.hasMic} onChange={(e) => p.onGate(e.target.value === 'hand' ? DEFAULT_GATE : undefined)}>
                <option value="auto">Auto</option>
                <option value="hand">Set by hand</option>
              </select>
            </label>
            {manual ? (
              <>
                <div className="faint small">Drag the handle on the bar above: sound quieter than it is not sent. Speak normally and put it just under where your voice reaches; the bar turns grey while nothing is sent.</div>
              </>
            ) : (
              <div className="faint small">Auto: the browser decides what is voice and what is noise. Set it by hand if a fan or a keyboard gets through.</div>
            )}
            <label className="set-check">
              <input type="checkbox" data-set-cleanup checked={p.cleanup} disabled={!p.hasMic} onChange={(e) => p.onCleanup(e.target.checked)} />
              <span>Voice cleanup<span className="faint small"> · noise suppression, echo cancelling, automatic volume. Turn off for music or a studio microphone.</span></span>
            </label>
          </section>
        )}

        {!p.watch && (
          <section className="set" data-set="cam">
            <div className="set-title">📷 Camera</div>
            <select data-set-cam value={p.camId ?? ''} disabled={p.devices.cameras.length === 0} onChange={(e) => p.onDevice('cam', e.target.value)}>
              {p.devices.cameras.length === 0 && <option value="">{p.hasCam ? 'Default camera' : 'No camera'}</option>}
              {p.devices.cameras.map((d, i) => <option key={d.deviceId || i} value={d.deviceId}>{d.label || `Camera ${i + 1}`}</option>)}
            </select>
            <div className="faint small">Your own tile shows what the others see.</div>
          </section>
        )}

        <section className="set" data-set="sound">
          <div className="set-title">🔊 Sound</div>
          {canPickSpeakers && speakers.length > 0 ? (
            <select data-set-speaker value={p.speakerId ?? speakers[0]?.deviceId ?? ''} onChange={(e) => p.onSpeaker(e.target.value)}>
              {speakers.map((d, i) => <option key={d.deviceId || i} value={d.deviceId}>{d.label || `Speakers ${i + 1}`}</option>)}
            </select>
          ) : (
            <div className="faint small">Sound plays through the computer's usual speakers{canPickSpeakers ? '' : '; this browser cannot choose others'}.</div>
          )}
          <div className="set-row">
            <button className="small-btn" data-act="test-sound" onClick={() => void playTestSound(p.speakerId)}>▶ Play a test sound</button>
            <span className="faint small grow">Each person's volume is in the ⋮ menu on their tile.</span>
          </div>
        </section>

        <section className="set" data-set="layout">
          <div className="set-title">🪟 Layout</div>
          {/* Small drawings of the screen (GM, 2026-12-17: "could be icons, not sure"); open to change. */}
          <div className="layout-icons" role="radiogroup" aria-label="Layout">
            {LAYOUTS.map((l) => (
              <button key={l.id} role="radio" aria-checked={p.layout === l.id} className={p.layout === l.id ? 'on' : ''} data-layout-pick={l.id} title={l.what} onClick={() => p.onLayout(l.id)}>
                <LayoutIcon id={l.id} />
                <span>{l.short}</span>
              </button>
            ))}
          </div>
          <div className="faint small">{LAYOUTS.find((l) => l.id === p.layout)?.what}.{p.layout !== 'speaker' && ' Without a shared screen the faces always fill the space.'}</div>
        </section>

        <section className="set" data-set="look">
          <div className="set-title">🎨 Appearance</div>
          <div className="set-options" role="radiogroup" aria-label="Theme">
            {(['system', 'dark', 'light'] as const).map((t) => (
              <button key={t} role="radio" aria-checked={p.theme === t} className={!p.enforcedTheme && p.theme === t ? 'on' : ''} data-theme-pick={t} disabled={!!p.enforcedTheme} onClick={() => p.onTheme(t)}>
                {t === 'system' ? 'System' : t === 'dark' ? 'Dark' : 'Light'}
              </button>
            ))}
          </div>
          {p.enforcedTheme ? (
            <div className="small set-enforced" data-theme-enforced={p.enforcedTheme}>
              🔒 The GM set {p.enforcedCustom ? `a custom ${p.enforcedTheme} theme` : `the ${p.enforcedTheme} theme`} for everyone in this game.{p.isGm ? ' Change it in Game settings.' : ' Your own choice comes back in other games.'}
            </div>
          ) : (
            <div className="faint small">System follows your computer's own setting.</div>
          )}
          <div className="set-row">
            <span className="set-label grow">Accent colour</span>
            {/* A device setting like the theme; the GM's theme for everyone wins while it is set. */}
            <input
              type="color"
              className="set-color"
              data-accent-pick
              aria-label="Accent colour"
              disabled={!!p.enforcedTheme}
              value={p.accent ?? accentOfTheme(p.theme)}
              onChange={(e) => p.onAccent(e.target.value.toLowerCase())}
            />
            <button className="set-step" data-act="accent-reset" disabled={!!p.enforcedTheme || !p.accent} title="The theme's own accent colour" onClick={() => p.onAccent(undefined)}>Default</button>
          </div>
          <div className="set-row">
            <span className="set-label grow">Interface size</span>
            <button className="set-step" data-act="scale-down" aria-label="Smaller" disabled={p.scale <= SCALE_MIN} onClick={() => p.onScale(p.scale - 0.1)}>A−</button>
            <button className="set-step pct" data-act="scale-reset" data-scale={Math.round(p.scale * 100)} title="Back to 100%" onClick={() => p.onScale(1)}>{Math.round(p.scale * 100)}%</button>
            <button className="set-step" data-act="scale-up" aria-label="Bigger" disabled={p.scale >= SCALE_MAX} onClick={() => p.onScale(p.scale + 0.1)}>A+</button>
          </div>
        </section>
        <ReportProblem role={p.role} />
      </div>
    </aside>
  );
}

/** A miniature of the screen: the big box is the shared screen, the small ones are faces. */
function LayoutIcon({ id }: { id: LayoutPref }) {
  const face = (x: number, y: number, w: number, h: number) => <rect key={`${x}-${y}`} x={x} y={y} width={w} height={h} rx={1.5} className="f" />;
  const share = (x: number, y: number, w: number, h: number) => <rect x={x} y={y} width={w} height={h} rx={2} className="s" />;
  return (
    <svg viewBox="0 0 48 30" width={48} height={30} aria-hidden>
      {id === 'side' && <>{[2, 11, 20].map((y) => face(2, y, 10, 7))}{share(14, 2, 32, 26)}</>}
      {id === 'top' && <>{[2, 14, 26, 38].map((x) => face(x, 2, 9, 6))}{share(2, 10, 44, 18)}</>}
      {id === 'grid' && <>{share(2, 2, 13.3, 12)}{[17.3, 32.7].map((x) => face(x, 2, 13.3, 12))}{[2, 17.3, 32.7].map((x) => face(x, 16, 13.3, 12))}</>}
      {/* "Speaker big": a person in the big box, the others beside it. */}
      {id === 'speaker' && <>{[2, 11, 20].map((y) => face(2, y, 10, 7))}{share(14, 2, 32, 26)}<circle cx={30} cy={12} r={4} className="a" /><path d="M22 26a8 7 0 0 1 16 0z" className="a" /></>}
      {id === 'auto' && <>{[2, 11, 20].map((y) => face(2, y, 10, 7))}{share(14, 2, 32, 26)}<text x={30} y={20} textAnchor="middle" className="a">A</text></>}
    </svg>
  );
}
