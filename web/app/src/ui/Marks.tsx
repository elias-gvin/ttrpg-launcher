import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import type { AppState } from '@excalidraw/excalidraw/types';
import type { Session } from '../state/session';
import { fitStroke } from '../state/pen';
import type { Point, Stroke } from '../state/marks';

type Camera = Pick<AppState,'scrollX'|'scrollY'|'zoom'|'width'|'height'>;
export function Marks({session, viewport}: {session:Session; viewport:{current:(app:AppState)=>void}}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const camera = useRef<Camera | undefined>(undefined);
  const draft = useRef<Stroke | undefined>(undefined);
  const [tool, choose] = useState<'Pin'|'Arrow'|'Pen'>();
  const [label, type] = useState('');
  const [, update] = useState(0);
  const {scene, marks} = session.layer;
  const mine = marks.filter(m => m.owner === session.author);
  const editable = session.isGm ? marks : mine;
  const full = marks.length >= 20 || (!session.isGm && mine.length >= 6);
  const active = tool && session.canAnnotate && scene && !full;
  const paint = (app = camera.current) => {
    camera.current = app;
    const c = canvas.current;
    const ctx = c?.getContext('2d');
    if (!app || !c || !ctx) return;
    if (c.width !== Math.round(app.width)) c.width = Math.round(app.width);
    if (c.height !== Math.round(app.height)) c.height = Math.round(app.height);
    ctx.clearRect(0,0,c.width,c.height);
    const pos = ([x,y]: Point): Point => [(x+app.scrollX)*app.zoom.value,(y+app.scrollY)*app.zoom.value];
    function stroke(s:Stroke) {
      if (!ctx) return;
      const [x,y] = pos(s.points[0]);
      const [u,v] = pos(s.points[s.points.length-1]);
      ctx.beginPath();
      ctx.moveTo(x,y);
      for (const p of s.points.slice(1)) ctx.lineTo(...pos(p));
      if (s.points.length === 1) ctx.arc(x,y,6,0,Math.PI*2);
      if (s.arrow && s.points.length > 1) {
        const angle = Math.atan2(v-y,u-x);
        for (const a of [angle-0.5,angle+0.5]) { ctx.moveTo(u,v); ctx.lineTo(u-14*Math.cos(a),v-14*Math.sin(a)); }
      }
      ctx.lineJoin = ctx.lineCap = 'round';
      ctx.font = 'bold 15px sans-serif';
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 7;
      ctx.stroke();
      ctx.strokeText(s.label, x+10, y-8);
      ctx.strokeStyle = ctx.fillStyle = '#ba1449';
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.fillText(s.label, x+10, y-8);
    }
    marks.forEach(stroke);
    if (draft.current) stroke(draft.current);
  };
  useLayoutEffect(() => session.subscribe(() => update(n=>n+1)), [session]);
  useLayoutEffect(() => { choose(undefined); draft.current = undefined; }, [scene]);
  useLayoutEffect(() => { viewport.current = paint; paint(); });
  const point = (e:PointerEvent<HTMLCanvasElement>): Point => {
    const {left,top} = e.currentTarget.getBoundingClientRect();
    const a = camera.current!;
    const rect = e.currentTarget.getBoundingClientRect();
    return [Math.round((e.clientX-left)*a.width/rect.width/a.zoom.value-a.scrollX),
      Math.round((e.clientY-top)*a.height/rect.height/a.zoom.value-a.scrollY)];
  };
  function extend(e:PointerEvent<HTMLCanvasElement>) {
    const s = draft.current;
    if (!e.isPrimary || !s || tool === 'Pin') return;
    if (s.arrow) s.points[1] = point(e);
    else {
      const p = point(e);
      const last = s.points.at(-1)!;
      if (p[0] !== last[0] || p[1] !== last[1]) s.points.push(p);
    }
    paint();
  }
  return <>
    <canvas className="marks-layer" ref={canvas} hidden={!scene} style={{pointerEvents:active ? 'auto':'none'}}
      onPointerDown={e => {
        if (!active || !e.isPrimary || !camera.current) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        draft.current = {points:[point(e)],label,arrow:tool === 'Arrow'};
        paint();
      }}
      onPointerMove={extend}
      onPointerCancel={() => {draft.current = undefined; paint();}}
      onPointerUp={e => {
        if (!e.isPrimary || !draft.current) return;
        extend(e);
        const add = draft.current;
        add.points = fitStroke(add.points, camera.current!.zoom.value);
        draft.current = undefined;
        if (active) session.annotate({add});
        paint();
      }} />
    {session.canAnnotate && <details className="marks-tools" onToggle={e => { if (!e.currentTarget.open) choose(undefined); }}
        onKeyDown={e => e.stopPropagation()}>
      <summary>Annotations{scene && session.isGm && ' on'} {marks.length || ''}</summary>
      {session.isGm && <label className="inline"><input data-allow-marks type="checkbox" checked={!!scene} onChange={e => session.allowMarks(e.target.checked)} /> Allow annotations</label>}
      {scene && <>
        <small>Temporary · permanent players only. Turning off clears all marks.</small>
        <div className="row">{(['Pin','Arrow','Pen'] as const).map(t =>
          <button key={t} aria-pressed={tool===t} className={tool===t?'primary':''} disabled={full}
            onClick={() => choose(tool===t ? undefined : t)}>{t}</button>)}</div>
        <input placeholder="Optional label" maxLength={48} value={label} onChange={e => type(e.target.value)} />
        {full && <small>Remove a mark to add another.</small>}
        {mine.length > 0 && <button onClick={() => session.annotate({remove:mine[mine.length-1].id})}>Undo my last mark</button>}
        {editable.map((m,i) => <div key={m.id} className="row">
          <button onClick={() => session.annotate({change:m.id,label})} title="Apply the label typed above">Relabel {m.label || i+1}</button>
          <button onClick={() => session.annotate({remove:m.id})}>Remove</button>
        </div>)}
        {session.isGm && marks.length > 0 && <button onClick={() => session.allowMarks(true)}>Clear all</button>}
      </>}
    </details>}
  </>;
}
