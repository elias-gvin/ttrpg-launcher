// A small Markdown reader for notes (N11). It turns text into a plain tree of blocks and
// pieces, which Files.tsx draws as React elements: nothing in a note is ever read as HTML
// (raw HTML in a note is shown as the text it is), and a link is made only of a plain
// http(s) address (links.ts). Why our own and not a library: notes need little (headings,
// lists, emphasis, code, quotes, links, task boxes), and a renderer that cannot produce HTML
// is safe by construction, with no sanitiser to keep up to date.

import { safeHref, splitLinks } from './links';

export type Inline =
  | { t: 'text'; text: string }
  | { t: 'strong' | 'em' | 'del'; kids: Inline[] }
  | { t: 'code'; text: string }
  /** `host`: the address's real host, when the link's text looks like another address (shown next to it). */
  | { t: 'link'; href: string; kids: Inline[]; host?: string };

export type Block =
  | { t: 'h'; level: number; kids: Inline[] }
  | { t: 'p'; kids: Inline[] }
  | { t: 'list'; ordered: boolean; start: number; items: { kids: Inline[]; check?: boolean }[] }
  | { t: 'quote'; blocks: Block[] }
  | { t: 'code'; text: string }
  | { t: 'hr' };

/** Text with bare web addresses made into links. */
function textWithLinks(text: string): Inline[] {
  return splitLinks(text).map((p) => (p.href ? { t: 'link', href: p.href, kids: [{ t: 'text', text: p.text }] } : { t: 'text', text: p.text }));
}

// Sticky patterns, tried at one position without copying the rest of the text. Emphasis
// stays within 1000 characters, so a note full of unmatched stars is still quick. Code
// spans are found by hand (codeSpans), not by a pattern: a pattern that tries every length
// of a run of backticks takes time in the square of the run (review of N11).
const STRONG = /(\*\*|__)(?=\S)([\s\S]{0,1000}?\S)\1/y;
const DEL = /~~(?=\S)([\s\S]{0,1000}?\S)~~/y;
const EM_STAR = /\*(?=\S)([\s\S]{0,1000}?\S)\*/y;
const EM_LINE = /_(?=\S)([\s\S]{0,1000}?\S)_(?!\w)/y;
const LINK = /\[([^\]\n]{1,500})\]\(\s*<?([^)\s>]{1,2000})>?\s*\)/y;
const at = (re: RegExp, src: string, i: number) => {
  re.lastIndex = i;
  return re.exec(src);
};

/** The longest code span, opening and closing backticks included. */
const MAX_CODE = 2000;

/**
 * Where each run of backticks closes: for the run starting at i, the end of the next run of
 * the same length within MAX_CODE characters. One pass over the text, then one look per run
 * (`next` keeps, for each run length, the nearest later run), so it stays linear.
 */
function codeSpans(src: string): Map<number, number> {
  const runs: { at: number; len: number }[] = [];
  for (let i = 0; i < src.length; i++) {
    if (src[i] !== '`') continue;
    let j = i;
    while (j < src.length && src[j] === '`') j++;
    runs.push({ at: i, len: j - i });
    i = j - 1;
  }
  const out = new Map<number, number>();
  const next = new Map<number, { at: number; len: number }>();
  for (let k = runs.length - 1; k >= 0; k--) {
    const r = runs[k];
    const close = next.get(r.len);
    if (close && close.at + close.len - r.at <= MAX_CODE) out.set(r.at, close.at + close.len);
    next.set(r.len, r);
  }
  return out;
}

