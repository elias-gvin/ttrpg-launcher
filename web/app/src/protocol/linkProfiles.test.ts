import { describe, expect, it } from 'vitest';
import { buildLink, parseLink, type JoinLink } from './link';
import { limitCap, RECORDING_CAP } from '../rtc/quality';

describe('viewing preferences', () => {
  const base = 'https://table.example/';
  const round = (l: JoinLink) => parseLink(new URL(buildLink(base, l)).hash);
  it('keeps old defaults and identity, ignores invalid hints', () => {
    expect(parseLink('#room=room&receive=weird&data=no')).toEqual({room:'room'});
    for (const link of [{id:'player'}, {guest:'guest'}, {guest:'watch',role:'watch' as const}]) {
      const l = {room:'test', key:'abc', gm:'gm', ...link};
      expect(round(l)).toEqual(l);
      expect(round({...l, receive:'best'})).toEqual(l);
      const lite = {...l, receive:'low', saveData:true} as const;
      expect(round(lite)).toEqual(lite);
    }
  });
  it('keeps independent recording profiles and sound choices', () => {
    const l = {room:'test',rec:{show:'person',who:'alice',names:false,sound:false}} as const;
    for (const receive of ['call','best','balanced','low','high'] as const) expect(round({...l, receive})).toEqual({...l, receive});
    expect(limitCap(RECORDING_CAP, 'screen','balanced').kbps).toBe(1500);
    expect(limitCap(RECORDING_CAP, 'screen','low').kbps).toBe(1000);
    expect(limitCap(RECORDING_CAP, 'camera','low')).toEqual({kbps:250,fps:15});
    expect(limitCap({kbps:100,fps:10}, 'screen','high')).toEqual({kbps:100,fps:10});
  });
});
