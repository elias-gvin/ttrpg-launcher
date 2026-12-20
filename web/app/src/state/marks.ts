import { MAX_POINTS } from './pen';

export type Point = [number, number];
export interface Stroke { points: Point[]; color: string; width: number; token: string }
export interface Mark extends Stroke { order: number; owner: string }
export interface Layer { scene: string; marks: Mark[]; undo: string[]; redo: string[] }
export type Edit = { add: Stroke } | { action:'undo' | 'redo' | 'clear' };
export const emptyLayer = (scene = ''): Layer => ({scene, marks:[], undo:[], redo:[]});
const key = (v: unknown): v is string => typeof v === 'string' && /^[a-z0-9_-]{1,80}$/i.test(v);
const MAX_LAYER = 96000;
export const INK_CHUNK = 11000;
export const INK_PARTS = Math.ceil(MAX_LAYER / INK_CHUNK);

export function validStroke(s: Stroke) {
  return !!s && Array.isArray(s.points) && s.points.length > 0 && s.points.length <= MAX_POINTS
    && s.points.every(p => Array.isArray(p) && p.length === 2 && p.every(n => Number.isSafeInteger(n) && Math.abs(n) <= 1e6))
    && key(s.token) && typeof s.color === 'string' && /^#[a-fA-F0-9]{6}$/.test(s.color) && [2,4,8].includes(s.width);
}
export function validLayer(l: Layer) {
  return !!l && (key(l.scene) || l.scene === '') && Array.isArray(l.marks) && l.marks.length <= 240
    && l.marks.every(m => validStroke(m) && Number.isSafeInteger(m.order) && key(m.owner))
    && [l.undo,l.redo].every(ids => Array.isArray(ids) && ids.length <= 48 && ids.every(key))
    && JSON.stringify(l).length <= MAX_LAYER;
}
export function validEdit(e: Edit) {
  return !!e && typeof e === 'object' && ('add' in e ? validStroke(e.add) : ['clear','undo','redo'].includes(e.action));
}

// GM only. Snapshots share immutable strokes and contain only this author's work.
// A restored stroke retains its original stacking order relative to other players.
export class InkHistory {
  private sequence = 0;
  private byOwner = new Map<string,{undo:Mark[][];redo:Mark[][]}>();

  apply(layer:Layer, edit:Edit, owner:string): Layer {
    if (!layer.scene || !key(owner) || !validEdit(edit)) return layer;
    const history = this.byOwner.get(owner) ?? {undo:[],redo:[]};
    if (!this.byOwner.has(owner) && this.byOwner.size >= 48) return layer;
    const mine = layer.marks.filter(m => m.owner === owner);
    let next: Mark[];
    if ('add' in edit) {
      const {points, width, color, token} = edit.add;
      if (mine.length >= 80 || mine.some(m=>m.token === token)) return layer;
      next = [...mine, {points,width,color,token,owner,order:++this.sequence}];
    } else if (edit.action === 'clear') {
      if (!mine.length) return layer;
      next = [];
    } else {
      const restored = history[edit.action].at(-1);
      if (!restored) return layer;
      next = restored;
    }
    const marks = [...layer.marks.filter(m=>m.owner !== owner), ...next].sort((a,b)=>a.order-b.order);
    const undo = [...history.undo], redo = [...history.redo];
    if ('action' in edit && edit.action === 'undo') {
      undo.pop();
      redo.push(mine);
    } else {
      if ('action' in edit && edit.action === 'redo') redo.pop();
      else redo.length = 0;
      undo.push(mine);
      if (undo.length > 80) undo.shift();
    }
    const owners = (ids:string[], enabled:boolean) => [...ids.filter(id => id !== owner), ...(enabled ? [owner] : [])];
    const result = {scene:layer.scene, marks, undo:owners(layer.undo, !!undo.length), redo:owners(layer.redo, !!redo.length)};
    if (!validLayer(result) || JSON.stringify(next).length > 40000) return layer;
    this.byOwner.set(owner, {undo,redo});
    return result;
  }
}

// Ordered data channel. Commit only a complete snapshot. A lost part causes
// the next roster to request a fresh copy without reloading the map.
export class InkReceiver {
  private current?: { ink:string; n:number; parts:string[] };
  take({ink, i, n, data}:{ink:string; i:number; n:number; data:string}): Layer | undefined {
    if (!i) this.current = {ink,n,parts:[]};
    const c = this.current;
    if (!c || c.ink !== ink || c.n !== n || i !== c.parts.length) return;
    c.parts.push(data);
    if (c.parts.length !== n) return;
    this.current = undefined;
    try {
      const layer:Layer = JSON.parse(c.parts.join(''));
      if (validLayer(layer)) return layer;
    } catch { /* discard a malformed snapshot */ }
  }
}
