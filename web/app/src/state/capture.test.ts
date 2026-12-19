import { describe, expect, it, vi } from 'vitest';
import { Capture, manifest, validCapture, type CaptureBody, type SavedClip } from './capture';

const request = { period: 10, run: crypto.randomUUID() };
const invite = { ...request, op: 'invite', at: 100 } as const;
function fixture(gm = false) {
  const sent: CaptureBody[] = [];
  const c = new Capture('test', gm ? 'gm' : 'ann', 'gm', {
    period: () => 10, peers: () => gm ? ['ann'] : ['bob', 'gm'], streams: () => ({}),
    saveData: () => false, send: (_, msg) => !!sent.push(msg), changed: vi.fn(),
  });
  return { c, sent };
}
const clip = {
  ...request, id: crypto.randomUUID(), owner: 'ann', source: 'personal', type: 'video/webm', tracks: 'audio+video',
  start: 20, offset: 10, duration: 2000, bytes: 42, hash: '0'.repeat(64),
} as const;

describe('recording requests', () => {
  it('only accepts the current GM and period, with no automatic recording or uploads', () => {
    const { c, sent } = fixture();
    c.receive('bob', invite);
    c.receive('gm', { ...invite, period: 20 });
    expect(c.invited).toBe(false);
    c.receive('gm', invite);
    expect(c.invited).toBe(true);
    expect(c.recording).toBe(false);
    expect(sent).toEqual([]);
    c.decline();
    c.receive('gm', invite);
    expect(c.invited).toBe(false);
    expect(sent.at(-1)).toMatchObject({ op: 'state', state: 'declined' });
    c.tick(Date.now() + 16_000);
    expect(c.request).toBeUndefined();
    c.receive('gm', invite);
    expect(c.invited).toBe(true);
    expect(c.recording).toBe(false);
    c.receive('gm', { ...request, op: 'end' });
    c.receive('gm', invite);
    expect(c.request).toBeUndefined();
  });

  it('rejects unsolicited or misattributed uploads and stale stops', () => {
    const { c, sent } = fixture(true);
    c.ask();
    const offer = { ...c.request!, op: 'offer', clip, token: crypto.randomUUID() } as const;
    expect(validCapture(offer)).toBe(true);
    expect(validCapture({ ...offer, clip: { ...clip, bytes: 20_000_000 } })).toBe(false);
    expect(validCapture({ ...offer, clip: { ...clip, source: 'board' } })).toBe(false);
    c.receive('ann', { ...offer, clip: { ...clip, owner: 'gm' } });
    c.receive('ann', { ...offer, run: crypto.randomUUID() });
    c.receive('ann', { ...c.request!, op: 'end' });
    expect(c.writing).toBe(false);
    expect(c.request).toBeDefined();
    expect(sent.map(m => m.op)).toEqual(['invite']);
    c.end();
    expect(sent.at(-1)?.op).toBe('end');
  });

  it('keeps timing and gaps per source, omitting raw bytes', async () => {
    const first: SavedClip = { ...clip, blob: new Blob(['sample']) };
    const next = { ...first, id: crypto.randomUUID(), start: 2200, offset: 2190 };
    const data = JSON.parse(await manifest([next, first]).text());
    expect(data.clips[1].gapBeforeMs).toBe(180);
    expect(data.clips[0].file).toMatch(/\.webm$/);
    expect(data.clips[0]).not.toHaveProperty('blob');
  });
});