/** A web address's host, or null. */
const hostOf = (href: string) => {
  try {
    return new URL(href).hostname.toLowerCase();
  } catch {
    return null;
  }
};
/** Link text that reads like an address: "bank.com", "https://bank.com/login", "www.x.org". */
const LOOKS_LIKE_ADDRESS = /^(?:[a-z][a-z0-9+.-]{0,20}:\/\/)?(?:www\.)?([a-z0-9-]{1,63}(?:\.[a-z0-9-]{1,63}){1,10})(?:[:/?#]|$)/i;
/**
 * The real host to show next to a link whose text names another address ("[mybank.com](https://evil.example)").
 * Undefined when the text is not an address, or is the same host.
 */
function shownHost(text: string, href: string): string | undefined {
  const t = text.trim().slice(0, 300);
  const m = LOOKS_LIKE_ADDRESS.exec(t);
  if (!m || !/[a-z]/i.test(m[1].split('.').at(-1)!)) return undefined;
  const real = hostOf(href);
  if (!real) return undefined;
  const said = m[1].toLowerCase().replace(/^www\./, '');
  return real === said || real === 'www.' + said ? undefined : real;
}

/** One line (or a paragraph's lines) of text: `code`, **strong**, *em* / _em_, ~~del~~, [text](https://…), bare addresses. */
export function inline(src: string, depth = 0): Inline[] {
  const out: Inline[] = [];
  const spans = src.includes('`') ? codeSpans(src) : null;
  let from = 0;
  let plain = '';
  const flush = (to: number) => {
    plain += src.slice(from, to);
    if (plain) out.push(...textWithLinks(plain));
    plain = '';
  };
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === '\\' && i + 1 < src.length && /[\\`*_~[\]()#>!-]/.test(src[i + 1])) {
      plain += src.slice(from, i) + src[i + 1];
      i += 2;
      from = i;
      continue;
    }
    let m: RegExpExecArray | null = null;
    let node: Inline | Inline[] | null = null;
    const codeEnd = c === '`' ? spans?.get(i) : undefined;
    if (c === '`' && codeEnd === undefined) {
      // A run of backticks with no closing run is plain text, all of it at once.
      while (i < src.length && src[i] === '`') i++;
      continue;
    }
    if (codeEnd !== undefined) {
      let len = 0;
      while (src[i + len] === '`') len++;
      const text = src.slice(i + len, codeEnd - len);
      m = [src.slice(i, codeEnd)] as unknown as RegExpExecArray;
      node = { t: 'code', text: text.length >= 2 && text.startsWith(' ') && text.endsWith(' ') && text.trim() ? text.slice(1, -1) : text };
    }    // Nested emphasis stops at a few levels: a note of a thousand stars must not take the page down.
    else if (depth < 6) {
      if ((c === '*' || c === '_') && (m = at(STRONG, src, i))) node = { t: 'strong', kids: inline(m[2], depth + 1) };
      else if (c === '~' && (m = at(DEL, src, i))) node = { t: 'del', kids: inline(m[1], depth + 1) };
      else if (c === '*' && (m = at(EM_STAR, src, i))) node = { t: 'em', kids: inline(m[1], depth + 1) };
      // _em_ only at a word's edge, so snake_case_names stay as they are.
      else if (c === '_' && !/\w/.test(src[i - 1] ?? '') && (m = at(EM_LINE, src, i))) node = { t: 'em', kids: inline(m[1], depth + 1) };
      else if (c === '[' && (m = at(LINK, src, i))) {
        const href = safeHref(m[2]);
        // A link to anything but a plain web address stays text (no javascript:, no data:).
        if (href) {
          const kids = inline(m[1], depth + 1).map((k): Inline => (k.t === 'link' ? { t: 'text', text: plainText(k.kids) } : k));
          // Text that names one address over a link to another: the real host is shown next to it.
          const host = shownHost(plainText(kids), href);
          node = { t: 'link', href, kids, ...(host ? { host } : {}) };
        } else node = inline(m[1], depth + 1);
      }
    }
    if (m && node) {
      flush(i);
      if (Array.isArray(node)) out.push(...node);
      else out.push(node);
      i += m[0].length;
      from = i;
      continue;
    }
    i++;
  }
  flush(src.length);
  return out;
}

const plainText = (kids: Inline[]): string => kids.map((k) => ('text' in k ? k.text : plainText(k.kids))).join('');

const HEADING = /^(#{1,6})[ \t]/;
const HR = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const FENCE = /^\s{0,3}(```|~~~)/;
const ITEM = /^\s{0,3}([-*+]|(\d{1,9})[.)])\s+/;
const QUOTE = /^\s{0,3}>\s?/;
/** A line longer than this is shown as plain text: no pattern is tried on it (review of N11). */
export const MAX_LINE = 2000;
/** A note larger than this is shown as plain text unless the reader asks for it formatted (Files.tsx). */
export const MAX_FORMATTED = 50_000;

/** A heading's text: "## Title ##" → "Title" (closing #s only after a space). Done by hand: no pattern backtracks over spaces. */
function headingText(rest: string): string {
  let end = rest.length;
  while (end > 0 && /\s/.test(rest[end - 1])) end--;
  let hashes = end;
  while (hashes > 0 && rest[hashes - 1] === '#') hashes--;
  if (hashes < end && (hashes === 0 || /\s/.test(rest[hashes - 1]))) end = hashes;
  return rest.slice(0, end).trim();
}

/** A list item's line: its number (for an ordered one) and its text. */
function itemOf(line: string): { ordered: boolean; n?: string; body: string } | null {
  const m = ITEM.exec(line);
  return m ? { ordered: m[2] !== undefined, n: m[2], body: line.slice(m[0].length) } : null;
}

/** A whole note, block by block. */
export function parseMarkdown(text: string, depth = 0): Block[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const out: Block[] = [];
  let para: string[] = [];
  const endPara = () => {
    if (para.length) out.push({ t: 'p', kids: inline(para.join('\n').trim(), 0) });
    para = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) {
      endPara();
      continue;
    }
    if (line.length > MAX_LINE) {
      endPara();
      out.push({ t: 'p', kids: [{ t: 'text', text: line }] });
      continue;
    }
    const fence = FENCE.exec(line);
    if (fence) {
      endPara();
      const body: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trimStart().startsWith(fence[1])) body.push(lines[i++]);
      out.push({ t: 'code', text: body.join('\n') });
      continue;
    }
    const h = HEADING.exec(line);
    if (h) {
      endPara();
      out.push({ t: 'h', level: h[1].length, kids: inline(headingText(line.slice(h[1].length))) });
      continue;
    }
    if (HR.test(line)) {
      endPara();
      out.push({ t: 'hr' });
      continue;
    }
    if (QUOTE.test(line)) {
      endPara();
      const body: string[] = [];
      while (i < lines.length && lines[i].length <= MAX_LINE && QUOTE.test(lines[i])) body.push(lines[i++].replace(QUOTE, ''));
      i--;
      // Quotes in quotes stop at a few levels, like emphasis.
      out.push(depth < 4 ? { t: 'quote', blocks: parseMarkdown(body.join('\n'), depth + 1) } : { t: 'p', kids: inline(body.join('\n')) });
      continue;
    }
    const first = itemOf(line);
    if (first) {
      endPara();
      const ordered = first.ordered;
      const list: Extract<Block, { t: 'list' }> = { t: 'list', ordered, start: ordered ? Number(first.n) : 1, items: [] };
      // Each item's lines are gathered first and read once (a line that goes on the item
      // above is added to its text, not read again with the lines before it).
      const raw: { lines: string[]; check?: boolean }[] = [];
      while (i < lines.length && lines[i].length <= MAX_LINE) {
        const m = itemOf(lines[i]);
        if (m && m.ordered === ordered) {
          let body = m.body;
          let check: boolean | undefined;
          const box = /^\[([ xX])\]\s+/.exec(body);
          if (box) {
            check = box[1] !== ' ';
            body = body.slice(box[0].length);
          }
          raw.push({ lines: [body], ...(check !== undefined ? { check } : {}) });
          i++;
        } else if (!m && lines[i].trim() && /^\s{2,}/.test(lines[i]) && raw.length) {
          raw[raw.length - 1].lines.push(lines[i].trim());
          i++;
        } else break;
      }
      i--;
      for (const r of raw) list.items.push({ kids: inline(r.lines.join('\n')), ...(r.check !== undefined ? { check: r.check } : {}) });
      out.push(list);
      continue;
    }
    para.push(line);
  }
  endPara();
  return out;
}
