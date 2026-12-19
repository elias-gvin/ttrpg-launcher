// The settings panel, opened from the ⚙ in the side rail. The same panel for players
// and the GM, in the groups decided on 2026-12-17 (OPEN-QUESTIONS 60): "you in this
// game" (name, picture) and "this device" (microphone, camera, sound, layout, theme).
// The GM's two other groups, the game and the workspace, are on the Game settings page.

import type { Devices } from '../rtc/media';
import { ReportProblem } from './Report';
import type { LayoutPref } from './layout';
import { usePanelWidth } from './Panel';
import { AccentPicker, accentOfTheme, DeviceSettings, LayoutPicker, ScaleRow, SoundSettings, ThemePicker } from './Pickers';
import type { ThemePref } from './theme';
import { ProfileBlock } from './Profile';

export interface SettingsProps {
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
  /** The GM's theme is custom (N7): its own colours over that base. */
  enforcedCustom?: boolean;
  /** This person's own accent colour, "#rrggbb" (N7); absent: the theme's own. */
  accent?: string;
  onAccent: (a: string | undefined) => void;
  /** How this page is at the table, in words, for "Report a problem": GM, player, guest player, spectator. */
  role: string;
}

export function Settings(p: SettingsProps) {
  const { width, handle } = usePanelWidth('panel-resize');

  return (
    <aside className="chat settings-panel" data-settings style={{ width }}>
      {handle}
      <div className="chat-head"><b>Settings</b></div>
      <div className="set-list">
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
              🔒 The GM set {p.enforcedCustom ? `a custom ${p.enforcedTheme} theme` : `the ${p.enforcedTheme} theme`} for everyone in this game.{p.isGm ? ' Change it in Game settings.' : ' Your own choice comes back in other games.'}
            </div>
          ) : (
            <div className="faint small">System follows your computer's own setting.</div>
          )}
          <div className="set-label">Accent colour</div>
          {/* A device setting like the theme; the GM's theme for everyone wins while it is set. */}
          <AccentPicker value={p.accent} own={accentOfTheme(p.theme)} onChange={p.onAccent} locked={!!p.enforcedTheme} />
          <ScaleRow scale={p.scale} onScale={p.onScale} />
        </section>
        <ReportProblem role={p.role} />
      </div>
    </aside>
  );
}

