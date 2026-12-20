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
