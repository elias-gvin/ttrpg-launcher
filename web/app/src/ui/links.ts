// Web addresses in chat messages (N4). The text is cut into plain pieces and links, which
// the chat renders as React elements: nothing in a message is ever read as HTML. No
// previews: a preview would make every reader's browser fetch a page somebody else chose.

export interface TextPiece {
  text: string;
  /** Present when this piece is a web address. */
  href?: string;
}

const URL_RE = /https?:\/\/[^\s<>"]+/gi;
/** Punctuation that ends a sentence rather than an address: "see https://x.org." */
const TRAILING = /[.,;:!?'"*_~]$/;
const PAIRS: Record<string, string> = { ')': '(', ']': '[', '}': '{' };

/**
 * Takes trailing punctuation off an address, keeping a closing bracket that has its opening
 * one inside. The brackets are counted once and the counts kept up to date as characters
 * come off, so an address ending in 40,000 ")" is still quick (review of N11).
 */
function trim(url: string): string {
  const opens: Record<string, number> = { '(': 0, '[': 0, '{': 0 };
  const closes: Record<string, number> = { ')': 0, ']': 0, '}': 0 };
  for (const c of url) {
    if (c in opens) opens[c]++;
    else if (c in closes) closes[c]++;
  }
  let end = url.length;
  while (end > 0) {
    const last = url[end - 1];
    const open = PAIRS[last];
    if (TRAILING.test(last)) end--;
    else if (open && opens[open] < closes[last]) {
      closes[last]--;
      end--;
    } else break;
  }
  return url.slice(0, end);
}

/**
 * Characters that change the direction text is shown in: with them a link can show one
 * address and lead to another ("moc.knab" read backwards), so such text gets no links.
 */
const BIDI = /[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/;

/**
 * A plain http(s) address the browser reads the same way; null for anything else. Also
 * null with a user name or password in it: "https://yourbank.com@evil.example/" leads to
 * evil.example, which is the trick it is used for.
 */
export function safeHref(url: string): string | null {
  if (BIDI.test(url)) return null;
  try {
    const u = new URL(url);
    return (u.protocol === 'http:' || u.protocol === 'https:') && u.hostname && !u.username && !u.password ? u.href : null;
  } catch {
    return null;
  }
}

export function splitLinks(text: string): TextPiece[] {
  // Direction marks anywhere in the message can move the shown address around: plain text.
  if (BIDI.test(text)) return text ? [{ text }] : [];
  const out: TextPiece[] = [];
  let at = 0;
  const plain = (to: number) => {
    if (to <= at) return;
    const prev = out.at(-1);
    if (prev && !prev.href) prev.text += text.slice(at, to);
    else out.push({ text: text.slice(at, to) });
  };
  for (const m of text.matchAll(URL_RE)) {
    const url = trim(m[0]);
    const link = url.length > 'https://'.length ? safeHref(url) : null;
    if (!link) continue;
    plain(m.index);
    out.push({ text: url, href: link });
    at = m.index + url.length;
  }
  plain(text.length);
  return out;
}
