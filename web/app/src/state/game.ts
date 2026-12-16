// A game as it is saved in the GM's storage folder, and the rules for who may join it.
// Pure data and functions; no browser APIs, so everything here is unit-tested.

import { buildLink, randomId, type JoinLink } from '../protocol/link';

/**
 * Version of the file layout in the storage folder. Raised on any change older code
 * cannot read. Why it exists (GM, 2026-12-16): so future breaking changes can be
 * detected and old games upgraded instead of corrupted (PRD §5.10).
 */
export const FORMAT_VERSION = 1;

export interface Player {
  /** Fixed ID; also the player's stream ID, so OBS and the GM address them the same way every session. */
  id: string;
  /** Secret in the personal link. "New link" changes it, which stops the old link. */
  key: string;
  name: string;
  /** ISO time the player was last let into a session. */
  lastSeen?: string;
}

export interface GuestLink {
  id: string;
  key: string;
  /** player: talks and is seen. watch: watches and listens only. */
  role: 'player' | 'watch';
  /** session: deleted when the session ends. revoked: valid until the GM revokes it. */
  valid: 'session' | 'revoked';
}

export interface Game {
  formatVersion: number;
  /** Folder name inside the storage folder. */
  id: string;
  name: string;
  room: string;
  password: string;
  /** The GM's stream ID. Player links carry it, so pages know whose word counts. */
  gmId: string;
  players: Player[];
  guestLinks: GuestLink[];
  createdAt: string;
}

/** Folder-safe name: letters and digits of any alphabet, the rest becomes "-". */
export function slug(name: string): string {
  const s = name.trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '');
  return (s || 'game').slice(0, 40);
}

export function newGame(name: string, now = new Date()): Game {
  return {
    formatVersion: FORMAT_VERSION,
    id: `${slug(name)}-${randomId(4)}`,
    name: name.trim(),
    room: 'table_' + randomId(10),
    password: randomId(12),
    gmId: 'gm_' + randomId(8),
    players: [],
    guestLinks: [],
    createdAt: now.toISOString(),
  };
}

export function newPlayer(name: string): Player {
  return { id: 'p_' + randomId(8), key: randomId(12), name: name.trim() };
}

export function newGuestLink(): GuestLink {
  return { id: randomId(6), key: randomId(12), role: 'player', valid: 'session' };
}

function common(game: Game): JoinLink {
  return { room: game.room, password: game.password, game: game.name, gm: game.gmId };
}

export function playerLink(base: string, game: Game, p: Player): string {
  return buildLink(base, { ...common(game), id: p.id, key: p.key, name: p.name });
}

export function guestLink(base: string, game: Game, g: GuestLink): string {
  return buildLink(base, { ...common(game), guest: g.id, key: g.key, role: g.role === 'watch' ? 'watch' : undefined });
}

/** The link the GM's own page joins with. */
export function gmLink(game: Game, gmName: string): JoinLink {
  return { room: game.room, password: game.password, game: game.name, id: game.gmId, name: gmName };
}

export interface Hello {
  /** Stream ID of the page that asks to be let in. */
  from: string;
  key: string;
  name: string;
  /** Guest link ID, when the page came through a guest link. */
  guest?: string;
}

export type Admission =
  | { ok: true; name: string; role: 'player' | 'watch'; playerId?: string }
  | { ok: false; reason: 'link' | 'removed' };

/**
 * The GM's page decides who is let in. A personal link must match a player's ID and
 * current key; a guest link must exist and match its key. Someone the GM removed stays
 * out until the table is opened again.
 */
export function admit(game: Game, removed: ReadonlySet<string>, hello: Hello): Admission {
  if (removed.has(hello.from)) return { ok: false, reason: 'removed' };
  const name = hello.name.trim().slice(0, 40);
  if (hello.guest) {
    const g = game.guestLinks.find((x) => x.id === hello.guest && x.key === hello.key);
    // A guest's stream ID must not be a player's or the GM's.
    if (!g || hello.from === game.gmId || game.players.some((p) => p.id === hello.from)) {
      return { ok: false, reason: 'link' };
    }
    return { ok: true, name: name || 'Guest', role: g.role };
  }
  const p = game.players.find((x) => x.id === hello.from && x.key === hello.key);
  if (!p) return { ok: false, reason: 'link' };
  return { ok: true, name: name || p.name, role: 'player', playerId: p.id };
}

/** What the end of a session does to the saved game. */
export function afterSession(game: Game): Game {
  return { ...game, guestLinks: game.guestLinks.filter((g) => g.valid !== 'session') };
}
