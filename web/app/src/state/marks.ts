import { MAX_POINTS } from './pen';

/** Ephemeral tabletop ink. Only the GM assigns authors and accepts edits. */
export type Point = [number, number];
export interface Stroke { points: Point[]; label: string; arrow: boolean }
export interface Mark extends Stroke { id: string; owner: string }
export interface Layer { scene: string; marks: Mark[] }
export type Edit = { add: Stroke } | { remove: string } | { change: string; label: string };
export const emptyLayer = (): Layer => ({scene:'',marks:[]});
const key = (v: unknown) => typeof v === 'string' && /^[a-z0-9_]{1,80}$/i.test(v);
const label = (v: unknown) => typeof v === 'string' && v.length <= 48;
export function validStroke(s: Stroke) {
  return !!s && Array.isArray(s.points) && s.points.length > 0 && s.points.length <= MAX_POINTS
    && s.points.every(p => Array.isArray(p) && p.length === 2 && p.every(n => Number.isSafeInteger(n) && Math.abs(n) <= 1e6))
    && label(s.label) && typeof s.arrow === 'boolean';
}
export function validLayer(l: Layer) {
  return !!l && (key(l.scene) || l.scene === '') && Array.isArray(l.marks) && l.marks.length <= 20
    && l.marks.every(m => validStroke(m) && key(m.id) && key(m.owner))
    && JSON.stringify(l).length <= 13500;
}
export function validEdit(e: Edit) {
  return !!e && typeof e === 'object' && ('add' in e ? validStroke(e.add)
    : 'remove' in e ? key(e.remove) : key(e.change) && label(e.label));
}
export function applyEdit(layer: Layer, edit: Edit, owner: string, gm: boolean): Layer {
  if (!layer.scene || !validEdit(edit)) return layer;
  const marks = [...layer.marks];
  if ('add' in edit) {
    if (marks.length >= 20 || (!gm && marks.filter(m => m.owner === owner).length >= 6)) return layer;
    const { points, label, arrow } = edit.add;
    marks.push({points, label, arrow, id:crypto.randomUUID().replaceAll('-',''), owner});
  } else {
    const id = 'remove' in edit ? edit.remove : edit.change;
    const i = marks.findIndex(m => m.id === id && (gm || m.owner === owner));
    if (i < 0) return layer;
    if ('remove' in edit) marks.splice(i,1);
    else marks[i] = {...marks[i], label:edit.label};
  }
  const next = {scene:layer.scene, marks};
  return validLayer(next) ? next : layer;
}
