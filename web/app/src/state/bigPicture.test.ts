import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AVATAR_PX, wantsLarge } from '../ui/avatar';
import { PART_CHARS } from './chat';
import { BigPictures, FETCH_TIMEOUT_MS, forgetMade, keepLarge, KEEP, LARGE_MAX_CHARS, largeFor, pictureKey, RESEND_AFTER_MS, RETRY_AFTER_MS, validKey, validLarge } from './bigPicture';
import { make, parse, PROTOCOL, type MediaMsg, type PicGetMsg, type PicPartMsg } from '../protocol/messages';

const small = (n: number) => `data:image/jpeg;base64,${'A'.repeat(100)}${n}`;
const large = (n: number, len = 40_000) => `data:image/jpeg;base64,${String(n).padStart(4, '0')}${'B'.repeat(len)}`;

class FakeStore {
  m = new Map<string, string>();
  limit = Infinity;
  getItem(k: string) { return this.m.get(k) ?? null; }
  setItem(k: string, v: string) {
    const used = [...this.m].reduce((a, [kk, vv]) => a + (kk === k ? 0 : vv.length), 0);
    if (used + v.length > this.limit) throw new Error('QuotaExceededError');
    this.m.set(k, v);
  }
  removeItem(k: string) { this.m.delete(k); }
}

describe('which size a tile shows', () => {
  it('asks for the large picture only when drawn bigger than the small one, on real pixels', () => {
    expect(wantsLarge(120, 1)).toBe(false); // an ordinary tile's round picture
    expect(wantsLarge(AVATAR_PX, 1)).toBe(false);
    expect(wantsLarge(AVATAR_PX + 1, 1)).toBe(true);
    expect(wantsLarge(560, 1)).toBe(true); // "big pictures" on a 720 px high tile
    expect(wantsLarge(120, 2)).toBe(false); // 240 real pixels on a sharp screen
    expect(wantsLarge(140, 2)).toBe(true);
    expect(wantsLarge(300, 0)).toBe(true); // no ratio known: counted as 1
    expect(wantsLarge(0, 3)).toBe(false); // not drawn
  });
});

describe('keys and checks', () => {
  it('gives a small picture a steady, short key of its own', () => {
    expect(pictureKey(small(1))).toBe(pictureKey(small(1)));
    expect(pictureKey(small(1))).not.toBe(pictureKey(small(2)));
    expect(validKey(pictureKey(small(1)))).toBe(true);
    expect(validKey('Bad-Key')).toBe(false);
    expect(validKey('')).toBe(false);
    expect(validKey(5)).toBe(false);
  });
  it('takes only picture data URLs within the limit', () => {
    expect(validLarge(large(1))).toBe(true);
    expect(validLarge('data:image/svg+xml;base64,AAAA')).toBe(false);
    expect(validLarge('data:image/jpeg;base64,AA"><script>')).toBe(false);
    expect(validLarge(`data:image/jpeg;base64,${'A'.repeat(LARGE_MAX_CHARS)}`)).toBe(false);
  });
});

describe('kept in this browser', () => {
  beforeEach(() => forgetMade());

  it('finds the large picture by the small one, also after a reload', () => {
    const s = new FakeStore();
    keepLarge(small(1), large(1), s);
    expect(largeFor(small(1), s)).toBe(large(1));
    forgetMade(); // a reload
    expect(largeFor(small(1), s)).toBe(large(1));
    expect(largeFor(small(2), s)).toBeUndefined();
    expect(largeFor(undefined, s)).toBeUndefined();
  });

  it('keeps the newest few and drops the oldest', () => {
    const s = new FakeStore();
    for (let i = 0; i < KEEP + 2; i++) keepLarge(small(i), large(i), s);
    forgetMade();
    expect(largeFor(small(0), s)).toBeUndefined();
    expect(largeFor(small(1), s)).toBeUndefined();
    expect(largeFor(small(KEEP + 1), s)).toBe(large(KEEP + 1));
    expect([...s.m.keys()].filter((k) => k.startsWith('table.bigpic.')).length).toBe(KEEP);
  });

  it('makes room when the storage is full, and keeps it for this visit when it cannot', () => {
    const s = new FakeStore();
    s.limit = 70_000;
    keepLarge(small(1), large(1), s);
    keepLarge(small(2), large(2), s); // does not fit beside the first: the first goes
    forgetMade();
    expect(largeFor(small(2), s)).toBe(large(2));
    expect(largeFor(small(1), s)).toBeUndefined();
    s.limit = 1000;
    keepLarge(small(3), large(3), s);
    expect(largeFor(small(3), s)).toBe(large(3)); // in memory
    forgetMade();
    expect(largeFor(small(3), s)).toBeUndefined();
  });

  it('a draft that is cancelled changes nothing about the saved picture', () => {
    const s = new FakeStore();
    keepLarge(small(1), large(1), s); // saved
    keepLarge(small(2), large(2), s); // chosen, then Cancel: the small one 1 is still what is shown
    expect(largeFor(small(1), s)).toBe(large(1));
  });
});

