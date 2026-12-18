import { describe, expect, it } from 'vitest';
import { inline, MAX_LINE, parseMarkdown } from './markdown';
import { splitLinks } from './links';

describe('notes in Markdown', () => {
  it('reads headings, paragraphs, lists, task boxes, quotes, code and rules', () => {
    const b = parseMarkdown('# Sheet\n\nHP **12**, *tired*\n\n- sword\n- [x] rope\n1. one\n2. two\n\n> said\n\n```\n<b>x</b>\n```\n---');
    expect(b.map((x) => x.t)).toEqual(['h', 'p', 'list', 'list', 'quote', 'code', 'hr']);
    expect(b[1]).toEqual({ t: 'p', kids: [{ t: 'text', text: 'HP ' }, { t: 'strong', kids: [{ t: 'text', text: '12' }] }, { t: 'text', text: ', ' }, { t: 'em', kids: [{ t: 'text', text: 'tired' }] }] });
    expect(b[2]).toMatchObject({ ordered: false, items: [{ kids: [{ text: 'sword' }] }, { check: true, kids: [{ text: 'rope' }] }] });
    expect(b[3]).toMatchObject({ ordered: true, start: 1 });
    expect(b[5]).toEqual({ t: 'code', text: '<b>x</b>' });
  });

  it('keeps raw HTML as text: there is no node that could carry HTML', () => {
    const b = parseMarkdown('<img src=x onerror=alert(1)> <script>alert(1)</script>');
    expect(b).toEqual([{ t: 'p', kids: [{ t: 'text', text: '<img src=x onerror=alert(1)> <script>alert(1)</script>' }] }]);
  });

  it('links only plain web addresses', () => {
    expect(inline('[map](https://example.org/a)')).toEqual([{ t: 'link', href: 'https://example.org/a', kids: [{ t: 'text', text: 'map' }] }]);
    expect(inline('[x](javascript:alert(1))').some((k) => k.t === 'link')).toBe(false);
    expect(inline('[x](data:text/html,hi)').some((k) => k.t === 'link')).toBe(false);
    expect(inline('see https://example.org.')).toEqual([{ t: 'text', text: 'see ' }, { t: 'link', href: 'https://example.org/', kids: [{ t: 'text', text: 'https://example.org' }] }, { t: 'text', text: '.' }]);
  });

  it('leaves snake_case and escaped stars alone, and code as it is', () => {
    expect(inline('a_b_c')).toEqual([{ t: 'text', text: 'a_b_c' }]);
    expect(inline('\\*not\\*')).toEqual([{ t: 'text', text: '*not*' }]);
    expect(inline('`**x**`')).toEqual([{ t: 'code', text: '**x**' }]);
  });

  it('stays quick on a large note full of unmatched marks', () => {
    const start = Date.now();
    parseMarkdown('*_~`['.repeat(40_000));
    expect(Date.now() - start).toBeLessThan(3000);
  });

  it('finishes the worst cases found in review quickly (review of N11)', () => {
    const cases: [string, () => unknown][] = [
      ['heading with many spaces', () => parseMarkdown('# x' + ' '.repeat(1600) + 'a')],
      ['heading lines with many spaces', () => parseMarkdown(('# x' + ' '.repeat(1900) + 'a\n').repeat(25))],
      ['200 kB of backticks', () => parseMarkdown('`'.repeat(200_000))],
      ['backticks in a paragraph of short lines', () => parseMarkdown('``a`\n'.repeat(40_000))],
      ['runs of every length', () => inline(Array.from({ length: 600 }, (_, k) => '`'.repeat(k + 1) + 'a').join(''))],
      ['a long list item going on', () => parseMarkdown('- a\n' + '  more *b* text\n'.repeat(12_000))],
      ['an address ending in 40,000 brackets', () => splitLinks('https://a' + ')'.repeat(40_000))],
      ['the same in a note', () => parseMarkdown('https://a' + ')'.repeat(40_000))],
      ['rules with many spaces', () => parseMarkdown(('-' + ' '.repeat(1990) + '-x\n').repeat(25))],
      ['lists with many spaces', () => parseMarkdown(('-' + ' '.repeat(1990) + 'x\n').repeat(25))],
      ['stars in short lines', () => parseMarkdown('*a _b ~~c [d\n'.repeat(4000))],
    ];
    for (const [what, run] of cases) {
      const start = performance.now();
      run();
      expect(performance.now() - start, what).toBeLessThan(200);
    }
  });

  it('a line over MAX_LINE is plain text', () => {
    const long = '**' + 'a'.repeat(MAX_LINE) + '**';
    expect(parseMarkdown(long)).toEqual([{ t: 'p', kids: [{ t: 'text', text: long }] }]);
  });

  it('headings lose closing #s; code spans and list items that go on read as before', () => {
    expect(parseMarkdown('## Title ##   ')).toEqual([{ t: 'h', level: 2, kids: [{ t: 'text', text: 'Title' }] }]);
    expect(parseMarkdown('# C#')).toEqual([{ t: 'h', level: 1, kids: [{ t: 'text', text: 'C#' }] }]);
    expect(inline('a ``x ` y`` b')).toEqual([{ t: 'text', text: 'a ' }, { t: 'code', text: 'x ` y' }, { t: 'text', text: ' b' }]);
    expect(inline('` x `')).toEqual([{ t: 'code', text: 'x' }]);
    expect(inline('``no close`')).toEqual([{ t: 'text', text: '``no close`' }]);
    const b = parseMarkdown('- one **bold\n  still** one\n- two');
    expect(b).toEqual([{ t: 'list', ordered: false, start: 1, items: [
      { kids: [{ t: 'text', text: 'one ' }, { t: 'strong', kids: [{ t: 'text', text: 'bold\nstill' }] }, { t: 'text', text: ' one' }] },
      { kids: [{ t: 'text', text: 'two' }] },
    ] }]);
  });

  it('shows the real host next to link text that names another address', () => {
    expect(inline('[mybank.com](https://evil.example/x)')[0]).toMatchObject({ t: 'link', host: 'evil.example' });
    expect(inline('[https://mybank.com/login](https://evil.example/)')[0]).toMatchObject({ host: 'evil.example' });
    expect(inline('[example.org](https://www.example.org/a)')[0]).not.toHaveProperty('host');
    expect(inline('[the map](https://evil.example/)')[0]).not.toHaveProperty('host');
    expect(inline('[v1.2](https://evil.example/)')[0]).not.toHaveProperty('host');
  });
});
