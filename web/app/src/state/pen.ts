import type { Point } from './marks';

// Fit after pointer-up. Never repeatedly discard the beginning of a live stroke.
export const MAX_POINTS = 384;
function distance(p: Point, a: Point, b: Point) {
  const x = b[0]-a[0], y = b[1]-a[1];
  const dx = p[0]-a[0], dy = p[1]-a[1];
  const t = Math.max(0, Math.min(1, (x*dx+y*dy)/(x*x+y*y || 1)));
  return (dx-x*t)**2 + (dy-y*t)**2;
}

// Iterative Ramer–Douglas–Peucker. Limit work on dense or noisy input.
export function fitStroke(points: Point[], zoom: number): Point[] {
  if (points.length <= 2) return points.slice();
  const last = points.length - 1;
  for (let tolerance = 0.6 / Math.max(zoom, 0.01); ; tolerance *= 2) {
    const stack = [[0,last]];
    const keep = [0,last];
    while (stack.length && keep.length <= MAX_POINTS) {
      const [a,b] = stack.pop()!;
      let far = tolerance ** 2, best = -1;
      for (let i=a+1; i<b; i++) {
        const d = distance(points[i],points[a],points[b]);
        if (d > far) { best = i; far = d; }
      }
      if (best !== -1) {
        keep.push(best);
        stack.push([a,best],[best,b]);
      }
    }
    if (keep.length <= MAX_POINTS) return keep.sort((a,b) => a-b).map(i => points[i]);
  }
}
