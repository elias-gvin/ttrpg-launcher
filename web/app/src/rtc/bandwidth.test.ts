import { expect, it } from 'vitest';
import { allocate, priority, UploadBudget } from './bandwidth';

it('defaults to proportional, respects every request and redistributes unused capacity', () => {
  const pair = [{kbps:1000, recording:false}, {kbps:2000, recording:true}];
  expect(allocate(pair, 1800, priority('other'))).toEqual([600,1200]);
  expect(allocate(pair, 1800, 'call')).toEqual([1000,800]);
  expect(allocate(pair, 2800, 'recording')).toEqual([800,2000]);
  expect(allocate(pair, 4000, 'call')).toEqual([1000,2000]);
  expect(allocate(pair.slice(1), 250, 'call')).toEqual([250]);
  expect(allocate([], 0, 'call')).toEqual([]);
});

it('ignores a single spike, backs off and gradually recovers', () => {
  const u = new UploadBudget(1000);
  u.sample(true);
  expect(u.current).toBe(1000);
  u.sample(true);
  expect(u.current).toBe(750);
  for (let i=0;i<3;i++) u.sample(false);
  expect(u.current).toBe(800);
  for (let i=0;i<40;i++) u.sample(false);
  expect(u.current).toBe(1000);
});
