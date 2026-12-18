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

/** Takes trailing punctuation off an address, keeping a closing bracket that has its opening one inside. */
function trim(url: string): string {
  for (;;) {
    const last = url.at(-1)!;
    const open = PAIRS[last];
    if (TRAILING.test(last)) url = url.slice(0, -1);
    else if (open && count(url, open) < count(url, last)) url = url.slice(0, -1);
    else return url;
  }
}
const count = (s: string, c: string) => s.split(c).length - 1;

/** A plain http(s) address the browser reads the same way; null for anything else. */
function href(url: string): string | null {
  try {
    const u = new URL(url);
    return (u.protocol === 'http:' || u.protocol === 'https:') && u.hostname ? u.href : null;
  } catch {
    return null;
  }
}

export function splitLinks(text: string): TextPiece[] {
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
    const link = url.length > 'https://'.length ? href(url) : null;
    if (!link) continue;
    plain(m.index);
    out.push({ text: url, href: link });
    at = m.index + url.length;
  }
  plain(text.length);
  return out;
}
