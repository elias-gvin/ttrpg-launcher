// "Report a problem" (N8, GM 2026-12-17 23:57): a letter the person sends from their own
// mail program, already filled in with what helps to find the problem. Why a mail link:
// no server of ours and no third party sees anything; the person reads what goes out.

import { PROTOCOL } from '../protocol/messages';
import { APP_VERSION } from '../state/store';

import { config } from '../config';

export function destinations(input = config.feedback) {
  let url = '';
  try {
    const target = new URL(input?.url ?? '');
    if (target.protocol === 'https:' && !target.username && !target.password) url = target.href;
  } catch { /* No website configured. */ }
  const email = input?.email ?? '';
  return { url, email: /^[\w.+-]+@[\w.-]+\.[a-z]+$/i.test(email) ? email : '' };
}

export const { email: FEEDBACK_EMAIL, url: FEEDBACK_URL } = destinations();

export function screenshotType(file: Pick<File, 'type' | 'size'>) {
  if (file.size < 1 || file.size > 10 * 1024 * 1024) return;
  return file.type === 'image/png' ? 'png' : file.type === 'image/jpeg' ? 'jpg'
    : file.type === 'image/webp' ? 'webp' : undefined;
}

export interface Report {
  subject: string;
  body: string;
}

/** The letter: what happened as the person typed it (or room for it), app version, browser, role. */
export function report(role: string, userAgent: string, now = new Date(), what = ''): Report {
  const typed = what.trim();
  return {
    subject: `TTRPG.Ninja: a problem (app ${APP_VERSION})`,
    body: [
      'What happened:',
      ...(typed ? [typed, ''] : ['', '', '']),
      '---',
      `App: ${APP_VERSION} (protocol ${PROTOCOL})`,
      `Role: ${role}`,
      `Browser: ${userAgent}`,
      `Time: ${now.toISOString()}`,
    ].join('\n'),
  };
}

/** A mailto: link for the letter (RFC 6068: lines end in CRLF, everything percent-encoded). */
export function mailto(to: string, r: Report): string {
  const enc = (s: string) => encodeURIComponent(s.replace(/\r?\n/g, '\r\n'));
  return `mailto:${encodeURIComponent(to).replace(/%40/g, '@')}?subject=${enc(r.subject)}&body=${enc(r.body)}`;
}
