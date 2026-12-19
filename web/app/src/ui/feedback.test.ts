import { describe, expect, it } from 'vitest';
import { APP_VERSION } from '../state/store';
import { destinations, screenshotType, mailto, report } from './feedback';

describe('"Report a problem" (N8)', () => {
  it('only offers explicit HTTPS and single email destinations', () => {
    expect(destinations({ url: 'javascript:alert(1)', email: 'a@b.org?cc=x' })).toEqual({ url: '', email: '' });
    const good = { url: 'https://example.org/issues', email: 'team+test@example.org' };
    expect(destinations(good)).toEqual(good);
    expect(destinations({url: 'https://user:pass@example.org'}).url).toBe('');
  });

  it('accepts bounded screenshots with known extensions', () => {
    expect(screenshotType({type:'image/png',size:10})).toBe('png');
    expect(screenshotType({type:'image/svg+xml',size:10})).toBeUndefined();
    expect(screenshotType({type:'image/jpeg',size:10_485_761})).toBeUndefined();
  });

  const r = report('guest player', 'Mozilla/5.0 (X11) Chrome/131', new Date('2026-12-18T01:02:03Z'));

  it('the letter carries the version, the role, the browser and room for what happened', () => {
    expect(r.subject).toContain('TTRPG.Ninja');
    expect(r.subject).toContain(APP_VERSION);
    expect(r.body.startsWith('What happened:\n')).toBe(true);
    expect(r.body).toContain(`App: ${APP_VERSION}`);
    expect(r.body).toContain('Role: guest player');
    expect(r.body).toContain('Browser: Mozilla/5.0 (X11) Chrome/131');
    expect(r.body).toContain('Time: 2026-12-18T01:02:03.000Z');
  });

  it('what the person typed goes under "What happened:", before the details', () => {
    const t = report('GM', 'UA', new Date('2026-12-18T01:02:03Z'), '  The board froze.\nTwice.  ');
    expect(t.body.startsWith('What happened:\nThe board froze.\nTwice.\n\n---\n')).toBe(true);
    expect(t.body).toContain('Role: GM');
  });

  it('the mail link is encoded so that a mail program reads it back exactly', () => {
    const link = mailto('gm+table@example.org', r);
    expect(link.startsWith('mailto:gm%2Btable@example.org?subject=')).toBe(true);
    const q = new URLSearchParams(link.slice(link.indexOf('?') + 1));
    expect(q.get('subject')).toBe(r.subject);
    expect(q.get('body')).toBe(r.body.replace(/\n/g, '\r\n'));
    expect(link).not.toMatch(/[ \n]/);
  });
});
