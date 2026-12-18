import { describe, expect, it } from 'vitest';
import { inline, parseMarkdown } from './markdown';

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
});
