// Game settings: one page per game with its password, players, links and guest links
// (mockup V1Players.dc.html; reasons in V1-SCOPE.md items 8 and 9, PRD §5.10).

import { useEffect, useState } from 'react';
import { guestLink, newGame, newGuestLink, newPlayer, playerLink, type Game, type GuestLink, type Player } from '../state/game';
import { randomId } from '../protocol/link';
import type { Session } from '../state/session';
import type { Store } from '../state/store';
import { useSession } from './Table';

interface Props {
  store: Store;
  games: Game[];
  current: Game | null;
  /** The game whose table is open right now, if any. */
  liveGameId: string | null;
  session: Session | null;
  error?: string;
  onDismissError: () => void;
  onSelect: (id: string) => void;
  onSave: (game: Game) => Promise<void>;
  onRemove: (game: Game) => Promise<void>;
  onChangeFolder: () => Promise<void>;
  onOpenTable: () => void;
}

const base = () => location.origin + location.pathname;

export function GameSettings(p: Props) {
  const { store, games, current: game } = p;
  useSession(p.session);
  const [picker, setPicker] = useState(false);
  const [creating, setCreating] = useState(games.length === 0);
  const [removing, setRemoving] = useState(false);
  const readOnly = store.readOnly;
  const liveHere = !!game && p.liveGameId === game.id;
  const otherLive = p.liveGameId !== null && !liveHere;

  useEffect(() => {
    if (games.length === 0) setCreating(true);
  }, [games.length]);

  useEffect(() => {
    if (!picker) return;
    const close = () => setPicker(false);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [picker]);

  const create = async (name: string) => {
    const g = newGame(name);
    await p.onSave(g);
    p.onSelect(g.id);
    setCreating(false);
  };

  return (
    <div className="settings-page">
      <header className="topbar">
        <span className="game">{game?.name ?? 'Table'}</span>
        <span className="grow" />
        {game && (
          <div className="switch" role="tablist">
            <button role="tab" aria-selected={false} data-act="open-table" disabled={otherLive} title={otherLive ? 'End the session of the other game first' : undefined} onClick={p.onOpenTable}>🎲 Table</button>
            <button role="tab" aria-selected className="on">⚙ Game settings</button>
          </div>
        )}
      </header>
      <main className="settings">
        {p.error && <div className="banner bad">{p.error} <button className="quiet" onClick={p.onDismissError}>Dismiss</button></div>}
        {readOnly && (
          <div className="banner">
            This folder was saved by a newer version of the app (format {store.formatVersion}). It is shown read-only here so nothing gets damaged. Reload the page to get the current version.
          </div>
        )}

        <div className="title-row">
          <h1>Game settings{game ? ' ·' : ''}</h1>
          {game && (
            <div className="picker" onClick={(e) => e.stopPropagation()}>
              <button className="picker-btn" data-act="picker" onClick={() => setPicker(!picker)}>{game.name} ▾</button>
              {picker && (
                <div className="popover down">
                  {games.map((g) => (
                    <button key={g.id} className={'item' + (g.id === game.id ? ' current' : '')} onClick={() => { p.onSelect(g.id); setPicker(false); }}>
                      {g.name}{g.id === game.id ? ' ✓' : ''}{g.id === p.liveGameId ? ' · live' : ''}
                    </button>
                  ))}
                  <hr />
                  <button className="item accent" data-act="new-game" disabled={readOnly} onClick={() => { setCreating(true); setPicker(false); }}>+ New game</button>
                </div>
              )}
            </div>
          )}
          <span className="grow" />
          {game && !readOnly && (
            <button className="danger-btn" data-act="remove-game" disabled={liveHere} title={liveHere ? 'End the session first' : undefined} onClick={() => setRemoving(true)}>🗑 Remove game…</button>
          )}
        </div>

        {creating && <NewGame first={games.length === 0} onCreate={create} onCancel={games.length ? () => setCreating(false) : undefined} />}
        {removing && game && (
          <RemoveGame
            game={game}
            onCancel={() => setRemoving(false)}
            onRemove={async () => { await p.onRemove(game); setRemoving(false); }}
          />
        )}

        {game && !creating && (
          <p className="dim">
            Each game has its own password, players and links. There are no sessions to set up: open the Table to play.
            {liveHere && <b> The table is open now.</b>}
          </p>
        )}

        <section className="rowbox" data-section="storage">
          <span className="label">📁 STORAGE FOLDER</span>
          <span className="mono grow" title="The browser only tells a page the folder's name, not its full path.">{store.folderName}/</span>
          <span className="faint small">all games and settings · format v{store.formatVersion}</span>
          <button className="quiet" disabled={p.liveGameId !== null} title={p.liveGameId ? 'End the session first' : undefined} onClick={() => void p.onChangeFolder().catch(() => undefined)}>Change folder…</button>
        </section>

        {game && !creating && (
          <>
            <Password game={game} readOnly={readOnly} live={liveHere} onSave={p.onSave} />
            <Players game={game} readOnly={readOnly} session={liveHere ? p.session : null} onSave={p.onSave} />
            <Guests game={game} readOnly={readOnly} onSave={p.onSave} />
          </>
        )}
      </main>
    </div>
  );
}

function NewGame(p: { first: boolean; onCreate: (name: string) => Promise<void>; onCancel?: () => void }) {
  const [name, setName] = useState('');
  return (
    <form className="rowbox form" data-section="new-game" onSubmit={(e) => { e.preventDefault(); if (name.trim()) void p.onCreate(name); }}>
      <span className="label">{p.first ? 'CREATE YOUR FIRST GAME' : 'NEW GAME'}</span>
      <input className="grow" autoFocus value={name} maxLength={60} placeholder="Name of the game, for example Samosbor 2" onChange={(e) => setName(e.target.value)} />
      <button className="primary small-btn" disabled={!name.trim()}>Create</button>
      {p.onCancel && <button type="button" className="quiet" onClick={p.onCancel}>Cancel</button>}
    </form>
  );
}

/** "Are you sure?": removing a game ends all of its links, so it must not happen by a slip. */
function RemoveGame(p: { game: Game; onCancel: () => void; onRemove: () => Promise<void> }) {
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const n = p.game.players.length;
  return (
    <div className="overlay" onClick={p.onCancel}>
      <form
        className="card narrow dialog"
        role="dialog"
        aria-label="Remove game"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          if (typed.trim() !== p.game.name) return;
          setBusy(true);
          p.onRemove().catch((err: Error) => { setError(err.message); setBusy(false); });
        }}
      >
        <h1>Remove “{p.game.name}”?</h1>
        <p className="dim">
          Are you sure? The links of its {n} {n === 1 ? 'player' : 'players'} and all its guest links stop working, and the game disappears from this list.
        </p>
        <p className="dim">
          Its files are not erased: they are moved to the “removed” folder inside your storage folder, in case this was a mistake.
        </p>
        <label className="stack">Type the game’s name to confirm
          <input autoFocus value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={p.game.name} />
        </label>
        {error && <div className="warn">{error}</div>}
        <div className="row end">
          <button type="button" onClick={p.onCancel}>Cancel</button>
          <button className="danger-btn solid" data-act="remove-game-yes" disabled={busy || typed.trim() !== p.game.name}>Remove game</button>
        </div>
      </form>
    </div>
  );
}

