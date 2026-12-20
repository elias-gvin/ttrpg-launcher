import { expect, it } from 'vitest';
import { fitStroke, MAX_POINTS } from './pen';
import type { Point } from './marks';

it('keeps bends at both ends of a long gesture at 79% zoom', () => {
  const points: Point[] = Array.from({length:4001}, (_,i) => [i, Math.round(100*Math.sin(i*Math.PI/200))]);
  const result = fitStroke(points,0.79);
  expect(result.length).toBeLessThan(400);
  expect(result[0]).toEqual(points[0]);
  expect(result.at(-1)).toEqual(points.at(-1));
  for (let i=100;i<4000;i+=200) {
    expect(result.some(([x,y])=> Math.abs(x-i)<12 && Math.abs(y-points[i][1])<=2)).toBe(true);
  }
  expect(points.length).toBe(4001);
});
it('bounds noisy input and keeps a tap', () => {
  expect(fitStroke([[5,8]],1)).toEqual([[5,8]]);
  expect(fitStroke(Array.from({length:1600},(_,i)=>[i,i%2*4]),2).length).toBeLessThanOrEqual(MAX_POINTS);
});

import { InkHistory, InkReceiver, INK_CHUNK, emptyLayer, validEdit } from './marks';

it('reassembles a long layer only after all pieces and retains undo for just its owner', () => {
  const gm = new InkHistory();
  let layer = emptyLayer('test');
  for (let i=0; i<12; i++) {
    layer = gm.apply(layer, {add:{token:String(i),color:'#1144bb',width:4,
      points:Array.from({length:200}, (_,x)=>[x,x*i])}}, i%2 ? 'bob' : 'ann');
  }
  expect(layer.marks).toHaveLength(12);
  const bytes = JSON.stringify(layer);
  const n = Math.ceil(bytes.length/INK_CHUNK);
  expect(n).toBeGreaterThan(1);
  const viewer = new InkReceiver();
  for(let i=0;i<n;i++) {
    const got = viewer.take({i,n,ink:'v',data:bytes.slice(i*INK_CHUNK,(i+1)*INK_CHUNK)});
    expect(got).toEqual(i===n-1 ? layer : undefined);
  }
  const cleared = gm.apply(layer,{action:'clear'},'ann');
  expect(cleared.marks.every(m=>m.owner==='bob')).toBe(true);
  expect(gm.apply(cleared,{action:'undo'},'ann').marks).toEqual(layer.marks);
  expect(validEdit({add:{token:'x',width:0,color:'#ffffff',points:[[5,6]]}})).toBe(false);
});
