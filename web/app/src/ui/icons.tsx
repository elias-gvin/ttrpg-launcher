// Line icons for the table's bottom bar (GM, 2026-12-18 and 2026-12-19: "icons instead of
// words"). Drawn here, not taken from an icon package: one 24×24 grid, the stroke in the text
// colour so every theme colours them, no fill. Each is decorative (aria-hidden): the button
// that holds it carries the words in its title and aria-label.
import type { ReactNode } from 'react';

function Svg({ size = 22, children }: { size?: number; children: ReactNode }) {
  return (
    <svg className="ico-svg" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden focusable="false">
      {children}
    </svg>
  );
}

type P = { size?: number };

/** The slash over a crossed-out icon. */
const SLASH = <path d="M3.5 3.5 20.5 20.5" />;

export const MicIcon = ({ size }: P) => (
  <Svg size={size}>
    <rect x="9" y="3" width="6" height="11" rx="3" />
    <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M9 21h6" />
  </Svg>
);

export const MicOffIcon = ({ size }: P) => (
  <Svg size={size}>
    <rect x="9" y="3" width="6" height="11" rx="3" />
    <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M9 21h6" />
    {SLASH}
  </Svg>
);

export const PhotoIcon = ({ size }: P) => (
  <Svg size={size}>
    <path d="M3 7h4l2-3h6l2 3h4a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1Z" />
    <circle cx="12" cy="13" r="4" />
  </Svg>
);

export const CameraIcon = ({ size }: P) => (
  <Svg size={size}>
    <rect x="2.5" y="6" width="13" height="12" rx="2" />
    <path d="m15.5 10.5 6-3.5v10l-6-3.5" />
  </Svg>
);

export const CameraOffIcon = ({ size }: P) => (
  <Svg size={size}>
    <rect x="2.5" y="6" width="13" height="12" rx="2" />
    <path d="m15.5 10.5 6-3.5v10l-6-3.5" />
    {SLASH}
  </Svg>
);

/** The usual "share screen" mark: a screen with an arrow going up (OPEN-QUESTIONS 49). */
export const ShareIcon = ({ size }: P) => (
  <Svg size={size}>
    <rect x="2" y="4" width="20" height="13" rx="2" />
    <path d="M8 21h8M12 14V8M9 10.5 12 7.5l3 3" />
  </Svg>
);

/** The screen with a cross in it: stop sharing. */
export const StopShareIcon = ({ size }: P) => (
  <Svg size={size}>
    <rect x="2" y="4" width="20" height="13" rx="2" />
    <path d="M8 21h8M9.5 8l5 5M14.5 8l-5 5" />
  </Svg>
);

/** The board: a pencil drawing a line. */
export const BoardIcon = ({ size }: P) => (
  <Svg size={size}>
    <path d="M4 20h16" />
    <path d="M6 16.5V14L15.5 4.5a1.8 1.8 0 0 1 2.5 0l.5.5a1.8 1.8 0 0 1 0 2.5L9 17H6.5z" />
  </Svg>
);

export const HiddenBoardIcon = ({ size }: P) => (
  <Svg size={size}>
    <path d="M9 5.5A11 11 0 0 1 12 5c6 0 10 7 10 7a21 21 0 0 1-3 4M15 18.5A11 11 0 0 1 12 19C6 19 2 12 2 12a21 21 0 0 1 3-4" />
    <path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" />
    {SLASH}
  </Svg>
);

export const BrushIcon = ({ size }: P) => (
  <Svg size={size}>
    <path d="m10 13 8.5-9.5a1.8 1.8 0 0 1 2.5 2.5L12 15.5" />
    <path d="M12 15.5c1 2.5-1 5-4 5H3c1.5-1 2-1.5 2-3a4 4 0 0 1 7-2Z" />
  </Svg>
);

/** Nothing shown in the middle. */
export const NothingIcon = ({ size }: P) => (
  <Svg size={size}>
    <circle cx="12" cy="12" r="8" />
    <path d="M6.5 17.5l11-11" />
  </Svg>
);

export const MusicIcon = ({ size }: P) => (
  <Svg size={size}>
    <path d="M9 18V5.5l11-2V16" />
    <circle cx="6.5" cy="18" r="2.5" />
    <circle cx="17.5" cy="16" r="2.5" />
  </Svg>
);

/** Away for a moment: a cup with steam. */
export const AwayIcon = ({ size }: P) => (
  <Svg size={size}>
    <path d="M4 10h12v4a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z" />
    <path d="M16 11.5h1.5a2.5 2.5 0 0 1 0 5H15.5M8 3.5c-.8 1 .8 2 0 3M12 3.5c-.8 1 .8 2 0 3" />
  </Svg>
);

/** Call everyone back from a break. */
export const BellIcon = ({ size }: P) => (
  <Svg size={size}>
    <path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z" />
    <path d="M10 20.5a2 2 0 0 0 4 0" />
  </Svg>
);

/** Leave the table: a door with an arrow going out. */
export const LeaveIcon = ({ size }: P) => (
  <Svg size={size}>
    <path d="M13 4H6a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h7" />
    <path d="M10 12h10.5M17.5 9l3 3-3 3" />
  </Svg>
);

/** End the session for everyone: the power sign. */
export const PowerIcon = ({ size }: P) => (
  <Svg size={size}>
    <path d="M12 3v8" />
    <path d="M6.6 6.6a7.5 7.5 0 1 0 10.8 0" />
  </Svg>
);

export const ChatIcon = ({ size }: P) => (
  <Svg size={size}>
    <path d="M20.5 11.5a8 8 0 0 1-11.7 7.1L4 20l1.3-4.4A8 8 0 1 1 20.5 11.5z" />
  </Svg>
);

export const TrashIcon = ({ size }: P) => (
  <Svg size={size}>
    <path d="M3 6h18M9 6V3h6v3M5 6l1 13a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-13" />
    <path d="M10 10v7m4-7v7" />
  </Svg>
);

export const FilesIcon = ({ size }: P) => (
  <Svg size={size}>
    <path d="M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
  </Svg>
);

/** A cog with eight teeth, worked out once. */
const GEAR = (() => {
  const teeth = 8, outer = 9.5, inner = 7.2, c = 12;
  const pts: string[] = [];
  for (let i = 0; i < teeth; i++) {
    const a = (i / teeth) * Math.PI * 2;
    const w = Math.PI / teeth;
    for (const [r, da] of [[inner, -w * 0.55], [outer, -w * 0.32], [outer, w * 0.32], [inner, w * 0.55]] as const) {
      pts.push(`${(c + r * Math.cos(a + da)).toFixed(2)},${(c + r * Math.sin(a + da)).toFixed(2)}`);
    }
  }
  return 'M' + pts.join('L') + 'Z';
})();

export const SettingsIcon = ({ size }: P) => (
  <Svg size={size}>
    <path d={GEAR} />
    <circle cx="12" cy="12" r="3" />
  </Svg>
);

/** The small "opens a menu" mark. */
export const ChevronIcon = ({ size = 14 }: P) => (
  <Svg size={size}>
    <path d="m7 10 5 5 5-5" />
  </Svg>
);
