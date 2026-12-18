import { useEffect, useRef, useState } from 'react';
import { canPickSpeakers } from '../rtc/media';

/** A steady colour per name, so a person keeps theirs between sessions. */
function hueOf(text: string): number {
  let h = 0;
  for (const ch of text) h = (h * 31 + ch.codePointAt(0)!) % 360;
  return h;
}

export function Avatar({ name, image }: { name: string; image?: string }) {
  const initial = [...name.trim()][0]?.toUpperCase() ?? '?';
  if (image) return <img className="avatar picture" src={image} alt="" />;
  return (
    <div className="avatar" style={{ background: `hsl(${hueOf(name)} 25% 32%)` }} aria-hidden>
      {initial}
    </div>
  );
}

export interface TileProps {
  id: string;
  name: string;
  avatar?: string;
  stream: MediaStream | null;
  mic: boolean;
  cam: boolean;
  me?: boolean;
  link?: 'ok' | 'recovering';
  volume?: number;
  /** No sound from this tile at all (a recording page with sound off): muted video may always autoplay. */
  muted?: boolean;
  onVolume?: (v: number) => void;
  speakerId?: string;
  /** GM only: remove this person from the session. */
  onRemove?: () => void;
  /** GM only: turn this person's microphone off; they can turn it on again (N5). */
  onMute?: () => void;
  /** ☕ Away (N5): the person stepped away. */
  away?: boolean;
  /** GM only, on an away person's tile: ring the bell for them (N5). */
  onRing?: () => void;
  /** Talking right now: the tile gets a blue outline (GM, 2026-12-17). */
  speaking?: boolean;
  /** The GM's switch: with the camera off the picture fills most of the tile. */
  big?: boolean;
}

export function Tile(p: TileProps) {
  const video = useRef<HTMLVideoElement>(null);
  const [menu, setMenu] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const hasVideo = !!p.stream?.getVideoTracks().length;
  const showVideo = hasVideo && p.cam;
  const silent = useRef(false);
  silent.current = !!(p.me || p.muted);

  useEffect(() => {
    const el = video.current;
    if (!el) return;
    if (el.srcObject !== p.stream) el.srcObject = p.stream;
    // Browsers may refuse to start sound before the first click; the click on Join counts.
    // Where there was no click (a recording page in a normal tab), play muted rather than
    // stay black, and give the sound back on the first click.
    let undo: (() => void) | undefined;
    void el.play().catch(() => {
      if (el.muted) return;
      el.muted = true;
      void el.play().catch(() => undefined);
      const unmute = () => { el.muted = silent.current; undo?.(); };
      window.addEventListener('pointerdown', unmute);
      undo = () => window.removeEventListener('pointerdown', unmute);
    });
    return () => undo?.();
  }, [p.stream]);

  // React sets "muted" only when the element is made; later changes go through here.
  useEffect(() => {
    if (video.current) video.current.muted = !!(p.me || p.muted);
  }, [p.me, p.muted]);

  useEffect(() => {
    if (video.current && !p.me) video.current.volume = p.volume ?? 1;
  }, [p.volume, p.me]);

  useEffect(() => {
    const el = video.current as (HTMLVideoElement & { setSinkId?: (id: string) => Promise<void> }) | null;
    if (el && canPickSpeakers && p.speakerId && !p.me) void el.setSinkId?.(p.speakerId).catch(() => undefined);
  }, [p.speakerId, p.me]);

  // Close the menu on a click elsewhere.
  useEffect(() => {
    if (!menu) return;
    const close = () => { setMenu(false); setConfirming(false); };
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [menu]);

  return (
    <div
      className={'tile' + (p.link === 'recovering' ? ' recovering' : '') + (p.speaking && p.mic ? ' speaking' : '')}
      data-speaking={p.speaking && p.mic ? '1' : undefined}
      data-big={p.big && !showVideo ? '1' : undefined}
      data-peer={p.id}
      data-me={p.me ? '1' : undefined}
      data-mic={p.mic ? '1' : '0'}
      data-cam={p.cam ? '1' : '0'}
      data-link={p.link ?? 'ok'}
      data-away={p.away ? '1' : undefined}
    >
      {/* The element stays mounted with the camera off, because it also plays the sound. */}
      <video ref={video} autoPlay playsInline muted={p.me || p.muted} className={p.me ? 'mirror' : ''} style={{ visibility: showVideo ? 'visible' : 'hidden' }} />
      {!showVideo && p.big && p.avatar && <img className="avatar-back" src={p.avatar} alt="" aria-hidden />}
      {!showVideo && <Avatar name={p.name} image={p.avatar} />}
      {p.link === 'recovering' && <div className="veil">reconnecting…</div>}
      {p.away && (
        <span className="away-badge" title={p.me ? 'You are away' : `${p.name} stepped away`}>
          ☕ Away
          {p.onRing && <button className="ring" data-act="ring" title={`Ring the bell for ${p.name}`} onClick={(e) => { e.stopPropagation(); p.onRing!(); }}>🔔 Ring</button>}
        </span>
      )}
      <span className="nameplate">
        {!p.mic && <span className="muted" title="Microphone off">🔇</span>}
        {p.name || '…'}{p.me ? ' (you)' : ''}
      </span>
      {!p.me && p.onVolume && (
        <>
          <button className="tile-menu" aria-label={`Options for ${p.name}`} onClick={(e) => { e.stopPropagation(); setMenu(!menu); }}>⋮</button>
          {menu && (
            <div className="popover" onClick={(e) => e.stopPropagation()}>
              <label className="small">Volume, just for you
                <input type="range" min={0} max={100} value={Math.round((p.volume ?? 1) * 100)} onChange={(e) => p.onVolume!(Number(e.target.value) / 100)} />
              </label>
              {p.onMute && p.mic && !confirming && (
                <button className="item" data-act="mute" onClick={() => { p.onMute!(); setMenu(false); }}>🔇 Mute (they can unmute)</button>
              )}
              {p.onRemove && !confirming && (
                <button className="item danger" onClick={() => setConfirming(true)}>Remove from session…</button>
              )}
              {p.onRemove && confirming && (
                <div className="confirm small">
                  Remove {p.name} until the table is opened again?
                  <div className="row">
                    <button className="item danger" data-act="remove" onClick={p.onRemove}>Remove</button>
                    <button className="item" onClick={() => setConfirming(false)}>Cancel</button>
                  </div>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
