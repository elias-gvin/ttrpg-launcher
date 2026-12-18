// The middle of the table: the faces, and the shared screen when there is one.
// Sizes come from layout.ts, fed with the free space measured here.

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactElement, type ReactNode } from 'react';
import { canPickSpeakers } from '../rtc/media';
import { plan, type LayoutPref } from './layout';

interface Props {
  /** The shared screen, if any. */
  share: MediaStream | null;
  /** Whose screen it is, for the label. */
  shareName: string;
  /** The GM's own page does not play the shared tab's sound back. */
  shareMuted: boolean;
  speakerId?: string;
  layout: LayoutPref;
  tiles: ReactElement[];
  hint?: ReactNode;
}

export function Stage({ share, shareName, shareMuted, speakerId, layout, tiles, hint }: Props) {
  const box = useRef<HTMLElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [aspect, setAspect] = useState(16 / 9);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setSize({ w: Math.floor(el.clientWidth), h: Math.floor(el.clientHeight) });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const p = plan(layout, !!share, tiles.length, size.w, size.h, aspect);
  const big = share && p.share;
  const facesStyle = {
    width: p.faces.w,
    height: p.faces.h,
    '--tile-w': `${p.tile.w}px`,
    '--tile-h': `${p.tile.h}px`,
    display: tiles.length === 0 && p.mode !== 'grid' ? 'none' : undefined,
  } as CSSProperties;

  return (
    <main className="stage-area">
      <section className={'stage-inner ' + p.mode} ref={box} data-layout={p.mode} data-cols={p.tile.cols} data-share={share ? '1' : undefined}>
        {big && <ShareView stream={share} name={shareName} muted={shareMuted} speakerId={speakerId} onAspect={setAspect} style={{ width: p.share!.w, height: p.share!.h }} />}
        <div className="faces" style={facesStyle}>
          {share && !big && <ShareView stream={share} name={shareName} muted={shareMuted} speakerId={speakerId} onAspect={setAspect} tile />}
          {tiles}
        </div>
      </section>
      {hint}
    </main>
  );
}

function ShareView(p: { stream: MediaStream; name: string; muted: boolean; speakerId?: string; onAspect: (a: number) => void; style?: CSSProperties; tile?: boolean }) {
  const video = useRef<HTMLVideoElement>(null);
  const frame = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = video.current;
    if (!el) return;
    if (el.srcObject !== p.stream) el.srcObject = p.stream;
    void el.play().catch(() => undefined);
  }, [p.stream]);

  useEffect(() => {
    const el = video.current as (HTMLVideoElement & { setSinkId?: (id: string) => Promise<void> }) | null;
    if (el && canPickSpeakers && p.speakerId && !p.muted) void el.setSinkId?.(p.speakerId).catch(() => undefined);
  }, [p.speakerId, p.muted]);

  const sized = () => {
    const el = video.current;
    if (el && el.videoWidth > 0 && el.videoHeight > 0) p.onAspect(el.videoWidth / el.videoHeight);
  };

  return (
    <div ref={frame} className={'share' + (p.tile ? ' tile' : '')} data-share-view={p.tile ? 'tile' : 'big'} style={p.style}>
      <video ref={video} autoPlay playsInline muted={p.muted} onLoadedMetadata={sized} onResize={sized} />
      <span className="nameplate">🖥 {p.name ? `${p.name}'s screen` : 'Shared screen'}</span>
      <button className="tile-menu share-full" title="Full screen" aria-label="Show the shared screen full screen" onClick={() => {
        if (document.fullscreenElement) void document.exitFullscreen();
        else void frame.current?.requestFullscreen?.().catch(() => undefined);
      }}>⛶</button>
    </div>
  );
}
