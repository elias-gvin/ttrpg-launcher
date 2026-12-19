// The settings panel, opened from the ⚙ in the side rail. The same panel for players
// and the GM, in the groups decided on 2026-12-17 (OPEN-QUESTIONS 60): "you in this
// game" (name, picture) and "this device" (microphone, camera, sound, layout, theme).
// The GM's two other groups, the game and the workspace, are on the Game settings page.

import type { Devices } from '../rtc/media';
import { BASES } from './colors';
import { ReportProblem } from './Report';
import type { LayoutPref } from './layout';
import { usePanelWidth } from './Panel';
import { AccentPicker, accentOfTheme, BackgroundPicker, DeviceSettings, FontPicker, LayoutPicker, ResetLook, ScaleRow, SoundSettings, ThemePicker } from './Pickers';
import { baseFor, type FontId, type ThemePref } from './theme';
import { ProfileBlock } from './Profile';

export interface SettingsProps {
  files?: React.ReactNode;
  media?: React.ReactNode;
  /** Spectators send nothing: they get sound, layout and theme only. */
  watch: boolean;
  isGm: boolean;
  name: string;
  avatar?: string;
  onProfile: (name: string, avatar: string | undefined) => void;
  /** Whose draft of name and picture this is (state/profileDraft.ts); the GM's is shared with Game settings. */
  profileKey: string;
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
  /** The GM's theme is custom (N7): its own colours over that base, shown in the greyed rows. */
  enforcedCustom?: { accent: string; tint: string };
  /** This person's own accent colour, "#rrggbb" (N7); absent: the theme's own. */
  accent?: string;
  onAccent: (a: string | undefined) => void;
  /** This person's own background for the base shown now (a ready tint's id or "#rrggbb"); absent: the theme's own. */
  background?: string;
  onBackground: (v: string | undefined) => void;
  /** The interface font; stays the person's under the GM's theme. */
  font: FontId;
  onFont: (f: FontId) => void;
  /** Font, accent and background back to the theme's own (under the GM's theme: the font only). */
  onResetLook: () => void;
  /** How this page is at the table, in words, for "Report a problem": GM, player, guest player, spectator. */
  role: string;
}

export function Settings(p: SettingsProps) {
  const { width, handle } = usePanelWidth('panel-resize');
  // Under the GM's theme the greyed rows show the GM's colours (the theme's own where the GM left them so).
  const gmBase = p.enforcedTheme;
  const gmAccent = gmBase && p.enforcedCustom && p.enforcedCustom.accent !== BASES[gmBase].accent ? p.enforcedCustom.accent : undefined;
  const gmTint = gmBase && p.enforcedCustom && p.enforcedCustom.tint !== BASES[gmBase].bg ? p.enforcedCustom.tint : undefined;

  return (
    <aside className="chat settings-panel" data-settings style={{ width }}>
      {handle}
      <div className="chat-head"><b>Settings</b></div>
      <div className="set-list">
        {p.files}
        {p.media}
        {!p.watch && (
          <>
            <div className="set-group">You in this game</div>
            <section className="set" data-set="you">
              <ProfileBlock
                draftKey={p.profileKey}
                saved={{ name: p.name, avatar: p.avatar }}
                onSave={(x) => p.onProfile(x.name, x.avatar)}
                hooks="set"
                note={'Others see a change when you press Save.' + (p.isGm ? ' The same name and picture are in Game settings, under “You”.' : '')}
              />
            </section>
          </>
        )}

        <div className="set-group">This device</div>

        {p.watch ? (
          <SoundSettings speakers={p.devices.speakers} speakerId={p.speakerId} onSpeaker={p.onSpeaker} />
        ) : (
          <DeviceSettings
            devices={p.devices}
            micId={p.micId}
            camId={p.camId}
            hasMic={p.hasMic}
            hasCam={p.hasCam}
            onDevice={p.onDevice}
            micTrack={p.micTrack}
            micOn={p.micOn}
            cleanup={p.cleanup}
            onCleanup={p.onCleanup}
            gate={p.gate}
            onGate={p.onGate}
            speakerId={p.speakerId}
            onSpeaker={p.onSpeaker}
          />
        )}

        <section className="set" data-set="layout">
          <div className="set-title">Layout</div>
          <LayoutPicker value={p.layout} onChange={p.onLayout} />
        </section>

        <section className="set" data-set="look">
          <div className="set-title">Appearance</div>
          {/* Preview cards and ready accent colours (GM, 2026-12-18); the same pickers as on the GM's Game settings. */}
          <ThemePicker value={p.theme} onChange={p.onTheme} locked={!!p.enforcedTheme} />
          {p.enforcedTheme ? (
            <div className="small set-enforced" data-theme-enforced={p.enforcedTheme}>
              🔒 The GM set {p.enforcedCustom ? `a custom ${p.enforcedTheme} theme` : `the ${p.enforcedTheme} theme`} for everyone in this game: theme, accent colour and background. Font and size stay yours.{p.isGm ? ' Change it in Game settings.' : ' Your own colours come back in other games.'}
            </div>
          ) : (
            <div className="faint small">System follows your computer's own setting.</div>
          )}
          <div className="set-label">Accent colour</div>
          {/* A device setting like the theme; the GM's theme for everyone wins while it is set. */}
          <AccentPicker value={p.enforcedTheme ? gmAccent : p.accent} own={accentOfTheme(p.enforcedTheme ?? p.theme)} onChange={p.onAccent} locked={!!p.enforcedTheme} />
          <div className="set-label">Background<span className="faint"> · mixed into the page and panels; text stays readable</span></div>
          <BackgroundPicker base={p.enforcedTheme ?? baseFor(p.theme)} value={p.enforcedTheme ? gmTint : p.background} onChange={p.onBackground} locked={!!p.enforcedTheme} />
          <div className="set-label">Font{p.enforcedTheme && <span className="faint"> · yours, also in this game</span>}</div>
          <FontPicker value={p.font} onChange={p.onFont} />
          <ScaleRow scale={p.scale} onScale={p.onScale} />
          {p.enforcedTheme ? (
            <ResetLook changed={p.font !== 'default'} onReset={p.onResetLook} note="The font; the GM sets the accent colour and background in this game" />
          ) : (
            <ResetLook changed={p.font !== 'default' || !!p.accent || !!p.background} onReset={p.onResetLook} />
          )}
        </section>
        <ReportProblem role={p.role} />
      </div>
    </aside>
  );
}

