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
  | { t: 'link'; href: string; kids: Inline[] };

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
// stays within MAX_SPAN characters, so a note full of unmatched stars is still quick.
const CODE = /(`+)([^`][\s\S]{0,2000}?)\1(?!`)/y;
const STRONG = /(\*\*|__)(?=\S)([\s\S]{0,1000}?\S)\1/y;
const DEL = /~~(?=\S)([\s\S]{0,1000}?\S)~~/y;
const EM_STAR = /\*(?=\S)([\s\S]{0,1000}?\S)\*/y;
const EM_LINE = /_(?=\S)([\s\S]{0,1000}?\S)_(?!\w)/y;
const LINK = /\[([^\]\n]{1,500})\]\(\s*<?([^)\s>]{1,2000})>?\s*\)/y;
const at = (re: RegExp, src: string, i: number) => {
  re.lastIndex = i;
  return re.exec(src);
};

/** One line (or a paragraph's lines) of text: `code`, **strong**, *em* / _em_, ~~del~~, [text](https://…), bare addresses. */
export function inline(src: string, depth = 0): Inline[] {
  const out: Inline[] = [];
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
    if (c === '`' && (m = at(CODE, src, i))) node = { t: 'code', text: m[2].replace(/^ (.*) $/, '$1') };
    // Nested emphasis stops at a few levels: a note of a thousand stars must not take the page down.
    else if (depth < 6) {
      if ((c === '*' || c === '_') && (m = at(STRONG, src, i))) node = { t: 'strong', kids: inline(m[2], depth + 1) };
      else if (c === '~' && (m = at(DEL, src, i))) node = { t: 'del', kids: inline(m[1], depth + 1) };
      else if (c === '*' && (m = at(EM_STAR, src, i))) node = { t: 'em', kids: inline(m[1], depth + 1) };
      // _em_ only at a word's edge, so snake_case_names stay as they are.
      else if (c === '_' && !/\w/.test(src[i - 1] ?? '') && (m = at(EM_LINE, src, i))) node = { t: 'em', kids: inline(m[1], depth + 1) };
      else if (c === '[' && (m = at(LINK, src, i))) {
        const href = safeHref(m[2]);
        // A link to anything but a plain web address stays text (no javascript:, no data:).
        node = href
          ? { t: 'link', href, kids: inline(m[1], depth + 1).map((k): Inline => (k.t === 'link' ? { t: 'text', text: plainText(k.kids) } : k)) }
          : inline(m[1], depth + 1);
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

const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const HR = /^\s{0,3}([-*_])(\s*\1){2,}\s*$/;
const FENCE = /^\s{0,3}(```|~~~)/;
const ITEM = /^\s{0,3}([-*+]|(\d{1,9})[.)])\s+(.*)$/;
const QUOTE = /^\s{0,3}>\s?(.*)$/;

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
      out.push({ t: 'h', level: h[1].length, kids: inline(h[2]) });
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
      while (i < lines.length && QUOTE.test(lines[i])) body.push(QUOTE.exec(lines[i++])![1]);
      i--;
      // Quotes in quotes stop at a few levels, like emphasis.
      out.push(depth < 4 ? { t: 'quote', blocks: parseMarkdown(body.join('\n'), depth + 1) } : { t: 'p', kids: inline(body.join('\n')) });
      continue;
    }
    const item = ITEM.exec(line);
    if (item) {
      endPara();
      const ordered = item[2] !== undefined;
      const list: Extract<Block, { t: 'list' }> = { t: 'list', ordered, start: ordered ? Number(item[2]) : 1, items: [] };
      while (i < lines.length) {
        const m = ITEM.exec(lines[i]);
        if (m && (m[2] !== undefined) === ordered) {
          let body = m[3];
          let check: boolean | undefined;
          const box = /^\[([ xX])\]\s+(.*)$/.exec(body);
          if (box) {
            check = box[1] !== ' ';
            body = box[2];
          }
          list.items.push({ kids: inline(body), ...(check !== undefined ? { check } : {}) });
          i++;
        } else if (!m && lines[i].trim() && /^\s{2,}/.test(lines[i]) && list.items.length) {
          // A line that goes on the item above.
          const last = list.items[list.items.length - 1];
          last.kids = inline(plainSource(last.kids) + '\n' + lines[i].trim());
          i++;
        } else break;
      }
      i--;
      out.push(list);
      continue;
    }
    para.push(line);
  }
  endPara();
  return out;
}

/** Puts a parsed line back into source text, for the rare item that goes on over two lines. */
function plainSource(kids: Inline[]): string {
  return kids.map((k) => {
    switch (k.t) {
      case 'text': return k.text;
      case 'code': return '`' + k.text + '`';
      case 'strong': return '**' + plainSource(k.kids) + '**';
      case 'em': return '*' + plainSource(k.kids) + '*';
      case 'del': return '~~' + plainSource(k.kids) + '~~';
      case 'link': return `[${plainSource(k.kids)}](${k.href})`;
    }
  }).join('');
}
