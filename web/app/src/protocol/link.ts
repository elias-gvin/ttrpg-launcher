// What a join link carries. Everything sits in the fragment (after "#"), which browsers
// do not send to the web host, so the room password never reaches the host's logs
// (PRD §5.4).

export interface JoinLink {
  /** Room name on the signalling server. */
  room: string;
  /** Room password; absent when the GM gives it separately. */
  password?: string;
  /** Game name shown in the top bar. */
  game?: string;
  /** Name the GM filled in for this player. */
  name?: string;
  /** Fixed player ID from a personal link (arrives with Game settings, M2). */
  id?: string;
  /** Development aids: fake camera, and join without the join screen. */
  fake?: boolean;
  auto?: boolean;
}

/** The SDK replaces anything outside letters, digits and "_" in room and stream IDs. */
export function cleanId(text: string): string {
  return text.replace(/[^A-Za-z0-9_]/g, '_');
}

export function parseLink(hash: string): JoinLink | null {
  const p = new URLSearchParams(hash.replace(/^#/, ''));
  const room = p.get('room');
  if (!room) return null;
  const link: JoinLink = { room: cleanId(room) };
  const password = p.get('pass');
  if (password) link.password = password;
  const game = p.get('game');
  if (game) link.game = game;
  const name = p.get('name');
  if (name) link.name = name;
  const id = p.get('id');
  if (id) link.id = cleanId(id);
  if (p.get('fake') === '1') link.fake = true;
  if (p.get('auto') === '1') link.auto = true;
  return link;
}

export function buildLink(base: string, link: JoinLink): string {
  const p = new URLSearchParams();
  p.set('room', link.room);
  if (link.password) p.set('pass', link.password);
  if (link.game) p.set('game', link.game);
  if (link.name) p.set('name', link.name);
  if (link.id) p.set('id', link.id);
  if (link.fake) p.set('fake', '1');
  if (link.auto) p.set('auto', '1');
  return base.replace(/#.*$/, '') + '#' + p.toString();
}

export function randomId(length = 8): string {
  const alphabet = 'abcdefghijkmnpqrstuvwxyz23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
}
