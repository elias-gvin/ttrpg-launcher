import { describe, expect, it } from 'vitest';
import { splitLinks } from './links';

describe('links in chat messages (N4)', () => {
  it('leaves plain text alone', () => {
    expect(splitLinks('no links here')).toEqual([{ text: 'no links here' }]);
    expect(splitLinks('')).toEqual([]);
  });

  it('finds http and https addresses in the middle of text', () => {
    expect(splitLinks('see https://example.org/a?b=1#c and http://x.io now')).toEqual([
      { text: 'see ' },
      { text: 'https://example.org/a?b=1#c', href: 'https://example.org/a?b=1#c' },
      { text: ' and ' },
      { text: 'http://x.io', href: 'http://x.io/' },
      { text: ' now' },
    ]);
  });

  it('keeps trailing punctuation out of the link', () => {
    for (const end of ['.', ',', '!', '?', ':', ';', '...', '!?', '"', "'"]) {
      expect(splitLinks(`go to https://example.org/page${end}`)).toEqual([
        { text: 'go to ' },
        { text: 'https://example.org/page', href: 'https://example.org/page' },
        { text: end },
      ]);
    }
  });

  it('a closing bracket belongs to the link only when it has its opening one', () => {
    expect(splitLinks('(see https://example.org/x)')).toEqual([
      { text: '(see ' }, { text: 'https://example.org/x', href: 'https://example.org/x' }, { text: ')' },
    ]);
    const wiki = 'https://en.wikipedia.org/wiki/Dune_(novel)';
    expect(splitLinks(`read ${wiki}.`)).toEqual([{ text: 'read ' }, { text: wiki, href: wiki }, { text: '.' }]);
  });

  it('does not link other schemes, or an address with no host', () => {
    expect(splitLinks('javascript:alert(1) data:text/html,x ftp://a.b')).toEqual([{ text: 'javascript:alert(1) data:text/html,x ftp://a.b' }]);
    expect(splitLinks('https://.')).toEqual([{ text: 'https://.' }]);
    expect(splitLinks('https://')).toEqual([{ text: 'https://' }]);
  });

  it('no link for an address with a user name or password: it leads somewhere else than it seems (review of N4)', () => {
    for (const t of ['https://bank.com@evil.example/', 'https://user:pw@example.org/x', 'http://:pw@example.org']) {
      expect(splitLinks(`go ${t}`)).toEqual([{ text: `go ${t}` }]);
    }
  });

  it('no links in a message with direction-changing characters', () => {
    for (const c of ['\u202a', '\u202b', '\u202c', '\u202d', '\u202e', '\u2066', '\u2067', '\u2068', '\u2069', '\u200e', '\u200f']) {
      const text = `see ${c}https://example.org/moc.knab and https://a.org`;
      expect(splitLinks(text)).toEqual([{ text }]);
    }
    // Without them the same message has its links.
    expect(splitLinks('see https://example.org/x').some((p) => p.href)).toBe(true);
  });

  it('stops at quotes and angle brackets, so nothing can be smuggled into the address', () => {
    const p = splitLinks('<https://a.org/x>"onmouseover="y');
    expect(p.filter((x) => x.href).map((x) => x.text)).toEqual(['https://a.org/x']);
    expect(p.map((x) => x.text).join('')).toBe('<https://a.org/x>"onmouseover="y');
  });
});
