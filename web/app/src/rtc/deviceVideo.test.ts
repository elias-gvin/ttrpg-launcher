import { expect, it } from 'vitest';
import { videoConstraints } from './media';
import { clipBitrate } from '../state/segments';
import { tighter, limitCap, RECORDING_CAP } from './quality';

it('keeps acquisition, clip encoder and each transport ceiling independent', () => {
  expect(videoConstraints().width).toEqual({ideal:1280});
  expect(videoConstraints('usb',1080).width).toEqual({ideal:1920});
  expect(clipBitrate()).toBe(950000);
  expect(clipBitrate(2000)).toBe(2000000);
  expect(tighter('low','balanced')).toBe('low');
  expect(tighter('high','balanced')).toBe('balanced');
  expect(limitCap(RECORDING_CAP, 'camera', tighter('best','low')).kbps).toBe(250);
});