function Password(p: { game: Game; readOnly: boolean; live: boolean; onSave: (g: Game) => Promise<void> }) {
  const [shown, setShown] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  return (
    <section className="rowbox" data-section="password">
      <span className="label">🔒 ROOM PASSWORD</span>
      {editing === null ? (
        <>
          <span className="mono grow">{shown ? p.game.password : '•'.repeat(Math.min(12, p.game.password.length))}</span>
          <button className="quiet" onClick={() => setShown(!shown)}>{shown ? 'Hide' : '👁 Show'}</button>
          {/* The open table lives in the room of the current password, so it cannot change under it. */}
          {!p.readOnly && <button className="quiet" data-act="change-password" disabled={p.live} title={p.live ? 'End the session first: a new password means a new room' : undefined} onClick={() => setEditing(p.game.password)}>✎ Change</button>}
        </>
      ) : (
        <form className="grow form" onSubmit={(e) => { e.preventDefault(); if (editing.trim()) { void p.onSave({ ...p.game, password: editing.trim() }); setEditing(null); } }}>
          <input className="grow mono" autoFocus value={editing} maxLength={60} onChange={(e) => setEditing(e.target.value)} />
          <span className="faint small">The password is part of every link, so nobody types it. Changing it makes all current links stop working: send everyone their new link.</span>
          <button className="primary small-btn" disabled={!editing.trim()}>Save</button>
          <button type="button" className="quiet" onClick={() => setEditing(null)}>Cancel</button>
        </form>
      )}
    </section>
  );
}

function CopyButton({ text, label = '⧉ Copy link' }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      className="quiet"
      data-link={text}
      onClick={() => {
        void navigator.clipboard.writeText(text).catch(() => undefined);
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
    >
      {done ? 'Copied ✓' : label}
    </button>
  );
}

function status(p: Player, session: Session | null): { text: string; live: boolean } {
  if (session?.roster.has(p.id)) return { text: 'in the session now', live: true };
  if (!p.lastSeen) return { text: 'never joined yet', live: false };
  return { text: 'last seen ' + new Date(p.lastSeen).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }), live: false };
}

