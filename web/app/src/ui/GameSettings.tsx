// Game settings: one page per game with its password, players, links and guest links
// (mockup V1Players.dc.html; reasons in V1-SCOPE.md items 8 and 9, PRD §5.10).

import { useEffect, useRef, useState } from 'react';
import { guestLink, newGame, newGuestKey, newPlayer, playerLink, REC, recordingLink, savesLog, type Game, type Player } from '../state/game';
import { randomId, type RecChoices, type RecShow } from '../protocol/link';
import { isQuality, QUALITIES } from '../rtc/quality';
import type { Session } from '../state/session';
import type { Store } from '../state/store';
import { pickAvatar } from './avatar';
import { ReportProblem } from './Report';
import { Avatar } from './Tile';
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
  /** Ends the running session for everyone. */
  onEndSession: () => void;
  onResetLinks: (game: Game) => Promise<void>;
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
        {/* The folder is the workspace for all games, so it sits above any one game (GM, 2026-12-16). */}
        <span className="workspace" data-section="storage">
          <span className="label">📁 WORKSPACE</span>
          <span className="mono" title="The folder where all games and settings are saved. The browser only tells a page the folder's name, not its full path.">{store.folderName}/</span>
          <span className="faint small">format v{store.formatVersion}</span>
          <button className="quiet" disabled={p.liveGameId !== null} title={p.liveGameId ? 'End the session first' : undefined} onClick={() => void p.onChangeFolder().catch(() => undefined)}>Change folder…</button>
        </span>
        <span className="grow" />
        {game && (
          <div className="switch" role="tablist">
            <button role="tab" aria-selected={false} data-act="open-table" disabled={!liveHere} title={liveHere ? undefined : 'Press Start session first'} onClick={p.onOpenTable}>🎲 Table</button>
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
          <h1>{creating ? 'New game' : `Game settings${game ? ' ·' : ''}`}</h1>
          {/* While a new game is being named, the current one is out of the picture: no picker, no Remove (GM, 2026-12-17). */}
          {game && !creating && (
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
          {game && !readOnly && !creating && (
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
            Each game has its own players and links. There are no sessions to set up: press Start session to play.
            {liveHere && <b> The table is open now.</b>}
          </p>
        )}

        {game && !creating && (
          <>
            <Start game={game} fallbackName={store.gmName} readOnly={readOnly} liveHere={liveHere} otherLive={otherLive} onSave={p.onSave} onStart={p.onOpenTable} onEnd={p.onEndSession} />
            <Players game={game} readOnly={readOnly} session={liveHere ? p.session : null} onSave={p.onSave} />
            <Guests game={game} readOnly={readOnly} onSave={p.onSave} />
            <Recording game={game} readOnly={readOnly} onSave={p.onSave} />
            <GameLog game={game} readOnly={readOnly} session={liveHere ? p.session : null} onSave={p.onSave} />
            <PrivateMessages game={game} readOnly={readOnly} onSave={p.onSave} />
            <VideoQuality game={game} readOnly={readOnly} onSave={p.onSave} />
            {/* Keyed by game: a colour pick still waiting to be saved goes to its own game when another is opened. */}
            <Look key={game.id} game={game} readOnly={readOnly} onSave={p.onSave} />
            <Trying game={game} readOnly={readOnly} onSave={p.onSave} />
            {!readOnly && <ResetLinks live={liveHere} onReset={() => p.onResetLinks(game)} />}
          </>
        )}
        <ReportProblem role="GM (Game settings)" />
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

/** The GM's name in this game and the one button that opens the table. */
function Start(p: { game: Game; fallbackName: string; readOnly: boolean; liveHere: boolean; otherLive: boolean; onSave: (g: Game) => Promise<void>; onStart: () => void; onEnd: () => void }) {
  const name = p.game.gmName || p.fallbackName;
  const [asking, setAsking] = useState(false);
  return (
    <section className="rowbox start" data-section="start">
      <span className="label">🎭 YOU, THE GM</span>
      <Avatar name={name} image={p.game.gmAvatar} />
      <input
        className="gm-name"
        key={name}
        defaultValue={name}
        disabled={p.readOnly}
        maxLength={40}
        aria-label="Your name in this game"
        placeholder="Your name in this game"
        onBlur={(e) => {
          const v = e.target.value.trim();
          if (v && v !== name) void p.onSave({ ...p.game, gmName: v });
          else e.target.value = name;
        }}
      />
      {/* Same wording and buttons as on a player's join screen, so both sides look alike. */}
      {!p.readOnly && (
        <span className="avatar-pick small dim">
          Picture when your camera is off
          <button type="button" className="quiet" data-act="gm-avatar" onClick={() => void pickAvatar().then((a) => { if (a) void p.onSave({ ...p.game, gmAvatar: a }); })}>{p.game.gmAvatar ? 'Change…' : 'Choose…'}</button>
          {p.game.gmAvatar && <button type="button" className="quiet dimmed" onClick={() => void p.onSave({ ...p.game, gmAvatar: undefined })}>Remove</button>}
        </span>
      )}
      <span className="grow" />
      <span className="faint small start-note">
        {p.liveHere ? 'The session is running. A new name or picture shows to everyone at once.' : 'Until you start, players, guests and spectators see “The game has not started yet”.'}
      </span>
      {/* While the session runs: both the way back to the table and the way to end it
          (GM, 2026-12-17: "I have a button to end the game, but not the button to jump there. I'd prefer having 2"). */}
      {!p.liveHere ? (
        <button className="primary start-btn" data-act="start-session" disabled={p.otherLive} title={p.otherLive ? 'End the session of the other game first' : undefined} onClick={p.onStart}>
          ▶ Start session
        </button>
      ) : !asking ? (
        <span className="end-ask">
          <button className="primary start-btn" data-act="go-table" onClick={p.onStart}>🎲 Go to the table</button>
          <button className="danger-btn start-btn" data-act="end-session" onClick={() => setAsking(true)}>■ End session…</button>
        </span>
      ) : (
        <span className="end-ask">
          <span className="small">End the session for everyone?</span>
          <button onClick={() => setAsking(false)}>Cancel</button>
          <button className="danger-btn solid" data-act="end-session-yes" onClick={() => { setAsking(false); p.onEnd(); }}>End session</button>
        </span>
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
  // Only "in the session" is shown (GM, 2026-12-16: "never joined yet" and dates are
  // excessive). lastSeen is still saved with the player.
  return session?.roster.has(p.id) ? { text: 'in the session', live: true } : { text: '', live: false };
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
                        ↻ Replace link (the old one stops working)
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
  const [replaced, setReplaced] = useState<string | null>(null);
  const rows = [
    { id: 'guest', title: '🎟 Guest player link', text: 'For someone not on the player list. They talk and are seen, and their name gets “(Guest)” at the end.' },
    { id: 'watch', title: '👁 Spectator link', text: 'Watch and listen only. Players see how many spectators there are, not who.' },
  ];
  return (
    <section data-section="guests">
      <div className="label">SHARED LINKS · one link, several people can use it</div>
      <p className="dim small">Every guest types their own name and picture. “Replace link” makes a new link and switches the old one off.</p>
      <div className="list">
        {rows.map((row) => {
          const g = game.guestLinks.find((x) => x.id === row.id);
          if (!g) return null;
          return (
            <div className="line" key={row.id} data-guest={row.id}>
              <span className="link-title">{row.title}</span>
              <span className="faint small grow">{row.text}</span>
              <CopyButton text={guestLink(base(), game, g)} />
              {!p.readOnly && (
                <button
                  data-act="new-guest-link"
                  title="Throws this link away and makes a new one. Use it when the link reached someone it should not have. The old link stops working at once."
                  onClick={() => { void p.onSave(newGuestKey(game, row.id)); setReplaced(row.id); setTimeout(() => setReplaced(null), 2500); }}
                >
                  {replaced === row.id ? 'Replaced ✓ copy it again' : '↻ Replace link'}
                </button>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

const SHOW: { id: RecShow; label: string }[] = [
  { id: 'all', label: 'Everything players see' },
  { id: 'faces', label: 'Faces only' },
  { id: 'screen', label: 'Shared screen only' },
  { id: 'person', label: 'One person' },
  { id: 'sound', label: 'Sound only' },
];

/**
 * Recording links for OBS (N2): one link made from a few choices. Every choice gives its
 * own link with the same key, so the GM can add one OBS source per person, one for the
 * screen, and so on. "Replace link" and "Reset all links" stop all of them.
 */
function Recording(p: { game: Game; readOnly: boolean; onSave: (g: Game) => Promise<void> }) {
  const { game } = p;
  const [rec, setRec] = useState<RecChoices>({ show: 'all', names: true, sound: true });
  const [replaced, setReplaced] = useState(false);
  // Guests get a new ID on every visit, so only the GM and listed players can be picked.
  const people = [{ id: game.gmId, name: game.gmName ? `${game.gmName} (GM)` : 'GM' }, ...game.players.map((x) => ({ id: x.id, name: x.name }))];
  const who = rec.who && people.some((x) => x.id === rec.who) ? rec.who : people[0].id;
  const choices: RecChoices = rec.show === 'person' ? { ...rec, who } : { ...rec, who: undefined };
  const link = recordingLink(base(), game, choices);
  return (
    <section data-section="recording">
      <div className="label">🎬 RECORDING (OBS)</div>
      <p className="dim small">
        A page for an OBS browser source: no buttons, it joins by itself, nobody at the table sees it. It gets the best
        picture every camera can send, whatever the room quality. Make one link per OBS source.
      </p>
      <div className="rowbox">
        <label className="inline small">Shows
          <select data-rec-show value={rec.show} onChange={(e) => setRec({ ...rec, show: e.target.value as RecShow })}>
            {SHOW.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
          </select>
        </label>
        {rec.show === 'person' && (
          <label className="inline small">Who
            <select data-rec-who value={who} onChange={(e) => setRec({ ...rec, who: e.target.value })}>
              {people.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
          </label>
        )}
        <label className="inline small">
          <input type="checkbox" data-rec-names checked={rec.names} disabled={rec.show === 'sound'} onChange={(e) => setRec({ ...rec, names: e.target.checked })} />
          Names on tiles
        </label>
        <label className="inline small">
          <input type="checkbox" data-rec-sound checked={rec.sound} onChange={(e) => setRec({ ...rec, sound: e.target.checked })} />
          Sound
        </label>
        <span className="grow" />
        <CopyButton text={link} />
        {!p.readOnly && (
          <button
            data-act="new-rec-link"
            title="Makes new recording links and switches every old one off. Each OBS source then needs its new link."
            onClick={() => { void p.onSave(newGuestKey(game, REC)); setReplaced(true); setTimeout(() => setReplaced(false), 2500); }}
          >
            {replaced ? 'Replaced ✓ copy it again' : '↻ Replace links'}
          </button>
        )}
      </div>
      <p className="faint small">In OBS: Sources → + → Browser, paste the link, set the size you record in (for example 1920 × 1080), and tick “Control audio via OBS” to mix its sound.</p>
    </section>
  );
}

/**
 * "Save full game log" (N3, GM item 69): checked by default. Off means nothing of the
 * session reaches the folder, so the box must say what that costs: the GM's page then
 * cannot bring the chat back after a reload.
 */
function GameLog(p: { game: Game; readOnly: boolean; session: Session | null; onSave: (g: Game) => Promise<void> }) {
  const on = savesLog(p.game);
  const running = p.session?.isGm ? p.session.saveLog : undefined;
  return (
    <section className="rowbox" data-section="game-log">
      <span className="label">📜 GAME LOG</span>
      <label className="inline small grow">
        <input
          type="checkbox"
          data-game-save-log
          checked={on}
          disabled={p.readOnly}
          onChange={(e) => void p.onSave({ ...p.game, saveLog: e.target.checked ? undefined : false })}
        />
        <span>
          Save full game log
          <span className="faint">
            {on
              ? ' · the chat (private messages too), rolls, pictures and who came and went are saved in this game\'s folder. Unticked, nothing is saved: a reload of your page loses the chat and its pictures, and blind rolls from before it can no longer be revealed.'
              : ' · off: nothing of a session is saved. The chat lives only in the open pages, so a reload of your page loses it and its pictures, and blind rolls from before it can no longer be revealed.'}
          </span>
          {running !== undefined && (
            <>
              <br />
              <span data-game-log-note>
                {running === on
                  ? 'A change takes effect at the next session start.'
                  : <b>{running ? 'This session is still being saved' : 'This session is not being saved'}; the change takes effect at the next session start.</b>}
              </span>
            </>
          )}
        </span>
      </label>
    </section>
  );
}

/**
 * "Show me private messages" (N9, left open in M3): off by default. When on, everyone's
 * chat says so, because private must not silently stop being private. Only messages sent
 * while it is on are shown, so switching it on does not open up older ones.
 */
function PrivateMessages(p: { game: Game; readOnly: boolean; onSave: (g: Game) => Promise<void> }) {
  return (
    <section className="rowbox" data-section="private">
      <span className="label">🔒 PRIVATE MESSAGES</span>
      <label className="inline small grow">
        <input
          type="checkbox"
          data-game-show-private
          checked={!!p.game.showPrivate}
          disabled={p.readOnly}
          onChange={(e) => void p.onSave({ ...p.game, showPrivate: e.target.checked || undefined })}
        />
        <span>
          Show me private messages
          <span className="faint"> · messages between players appear in your chat, marked “private: Ann → Bob”. Everyone's chat then says “The GM can read private messages at this table”. Only messages sent while this is on are shown.</span>
        </span>
      </label>
    </section>
  );
}

/**
 * Room video quality (N1): how much each camera sends to each viewer. Only the GM sets
 * it (decided 2026-12-16 and 12-17); every page applies it to what it sends.
 */
function VideoQuality(p: { game: Game; readOnly: boolean; onSave: (g: Game) => Promise<void> }) {
  const q = p.game.quality ?? 'auto';
  const what: Record<string, string> = {
    auto: 'Follows the number of people: fewer people, sharper cameras. Right for most tables.',
    low: 'For weak connections: small, 15 frames a second.',
    balanced: 'Medium cameras for everyone.',
    high: 'Sharp cameras; needs a good upload at every seat.',
  };
  return (
    <section className="rowbox" data-section="quality">
      <span className="label">📶 ROOM VIDEO QUALITY</span>
      <span className="faint small grow">{what[q]} The shared screen always stays sharper than a camera.</span>
      <label className="inline small">For everyone
        <select
          data-game-quality
          value={q}
          disabled={p.readOnly}
          onChange={(e) => {
            const v = e.target.value;
            void p.onSave({ ...p.game, quality: isQuality(v) && v !== 'auto' ? v : undefined });
          }}
        >
          {QUALITIES.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
        </select>
      </label>
    </section>
  );
}

/**
 * The theme for everyone at this table (GM, 2026-12-17, OPEN-QUESTIONS 64). Left alone,
 * each person keeps the theme of their own device. "Custom" (N7): a base (dark or light),
 * an accent colour and a background tint. Text colours always come from the base, and the
 * tint is held back where it would make text hard to read (ui/colors.ts).
 */
function Look(p: { game: Game; readOnly: boolean; onSave: (g: Game) => Promise<void> }) {
  const custom = p.game.theme ? p.game.themeCustom : undefined;
  const mode = custom ? 'custom' : p.game.theme ?? '';
  // A colour picker reports every step of a drag: show each at once, write the game file
  // only once the picking pauses.
  const [draft, setDraft] = useState(custom);
  // Review of N5/N7: the save works on the latest game (not the one of the render that
  // started the drag, which would undo other saves made in between); a pick still waiting
  // when Game settings closes is saved then, not dropped; and the draft is not reset from
  // the game while a pick waits or a save is on its way (a save landing mid-drag would make
  // the picker jump back).
  const gameRef = useRef(p.game);
  gameRef.current = p.game;
  const saveRef = useRef(p.onSave);
  saveRef.current = p.onSave;
  const draftRef = useRef(draft);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlight = useRef(0);
  /** Goes up when a save is done, so the draft is brought in line with the game again. */
  const [settled, setSettled] = useState(0);
  useEffect(() => {
    if (timer.current || inFlight.current > 0) return;
    draftRef.current = custom;
    setDraft(custom);
  }, [custom?.accent, custom?.tint, settled]); // eslint-disable-line react-hooks/exhaustive-deps
  const send = () => {
    timer.current = null;
    const g = gameRef.current;
    const d = draftRef.current;
    // Custom was switched off meanwhile: nothing to save.
    if (!d || !g.theme || !g.themeCustom) return;
    if (d.accent === g.themeCustom.accent && d.tint === g.themeCustom.tint) return;
    inFlight.current++;
    void saveRef.current({ ...g, themeCustom: d }).finally(() => {
      inFlight.current--;
      setSettled((n) => n + 1);
    });
  };
  const change = (d: { accent: string; tint: string }) => {
    draftRef.current = d;
    setDraft(d);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(send, 400);
  };
  // Closing Game settings (or opening another game) saves a pick that is still waiting.
  useEffect(() => () => {
    if (!timer.current) return;
    clearTimeout(timer.current);
    send();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const pick = (v: string) => {
    // A pick still waiting would undo this choice when it lands.
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (v === 'custom') {
      const base = p.game.theme ?? 'dark';
      void p.onSave({ ...p.game, theme: base, themeCustom: p.game.themeCustom ?? DEFAULT_CUSTOM[base] });
    } else {
      void p.onSave({ ...p.game, theme: v === 'dark' || v === 'light' ? v : undefined, themeCustom: undefined });
    }
  };
  return (
    <section className="rowbox" data-section="theme">
      <span className="label">🎨 THEME</span>
      <span className="faint small grow">
        {custom
          ? `Everyone at this table sees your custom ${p.game.theme} theme; their own switch is greyed out while they are here. Text colours come from the base, so it stays readable.`
          : p.game.theme
            ? `Everyone at this table sees the ${p.game.theme} theme; their own switch is greyed out while they are here.`
            : 'Each person uses the theme of their own device. You can set one theme for everyone at this table.'}
      </span>
      <label className="inline small">For everyone
        <select data-game-theme value={mode} disabled={p.readOnly} onChange={(e) => pick(e.target.value)}>
          <option value="">Each person's own</option>
          <option value="dark">Dark</option>
          <option value="light">Light</option>
          <option value="custom">Custom</option>
        </select>
      </label>
      {custom && draft && (
        <span className="theme-custom" data-theme-custom-row>
          <label className="inline small">Base
            <select data-game-theme-base value={p.game.theme} disabled={p.readOnly} onChange={(e) => void p.onSave({ ...p.game, theme: e.target.value === 'light' ? 'light' : 'dark' })}>
              <option value="dark">Dark</option>
              <option value="light">Light</option>
            </select>
          </label>
          <label className="inline small">Accent
            <input type="color" data-game-theme-accent value={draft.accent} disabled={p.readOnly} onChange={(e) => change({ ...draft, accent: e.target.value.toLowerCase() })} />
          </label>
          <label className="inline small">Background tint
            <input type="color" data-game-theme-tint value={draft.tint} disabled={p.readOnly} onChange={(e) => change({ ...draft, tint: e.target.value.toLowerCase() })} />
          </label>
        </span>
      )}
    </section>
  );
}

/** Where "Custom" starts: a blue accent and a faint blue-grey tint over the base. */
const DEFAULT_CUSTOM = {
  dark: { accent: '#6aa3ff', tint: '#2d4a70' },
  light: { accent: '#1955bb', tint: '#b4c6e0' },
} as const;

/**
 * Switches for things that are being tried and not decided yet (GM, 2026-12-17). Each is
 * a setting of the game and reaches every page, so the whole table looks the same. This
 * is also where the per-game on/off switches for features go (OPEN-QUESTIONS 78).
 */
function Trying(p: { game: Game; readOnly: boolean; onSave: (g: Game) => Promise<void> }) {
  return (
    <section className="rowbox" data-section="trying">
      <span className="label">🧪 BEING TRIED</span>
      <label className="inline small grow">
        <input
          type="checkbox"
          data-game-big-avatars
          checked={!!p.game.bigAvatars}
          disabled={p.readOnly}
          onChange={(e) => void p.onSave({ ...p.game, bigAvatars: e.target.checked || undefined })}
        />
        <span>Big pictures when the camera is off<span className="faint"> · a person's picture fills most of their tile instead of a small circle. For everyone at this table; may change or go.</span></span>
      </label>
    </section>
  );
}

/** One button instead of a room password: it makes every link handed out so far useless. */
function ResetLinks(p: { live: boolean; onReset: () => Promise<void> }) {
  const [asking, setAsking] = useState(false);
  const [done, setDone] = useState(false);
  return (
    <section className="rowbox" data-section="reset">
      <span className="label">↻ ALL LINKS</span>
      {!asking ? (
        <>
          <span className="faint small grow">
            {done ? 'Done. Every link is new: copy them again and send them out.' : 'If a link got into the wrong hands: make every link of this game new at once.'}
          </span>
          <button className="danger-btn" data-act="reset-links" onClick={() => { setAsking(true); setDone(false); }}>Reset all links…</button>
        </>
      ) : (
        <>
          <span className="grow small">
            Every player, guest, spectator and recording link stops working and gets replaced.
            {p.live && <b> The table is open: this ends the session for everyone.</b>} You then send the new links.
          </span>
          <button onClick={() => setAsking(false)}>Cancel</button>
          <button className="danger-btn solid" data-act="reset-links-yes" onClick={() => void p.onReset().then(() => { setAsking(false); setDone(true); })}>Reset all links</button>
        </>
      )}
    </section>
  );
}