describe('fetched from the person who chose it', () => {
  let now = 1000;
  beforeEach(() => { vi.useFakeTimers(); now = 1000; forgetMade(); });
  afterEach(() => vi.useRealTimers());

  const setup = () => {
    const asked: [string, string][] = [];
    const sent: { to: string; key: string; i: number; n: number; data: string }[] = [];
    let changed = 0;
    const b = new BigPictures({
      ask: (peer, key) => { asked.push([peer, key]); return true; },
      piece: (to, key, i, n, data) => sent.push({ to, key, i, n, data }),
      changed: () => { changed++; },
    }, () => now);
    return { b, asked, sent, changed: () => changed };
  };

  it('asks once, shows it when all pieces are in, and only for the key the person shows now', () => {
    const { b, asked, changed } = setup();
    const url = large(7, PART_CHARS * 2);
    const n = Math.ceil(url.length / PART_CHARS);
    b.want('ann', 'k1');
    b.want('ann', 'k1');
    expect(asked).toEqual([['ann', 'k1']]);
    for (let i = n - 1; i >= 0; i--) b.take('ann', 'k1', i, n, url.slice(i * PART_CHARS, (i + 1) * PART_CHARS));
    expect(b.of('ann', 'k1')).toBe(url);
    expect(changed()).toBe(1);
    expect(b.of('ann', 'k2')).toBeUndefined(); // she chose another picture since
    expect(b.of('ann', undefined)).toBeUndefined();
    b.want('ann', 'k1');
    expect(asked.length).toBe(1);
  });

  it('ignores pieces nobody asked for, of another key, or doubled', () => {
    const { b } = setup();
    b.take('bob', 'k1', 0, 1, large(1));
    expect(b.of('bob', 'k1')).toBeUndefined();
    b.want('bob', 'k1');
    b.take('bob', 'k9', 0, 1, large(1));
    expect(b.of('bob', 'k1')).toBeUndefined();
    b.take('bob', 'k1', 0, 1, 'not a picture');
    expect(b.of('bob', 'k1')).toBeUndefined();
  });

  it('gives up when nothing comes, and asks again only later', () => {
    const { b, asked } = setup();
    b.want('ann', 'k1');
    now += FETCH_TIMEOUT_MS + 100;
    vi.advanceTimersByTime(FETCH_TIMEOUT_MS + 100);
    b.want('ann', 'k1');
    expect(asked.length).toBe(1); // failed just now
    now += RETRY_AFTER_MS;
    b.want('ann', 'k1');
    expect(asked.length).toBe(2);
  });

  it('asks again at once for a new picture', () => {
    const { b, asked } = setup();
    b.want('ann', 'k1');
    b.want('ann', 'k2');
    expect(asked).toEqual([['ann', 'k1'], ['ann', 'k2']]);
  });

  it('sends its own large picture in pieces, only for the key it shows, and not again and again', async () => {
    const s = new FakeStore();
    const own = small(3);
    const url = large(3, PART_CHARS * 3);
    keepLarge(own, url, s);
    const { b, sent } = setup();
    await b.serve('ann', 'wrong', own);
    expect(sent.length).toBe(0);
    const p = b.serve('ann', pictureKey(own), own);
    await vi.runAllTimersAsync();
    await p;
    expect(sent.map((x) => x.data).join('')).toBe(url);
    expect(sent.every((x) => x.to === 'ann' && x.n === sent.length)).toBe(true);
    const before = sent.length;
    await b.serve('ann', pictureKey(own), own);
    expect(sent.length).toBe(before);
    now += RESEND_AFTER_MS;
    const q = b.serve('ann', pictureKey(own), own);
    await vi.runAllTimersAsync();
    await q;
    expect(sent.length).toBe(before * 2);
    await b.serve('ann', pictureKey(own), own, 'new-connection'); // she reloaded: sent again at once
    expect(sent.length).toBe(before * 3);
    await b.serve('bob', pictureKey(own), undefined); // no picture now
    expect(sent.length).toBe(before * 3);
  });
});

describe('on the wire', () => {
  it('reads the large picture key and the new messages, and drops what is wrong', () => {
    const m = parse(make<MediaMsg>('a', { t: 'media', mic: true, cam: false, name: 'Ann', avatar: small(1), pic: 'abc123' }));
    expect(m.ok && m.msg.t === 'media' && m.msg.pic).toBe('abc123');
    const noAvatar = parse(make<MediaMsg>('a', { t: 'media', mic: true, cam: false, name: 'Ann', pic: 'abc123' }));
    expect(noAvatar.ok && noAvatar.msg.t === 'media' && noAvatar.msg.pic).toBeUndefined();
    const badKey = parse(make<MediaMsg>('a', { t: 'media', mic: true, cam: false, name: 'Ann', avatar: small(1), pic: 'A B' }));
    expect(badKey.ok && badKey.msg.t === 'media' && badKey.msg.pic).toBeUndefined();

    expect(parse(make<PicGetMsg>('a', { t: 'pget', key: 'abc' })).ok).toBe(true);
    expect(parse({ app: 'table', v: PROTOCOL, from: 'a', t: 'big', on: true })).toEqual({ ok: true, msg: { app: 'table', v: PROTOCOL, from: 'a', t: 'big', on: true } });
    expect(parse({ app: 'table', v: PROTOCOL, from: 'a', t: 'big', on: 'yes' }).ok).toBe(false);
    expect(parse({ ...make<PicGetMsg>('a', { t: 'pget', key: 'abc' }), extra: 1 })).toEqual({ ok: true, msg: make<PicGetMsg>('a', { t: 'pget', key: 'abc' }) });
    expect(parse(make<PicGetMsg>('a', { t: 'pget', key: '../x' })).ok).toBe(false);
    expect(parse(make<PicPartMsg>('a', { t: 'ppart', key: 'abc', i: 0, n: 2, data: 'xx' })).ok).toBe(true);
    expect(parse(make<PicPartMsg>('a', { t: 'ppart', key: 'abc', i: 2, n: 2, data: 'xx' })).ok).toBe(false);
    expect(parse(make<PicPartMsg>('a', { t: 'ppart', key: 'abc', i: 0, n: 999, data: 'xx' })).ok).toBe(false);
    expect(parse(make<PicPartMsg>('a', { t: 'ppart', key: 'abc', i: 0, n: 1, data: 'x'.repeat(PART_CHARS + 1) })).ok).toBe(false);
  });
});