function Players(p: { game: Game; readOnly: boolean; session: Session | null; onSave: (g: Game) => Promise<void> }) {
  const { game } = p;
  const [menu, setMenu] = useState<string | null>(null);
  const [adding, setAdding] = useState('');
  const set = (players: Player[]) => p.onSave({ ...game, players });

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [menu]);

  return (
    <section data-section="players">
      <div className="label">👥 PLAYERS AND LINKS</div>
      <p className="dim small">Each player has their own link. It stays the same for every session of this game, so you send it once.</p>
      <div className="list">
        {game.players.map((pl) => {
          const st = status(pl, p.session);
          return (
            <div className="line" key={pl.id} data-player={pl.name}>
              <input
                className="name"
                defaultValue={pl.name}
                key={pl.name}
                disabled={p.readOnly}
                maxLength={40}
                aria-label="Player name"
                onBlur={(e) => {
                  const name = e.target.value.trim();
                  if (name && name !== pl.name) void set(game.players.map((x) => (x.id === pl.id ? { ...x, name } : x)));
                  else e.target.value = pl.name;
                }}
              />
              <span className={'status small' + (st.live ? ' live' : '')}>{st.live ? '● ' : ''}{st.text}</span>
              <span className="grow" />
              <CopyButton text={playerLink(base(), game, pl)} />
              {!p.readOnly && (
                <div className="picker" onClick={(e) => e.stopPropagation()}>
                  <button className="quiet" aria-label={`More for ${pl.name}`} onClick={() => setMenu(menu === pl.id ? null : pl.id)}>⋮</button>
                  {menu === pl.id && (
                    <div className="popover down right">
                      <button className="item" data-act="new-link" onClick={() => { void set(game.players.map((x) => (x.id === pl.id ? { ...x, key: randomId(12) } : x))); setMenu(null); }}>
                        ↻ Make a new link (the old one stops working)
                      </button>
                      <button className="item danger" data-act="remove-player" onClick={() => { void set(game.players.filter((x) => x.id !== pl.id)); setMenu(null); }}>
                        Remove {pl.name} from the game
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
        {game.players.length === 0 && <div className="faint small">No players yet.</div>}
      </div>
      {!p.readOnly && (
        <form className="form add" onSubmit={(e) => { e.preventDefault(); if (adding.trim()) { void set([...game.players, newPlayer(adding)]); setAdding(''); } }}>
          <input value={adding} maxLength={40} placeholder="Player’s name" aria-label="New player’s name" onChange={(e) => setAdding(e.target.value)} />
          <button className="quiet" data-act="add-player" disabled={!adding.trim()}>+ Add player</button>
          <span className="faint small">(creates a new link)</span>
        </form>
      )}
    </section>
  );
}

function Guests(p: { game: Game; readOnly: boolean; onSave: (g: Game) => Promise<void> }) {
  const { game } = p;
  const set = (guestLinks: GuestLink[]) => p.onSave({ ...game, guestLinks });
  const change = (id: string, c: Partial<GuestLink>) => set(game.guestLinks.map((g) => (g.id === id ? { ...g, ...c } : g)));
  return (
    <section data-section="guests">
      <div className="label">🎟 GUEST LINKS · for someone not on the player list</div>
      <div className="list">
        {game.guestLinks.map((g, i) => (
          <div className="line" key={g.id} data-guest={g.id}>
            <span>Guest link {i + 1}</span>
            <label className="inline small">joins as
              <select value={g.role} disabled={p.readOnly} onChange={(e) => void change(g.id, { role: e.target.value as GuestLink['role'] })}>
                <option value="player">Player</option>
                <option value="watch">Watch only</option>
              </select>
            </label>
            <label className="inline small">valid
              <select value={g.valid} disabled={p.readOnly} onChange={(e) => void change(g.id, { valid: e.target.value as GuestLink['valid'] })}>
                <option value="session">This session</option>
                <option value="revoked">Until revoked</option>
              </select>
            </label>
            <span className="grow" />
            <CopyButton text={guestLink(base(), game, g)} />
            {!p.readOnly && <button className="quiet dimmed" data-act="revoke" onClick={() => void set(game.guestLinks.filter((x) => x.id !== g.id))}>Revoke</button>}
          </div>
        ))}
      </div>
      {!p.readOnly && <button className="quiet" data-act="add-guest" onClick={() => void set([...game.guestLinks, newGuestLink()])}>+ Create guest link</button>}
      <p className="faint small">
        Joins as Player (talks and is seen) or Watch only. “This session” links stop working when you end the session. A guest picks their own name; several people can use one link.
      </p>
    </section>
  );
}
