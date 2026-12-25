import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import type { AppState } from '@excalidraw/excalidraw/types';
import type { Session } from '../state/session';
import { fitStroke } from '../state/pen';
import type { Point, Stroke } from '../state/marks';
import { BrushIcon } from './icons';

const BRUSH_WIDTHS = [
  { width: 2, label: 'Thin' },
  { width: 4, label: 'Medium' },
  { width: 8, label: 'Thick' },
];

type Camera = Pick<AppState,'scrollX'|'scrollY'|'zoom'|'width'|'height'>;
export function Marks({session, viewport}: {session:Session; viewport:{current:(app:AppState)=>void}}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const brush = useRef<HTMLButtonElement>(null);
  const camera = useRef<Camera | undefined>(undefined);
  const draft = useRef<Stroke | undefined>(undefined);
  const pending = useRef(new Map<string,{stroke:Stroke; timer:ReturnType<typeof setTimeout>}>());
  const [active, setActive] = useState(false);
  const [color, setColor] = useState('#ba1449');
  const [width, setWidth] = useState(4);
  const [problem, setProblem] = useState(false);
  const [, update] = useState(0);
  const {scene, marks, undo, redo} = session.layer;
  const mine = marks.some(m => m.owner === session.author);
  const drawing = !session.isGm && session.canAnnotate && active && !!scene;

  const paint = (app = camera.current) => {
    camera.current = app;
    const c = canvas.current;
    const ctx = c?.getContext('2d');
    if (!app || !c || !ctx) return;
    if (c.width !== Math.round(app.width)) c.width = Math.round(app.width);
    if (c.height !== Math.round(app.height)) c.height = Math.round(app.height);
    ctx.clearRect(0,0,c.width,c.height);
    const pos = ([x,y]: Point): Point => [(x+app.scrollX)*app.zoom.value,(y+app.scrollY)*app.zoom.value];
    const stroke = (s:Stroke) => {
      const [x,y] = pos(s.points[0]);
      ctx.beginPath();
      ctx.moveTo(x,y);
      if (s.points.length === 1) ctx.lineTo(x,y);
      for (let i=1;i<s.points.length;i++) ctx.lineTo(...pos(s.points[i]));
      ctx.lineJoin = ctx.lineCap = 'round';
      ctx.strokeStyle = '#ffffffcc';
      ctx.lineWidth = s.width + 2;
      ctx.stroke();
      ctx.strokeStyle = s.color;
      ctx.lineWidth = s.width;
      ctx.stroke();
    };
    marks.forEach(stroke);
    for (const p of pending.current.values()) stroke(p.stroke);
    if (draft.current) stroke(draft.current);
  };

  useLayoutEffect(() => session.subscribe(() => update(n=>n+1)), [session]);
  useLayoutEffect(() => {
    setActive(false);
    setProblem(false);
    const outstanding = pending.current;
    return () => {
      draft.current = undefined;
      for (const p of outstanding.values()) clearTimeout(p.timer);
      outstanding.clear();
    };
  }, [scene]);
  useLayoutEffect(() => {
    for (const m of marks) {
      if (m.owner !== session.author) continue;
      clearTimeout(pending.current.get(m.token)?.timer);
      pending.current.delete(m.token);
    }
    viewport.current = paint;
    paint();
  });

  function point(e:PointerEvent<HTMLCanvasElement>): Point {
    const rect = e.currentTarget.getBoundingClientRect();
    const a = camera.current!;
    return [Math.round((e.clientX-rect.left)*a.width/rect.width/a.zoom.value-a.scrollX),
      Math.round((e.clientY-rect.top)*a.height/rect.height/a.zoom.value-a.scrollY)];
  }
  function extend(e:PointerEvent<HTMLCanvasElement>) {
    const s = draft.current;
    if (!e.isPrimary || !s) return;
    const p = point(e);
    const last = s.points.at(-1)!;
    if (p[0] !== last[0] || p[1] !== last[1]) s.points.push(p);
    paint();
  }
  return <>
    <canvas className="marks-layer" ref={canvas} hidden={!scene} style={{pointerEvents:drawing ? 'auto':'none'}}
      onPointerDown={e => {
        if (!drawing || !e.isPrimary || e.button !== 0 || !camera.current) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        setProblem(false);
        draft.current = {points:[point(e)], color, width, token:crypto.randomUUID()};
        paint();
      }}
      onPointerMove={extend}
      onPointerCancel={() => {draft.current = undefined; paint();}}
      onPointerUp={e => {
        if (!e.isPrimary || !draft.current) return;
        extend(e);
        const add = draft.current;
        draft.current = undefined;
        if (drawing) {
          add.points = fitStroke(add.points, camera.current!.zoom.value);
          // Keep the preview until the GM echoes the actual stroke.
          const timer = setTimeout(() => {
            pending.current.delete(add.token);
            setProblem(true);
            update(n=>n+1);
          }, 5000);
          pending.current.set(add.token,{stroke:add,timer});
          session.annotate({add});
        }
        paint();
      }} />
    {session.canAnnotate && (session.isGm ?
      <details className="marks-tools">
        <summary>Annotations{scene && ' on'}</summary>
        <label className="inline"><input data-allow-marks type="checkbox" checked={!!scene} onChange={e => session.allowMarks(e.target.checked)} /> Allow annotations</label>
        {scene && <button disabled={!marks.length} onClick={() => session.allowMarks(true)}>Clear all annotations</button>}
      </details> :
      <div className="marks-tools ink-tools" role="group" aria-label="Annotations" onKeyDown={e => {
        if (e.key === 'Escape' && active) {
          setActive(false);
          brush.current?.focus();
        }
        e.stopPropagation();
      }}>
        <button ref={brush} data-brush aria-pressed={active} className={active ? 'primary' : ''} onClick={() => setActive(!active)}>
          <BrushIcon size={16} /> Brush
        </button>
        {active && <>
          <input type="color" aria-label="Brush color" value={color} onChange={e=>setColor(e.target.value)} />
          <div className="brush-widths" role="group" aria-label="Brush width">
            {BRUSH_WIDTHS.map(size => (
              <button key={size.width} type="button" aria-label={`${size.label} Brush`} aria-pressed={width === size.width}
                className={width === size.width ? 'primary' : ''} onClick={() => setWidth(size.width)}>
                <span aria-hidden style={{ width: size.width * 2 }} />
              </button>
            ))}
          </div>
          <button aria-label="Undo my last action" title="Undo" disabled={!undo.includes(session.author)} onClick={() => session.annotate({action:'undo'})}>↶</button>
          <button aria-label="Redo my last action" title="Redo" disabled={!redo.includes(session.author)} onClick={() => session.annotate({action:'redo'})}>↷</button>
          <button disabled={!mine} onClick={() => session.annotate({action:'clear'})}>Clear mine</button>
        </>}
        {problem && <small role="status">Stroke not confirmed. Check your connection or clear some marks.</small>}
      </div>)}
  </>;
}
