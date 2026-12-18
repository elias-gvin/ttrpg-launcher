// Game settings: one long sheet per game, with a list on the left whose entries jump to a
// place on the sheet and unfold what they name (design version 12, accepted by the GM on
// 2026-12-18; reasons in DEV-PLAN.md, "Building version 12 of Game settings").
//
// Order from the top: the workspace (the folder all games live in), the game (a drop-down
// of the games in that folder), then the game's settings as cards. The GM's own name,
// picture, microphone, camera, sound, layout and theme use the same components as the
// settings panel at the table (ui/Pickers.tsx), so the two look and behave alike.

import { useEffect, useRef, useState } from 'react';
import { guestLink, newGame, newGuestKey, newPlayer, playerLink, REC, recordingLink, savesLog, type Game, type Player } from '../state/game';
import { GM_FILES, type FileEntry } from '../state/files';
import { loadPrefs, savePrefs } from '../state/prefs';
import { randomId, type RecChoices, type RecShow } from '../protocol/link';
import { listDevices, openTrack, type Devices } from '../rtc/media';
import { QUALITIES, type Quality } from '../rtc/quality';
import type { Session } from '../state/session';
import type { Store } from '../state/store';
import { pickAvatar } from './avatar';
import { BASES } from './colors';
import type { LayoutPref } from './layout';
import { useLiveDevices } from './liveDevices';
import { AccentPicker, accentOfTheme, DeviceSettings, LayoutPicker, ScaleRow, ThemePicker } from './Pickers';
import { ReportProblem } from './Report';
import { applyTheme, clampScale, enforceTheme, type ThemePref } from './theme';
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

/** What a shortcut unfolds on the way. */
type Unfold = 'files' | 'streams';

/**
 * The list on the left: sections, and under some of them shortcuts to a place inside.
 * Several entries may lead into one section ("Files" leads to People with the files open).
 */
const NAV: { id: string; label: string; sub?: { id: string; label: string; unfold?: Unfold }[] }[] = [
  { id: 'people', label: 'People', sub: [{ id: 'people', label: 'Files', unfold: 'files' }, { id: 'guests', label: 'Guest and spectator links' }] },
  { id: 'you', label: 'You' },
  { id: 'devices', label: 'Mic, camera and sound' },
  { id: 'look', label: 'Layout and appearance', sub: [{ id: 'theme', label: 'Theme' }] },
  { id: 'quality', label: 'Call quality' },
  { id: 'recording', label: 'Streaming and recording', sub: [{ id: 'streams', label: 'Separate streams', unfold: 'streams' }, { id: 'game-log', label: 'Game log' }] },
  { id: 'game', label: 'The whole game' },
];

export function GameSettings(p: Props) {
  const { store, games, current: game } = p;
  useSession(p.session);
  const [picker, setPicker] = useState(false);
  const [creating, setCreating] = useState(games.length === 0);
  const [removing, setRemoving] = useState(false);
  /** Goes up each time the "Files" shortcut is used: every person's file list opens. */
  const [filesOpen, setFilesOpen] = useState(0);
  const [streamsOpen, setStreamsOpen] = useState(false);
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

  // A jump must be seen (the worry with one long page): scroll there, and outline the place for a moment.
  const go = (anchor: string, unfold?: Unfold) => {
    if (unfold === 'files') setFilesOpen((n) => n + 1);
    if (unfold === 'streams') setStreamsOpen(true);
    requestAnimationFrame(() => {
      const el = document.querySelector<HTMLElement>(`[data-anchor="${anchor}"]`);
      if (!el) return;
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      el.setAttribute('data-flash', '');
      setTimeout(() => el.removeAttribute('data-flash'), 1600);
    });
  };

  const sheet = !!game && !creating;
  return (
    <div className="settings-page">
      <header className="topbar">
        {/* The folder is the workspace for all games, so it sits above any one game (GM, 2026-12-16 and 12-18):
            changing it changes the list of games below. */}
        <span className="workspace" data-section="storage">
          <span className="label">📁 WORKSPACE</span>
          <span className="mono" title="The folder where all games and settings are saved. The browser only tells a page the folder's name, not its full path.">{store.folderName}/</span>
          <span className="faint small">{games.length} {games.length === 1 ? 'game' : 'games'} in this folder · format v{store.formatVersion}</span>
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
      <div className="gs">
        {sheet && (
          <nav className="gs-nav" aria-label="Places on this page">
            {NAV.map((n) => (
              <div key={n.id}>
                <button className="gs-nav-top" data-nav={n.id} onClick={() => go(n.id)}>{n.label}</button>
                {n.sub?.map((x) => <button key={x.label} className="gs-nav-sub" data-nav={x.unfold ?? x.id} onClick={() => go(x.id, x.unfold)}>{x.label}</button>)}
              </div>
            ))}
          </nav>
        )}
        <main className="settings">
          {p.error && <div className="banner bad">{p.error} <button className="quiet" onClick={p.onDismissError}>Dismiss</button></div>}
          {readOnly && (
            <div className="banner">
              This folder was saved by a newer version of the app (format {store.formatVersion}). It is shown read-only here so nothing gets damaged. Reload the page to get the current version.
            </div>
          )}

          <div className="title-row">
            <h1>{creating ? 'New game' : `Game settings${game ? ' ·' : ''}`}</h1>
            {/* The game is a drop-down, not a strip of buttons: a strip breaks past four or five games (GM, 2026-12-18).
                While a new game is being named, the current one is out of the picture (GM, 2026-12-17). */}
            {sheet && (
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
            {sheet && <SessionButtons liveHere={liveHere} otherLive={otherLive} onStart={p.onOpenTable} onEnd={p.onEndSession} />}
          </div>

          {creating && <NewGame first={games.length === 0} onCreate={create} onCancel={games.length ? () => setCreating(false) : undefined} />}
          {removing && game && (
            <RemoveGame
              game={game}
              onCancel={() => setRemoving(false)}
              onRemove={async () => { await p.onRemove(game); setRemoving(false); }}
            />
          )}

          {sheet && (
            <>
              <Card id="people" title="People" sub="Who plays, their links and their files.">
                <Players key={game.id} game={game} store={store} readOnly={readOnly} session={liveHere ? p.session : null} filesOpen={filesOpen} onSave={p.onSave} />
                <Guests game={game} readOnly={readOnly} onSave={p.onSave} />
                <PrivateMessages game={game} readOnly={readOnly} onSave={p.onSave} />
              </Card>

              <Card id="you" title="You" sub="Your name and picture in this game. The same as in the settings panel at the table.">
                <You game={game} fallbackName={store.gmName} readOnly={readOnly} liveHere={liveHere} onSave={p.onSave} />
              </Card>

              <Card id="devices" title="Mic, camera and sound" sub="Settings of this computer: the same in every game, and the same values as in the settings panel at the table.">
                <DevicesCard live={liveHere} />
              </Card>

              <Card id="look" title="Layout and appearance" sub="How the table looks on this computer, and what of it everyone gets.">
                {/* Keyed by game: a colour pick still waiting to be saved goes to its own game when another is opened. */}
                <Look key={game.id} game={game} readOnly={readOnly} tableOpen={p.liveGameId !== null} onSave={p.onSave} />
              </Card>

              <Card id="quality" title="Call quality" badge="GM only · for everyone" sub="How much video every camera sends to every viewer.">
                <VideoQuality game={game} readOnly={readOnly} onSave={p.onSave} />
              </Card>

              <Card id="recording" title="Streaming and recording" badge="GM only" sub="Pages for OBS: no buttons, they join by themselves, nobody at the table sees them.">
                <Recording game={game} readOnly={readOnly} open={streamsOpen} onOpen={setStreamsOpen} onSave={p.onSave} />
                <GameLog game={game} readOnly={readOnly} session={liveHere ? p.session : null} onSave={p.onSave} />
              </Card>

              <Card id="game" title="The whole game" badge="GM only" sub="Rare and heavy things, kept at the end so they are not pressed by a slip.">
                <Rename key={game.name} game={game} readOnly={readOnly} live={liveHere} onSave={p.onSave} />
                {!readOnly && <ResetLinks live={liveHere} onReset={() => p.onResetLinks(game)} />}
                {!readOnly && (
                  <section className="gs-row" data-section="remove">
                    <span className="gs-row-title">Remove game</span>
                    <span className="faint small grow">Its links stop working. The files are moved aside, not erased.</span>
                    <button className="danger-btn" data-act="remove-game" disabled={liveHere} title={liveHere ? 'End the session first' : undefined} onClick={() => setRemoving(true)}>🗑 Remove game…</button>
                  </section>
                )}
              </Card>
            </>
          )}
          <ReportProblem role="GM (Game settings)" />
        </main>
      </div>
    </div>
  );
}

/** One section of the sheet. `badge` marks what only the GM has; the rest looks like a player's settings. */
function Card(p: { id: string; title: string; sub?: string; badge?: string; children: React.ReactNode }) {
  return (
    <div className="gs-card" data-card={p.id} data-anchor={p.id}>
      <div className="gs-card-head">
        <h2>{p.title}</h2>
        {p.badge && <span className="gs-badge">{p.badge}</span>}
      </div>
      {p.sub && <div className="faint small">{p.sub}</div>}
      {p.children}
    </div>
  );
}

/** Start session, or while it runs: the way back to the table and the way to end it. */
function SessionButtons(p: { liveHere: boolean; otherLive: boolean; onStart: () => void; onEnd: () => void }) {
  const [asking, setAsking] = useState(false);
  // While the session runs: both buttons (GM, 2026-12-17: "I have a button to end the game,
  // but not the button to jump there. I'd prefer having 2").
  if (!p.liveHere) {
    return (
      <button className="primary start-btn" data-act="start-session" disabled={p.otherLive} title={p.otherLive ? 'End the session of the other game first' : 'Until you start, players, guests and spectators see “The game has not started yet”'} onClick={p.onStart}>
        ▶ Start session
      </button>
    );
  }
  return !asking ? (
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

/** The GM's name and picture in this game: the same rows as "You in this game" in the settings panel. */
function You(p: { game: Game; fallbackName: string; readOnly: boolean; liveHere: boolean; onSave: (g: Game) => Promise<void> }) {
  const name = p.game.gmName || p.fallbackName;
  return (
    <section className="set" data-section="start">
      <div className="set-you">
        <Avatar name={name} image={p.game.gmAvatar} />
        <div className="set-col">
          <label className="set-label" htmlFor="gm-name">Name</label>
          <input
            id="gm-name"
            className="gm-name"
            key={name}
            defaultValue={name}
            disabled={p.readOnly}
            maxLength={40}
            placeholder="Your name in this game"
            onBlur={(e) => {
              const v = e.target.value.trim();
              if (v && v !== name) void p.onSave({ ...p.game, gmName: v });
              else e.target.value = name;
            }}
            onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
          />
        </div>
      </div>
      {!p.readOnly && (
        <div className="set-row">
          <span className="dim small grow">Picture others see when your camera is off</span>
          <button type="button" className="quiet" data-act="gm-avatar" onClick={() => void pickAvatar().then((a) => { if (a) void p.onSave({ ...p.game, gmAvatar: a }); })}>{p.game.gmAvatar ? 'Change…' : 'Choose…'}</button>
          {p.game.gmAvatar && <button type="button" className="quiet dimmed" onClick={() => void p.onSave({ ...p.game, gmAvatar: undefined })}>Remove</button>}
        </div>
      )}
      <div className="faint small">{p.liveHere ? 'The session is running: everyone sees a change at once.' : 'May differ from game to game.'}</div>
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

const kb = (bytes: number) => (bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

/**
 * A person's files, folded under their row (GM, 2026-12-18: rarely needed parts fold).
 * Read-only here: everyone edits their own files in the app, and the GM changes a
 * player's files through the file manager (OPEN-QUESTIONS 77).
 */
function FileFold(p: { person: string; gameId: string; files: FileEntry[] | undefined; mine: boolean }) {
  return (
    <div className="gs-fold" data-files-of={p.person}>
      {p.files === undefined ? <span className="faint small">Reading the folder…</span>
        : p.files.length === 0 ? <span className="faint small">No files yet.</span>
          : (
            <div className="gs-files">
              {p.files.map((f) => <span key={f.name} className="gs-file" title={new Date(f.at).toLocaleString()}>{f.name} <span className="faint">{kb(f.bytes)}</span></span>)}
            </div>
          )}
      <div className="faint small">
        Kept in <span className="mono">games/{p.gameId}/files/{p.person}/</span> inside the workspace folder.{' '}
        {p.mine ? 'You add and edit them in the Files panel at the table.' : 'The player adds and edits them at the table; you can change them with your file manager.'}
      </div>
    </div>
  );
}

function Players(p: { game: Game; store: Store; readOnly: boolean; session: Session | null; filesOpen: number; onSave: (g: Game) => Promise<void> }) {
  const { game } = p;
  const [menu, setMenu] = useState<string | null>(null);
  const [adding, setAdding] = useState('');
  const [files, setFiles] = useState<Record<string, FileEntry[]>>({});
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const set = (players: Player[]) => p.onSave({ ...game, players });
  const ids = [GM_FILES, ...game.players.map((x) => x.id)];
  const idKey = ids.join(',');

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [menu]);

  // The lists are read when the page opens, when the people change, and each time a list is unfolded.
  const read = () => {
    let stale = false;
    void Promise.all(ids.map(async (id) => [id, (await p.store.listFiles(game.id, id).catch(() => [] as FileEntry[])).sort((a, b) => a.name.localeCompare(b.name))] as const))
      .then((rows) => { if (!stale) setFiles(Object.fromEntries(rows)); });
    return () => { stale = true; };
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(read, [game.id, idKey, open.size]);
  // The "Files" shortcut on the left opens everyone's list.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (p.filesOpen > 0) setOpen(new Set(ids)); }, [p.filesOpen]);

  const toggle = (id: string) => setOpen((cur) => {
    const next = new Set(cur);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });
  const filesButton = (id: string) => (
    <button className="quiet gs-files-btn" data-act="files" aria-expanded={open.has(id)} onClick={() => toggle(id)}>
      {open.has(id) ? '▾' : '▸'} Files · {files[id]?.length ?? '…'}
    </button>
  );

  return (
    <section data-section="players">
      <div className="gs-sub">Players and their links <span className="faint">· a link stays the same for every session, so you send it once</span></div>
      <div className="list">
        <div className="line-wrap">
          <div className="line" data-gm-row>
            <span className="name-fixed">{game.gmName || p.store.gmName}</span>
            <span className="status small">you, the GM</span>
            <span className="grow" />
            {filesButton(GM_FILES)}
          </div>
          {open.has(GM_FILES) && <FileFold person={GM_FILES} gameId={game.id} files={files[GM_FILES]} mine />}
        </div>
        {game.players.map((pl) => {
          const st = status(pl, p.session);
          return (
            <div className="line-wrap" key={pl.id}>
              <div className="line" data-player={pl.name}>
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
                {filesButton(pl.id)}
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
              {open.has(pl.id) && <FileFold person={pl.id} gameId={game.id} files={files[pl.id]} mine={false} />}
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
    <section data-section="guests" data-anchor="guests">
      <div className="gs-sub">Guest and spectator links <span className="faint">· one link, several people can use it</span></div>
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
 * Recording links for OBS (N2). In front: one link that records everything, which is what
 * the GM uses nine times out of ten ("90% of the time I will use only the common link,
 * which records everything and which I can easily paste into OBS"). Folded under it: the
 * builder for separate streams, one link per OBS source (per person, the screen, sound).
 * Every link has the same key, so "Replace links" and "Reset all links" stop all of them.
 */
function Recording(p: { game: Game; readOnly: boolean; open: boolean; onOpen: (open: boolean) => void; onSave: (g: Game) => Promise<void> }) {
  const { game } = p;
  const [rec, setRec] = useState<RecChoices>({ show: 'all', names: true, sound: true });
  const [replaced, setReplaced] = useState(false);
  // Guests get a new ID on every visit, so only the GM and listed players can be picked.
  const people = [{ id: game.gmId, name: game.gmName ? `${game.gmName} (GM)` : 'GM' }, ...game.players.map((x) => ({ id: x.id, name: x.name }))];
  const who = rec.who && people.some((x) => x.id === rec.who) ? rec.who : people[0].id;
  const choices: RecChoices = rec.show === 'person' ? { ...rec, who } : { ...rec, who: undefined };
  const link = recordingLink(base(), game, choices);
  const everything = recordingLink(base(), game, { show: 'all', names: true, sound: true });
  return (
    <>
      <section className="gs-front" data-section="record-all">
        <div className="gs-front-main">
          <b>🎬 Record everything</b>
          <span className="faint small">Everything players see, with names and sound, in the best picture every camera can send. Paste it into an OBS browser source.</span>
        </div>
        <CopyButton text={everything} />
        {!p.readOnly && (
          <button
            data-act="new-rec-link"
            title="Makes new recording links and switches every old one off. Each OBS source then needs its new link."
            onClick={() => { void p.onSave(newGuestKey(game, REC)); setReplaced(true); setTimeout(() => setReplaced(false), 2500); }}
          >
            {replaced ? 'Replaced ✓ copy it again' : '↻ Replace links'}
          </button>
        )}
      </section>
      <p className="faint small">In OBS: Sources → + → Browser, paste the link, set the size you record in (for example 1920 × 1080), and tick “Control audio via OBS” to mix its sound.</p>

      <div data-anchor="streams" className="gs-foldbox">
        <button className="quiet gs-fold-btn" data-act="streams" aria-expanded={p.open} onClick={() => p.onOpen(!p.open)}>
          {p.open ? '▾' : '▸'} Separate streams <span className="faint">· one link per OBS source: a person, the shared screen, faces, sound</span>
        </button>
        {/* Stays in the page while folded, so its choices are kept. */}
        <section data-section="recording" hidden={!p.open}>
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
          </div>
          <div className="faint small">Choose what the link shows, copy it, then choose again for the next OBS source.</div>
        </section>
      </div>
    </>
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
    <section className="gs-row" data-section="game-log" data-anchor="game-log">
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
    <section className="gs-row" data-section="private">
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

const QUALITY_WHAT: Record<Quality, string> = {
  auto: 'Follows the number of people: fewer people, sharper cameras. Right for most tables.',
  low: 'For weak connections: small, 15 frames a second.',
  balanced: 'Medium cameras for everyone.',
  high: 'Sharp cameras; needs a good upload at every seat.',
};

/**
 * Room video quality (N1): how much each camera sends to each viewer. Only the GM sets
 * it (decided 2026-12-16 and 12-17); every page applies it to what it sends. Its own
 * section (GM, 2026-12-18), and four buttons instead of a list: all choices are in sight.
 */
function VideoQuality(p: { game: Game; readOnly: boolean; onSave: (g: Game) => Promise<void> }) {
  const q: Quality = p.game.quality ?? 'auto';
  return (
    <section data-section="quality">
      <div className="set-options" role="radiogroup" aria-label="Call quality">
        {QUALITIES.map((x) => (
          <button key={x.id} role="radio" aria-checked={q === x.id} className={q === x.id ? 'on' : ''} data-quality-pick={x.id} disabled={p.readOnly} onClick={() => void p.onSave({ ...p.game, quality: x.id === 'auto' ? undefined : x.id })}>
            {x.label}
          </button>
        ))}
      </div>
      <div className="faint small">{QUALITY_WHAT[q]} The shared screen always stays sharper than a camera, and recording links always get the best picture.</div>
    </section>
  );
}

const NO_DEVICES: Devices = { cameras: [], mics: [], speakers: [] };

/**
 * The GM's microphone, camera and sound on the sheet: the same rows as in the settings
 * panel at the table. With the table open the table makes the change (it owns the call);
 * without it the choice is kept in this browser, where the table reads it at the start.
 */
function DevicesCard(p: { live: boolean }) {
  const getLive = useLiveDevices();
  const live = p.live ? getLive() : null;
  const [prefs, setPrefs] = useState(loadPrefs);
  const [devices, setDevices] = useState<Devices>(NO_DEVICES);
  const [track, setTrack] = useState<MediaStreamTrack>();
  const [problem, setProblem] = useState<string>();
  const trackRef = useRef<MediaStreamTrack | undefined>(undefined);
  const change = (c: Parameters<typeof savePrefs>[0]) => setPrefs(savePrefs(c));

  useEffect(() => {
    let gone = false;
    const read = () => void listDevices().then((d) => { if (!gone) setDevices(d); }).catch(() => undefined);
    read();
    navigator.mediaDevices?.addEventListener?.('devicechange', read);
    return () => { gone = true; navigator.mediaDevices?.removeEventListener?.('devicechange', read); };
  }, []);

  const stop = () => {
    trackRef.current?.stop();
    trackRef.current = undefined;
    setTrack(undefined);
  };
  // The microphone must not stay open after the page is left, or when the table takes over.
  useEffect(() => stop, []);
  useEffect(() => { if (live) stop(); }, [!!live]); // eslint-disable-line react-hooks/exhaustive-deps

  const open = async (micId: string | undefined, cleanup: boolean) => {
    stop();
    setProblem(undefined);
    try {
      const t = await openTrack('audio', micId, cleanup);
      trackRef.current = t;
      setTrack(t);
      // Names of devices are given only after the microphone was allowed once.
      setDevices(await listDevices());
    } catch (e) {
      setProblem(`Could not open the microphone: ${(e as Error)?.message || String(e)}`);
    }
  };

  if (live) return <div className="gs-sets"><DeviceSettings {...live} soundNote="Each person's volume is in the ⋮ menu on their tile." /></div>;
  const cleanup = prefs.cleanup !== false;
  return (
    <div className="gs-sets">
      <DeviceSettings
        devices={devices}
        micId={prefs.micId && devices.mics.some((d) => d.deviceId === prefs.micId) ? prefs.micId : devices.mics[0]?.deviceId}
        camId={prefs.camId && devices.cameras.some((d) => d.deviceId === prefs.camId) ? prefs.camId : devices.cameras[0]?.deviceId}
        hasMic={devices.mics.length > 0}
        hasCam={devices.cameras.length > 0}
        onDevice={(kind, deviceId) => {
          change(kind === 'mic' ? { micId: deviceId } : { camId: deviceId });
          if (kind === 'mic' && trackRef.current) void open(deviceId, cleanup);
        }}
        micTrack={track}
        micOn
        cleanup={cleanup}
        onCleanup={(on) => { change({ cleanup: on }); if (trackRef.current) void open(prefs.micId, on); }}
        gate={prefs.gate}
        onGate={(level) => change({ gate: level })}
        speakerId={prefs.speakerId}
        onSpeaker={(deviceId) => change({ speakerId: deviceId })}
        check={{ on: !!track, toggle: () => (track ? stop() : void open(prefs.micId, cleanup)), problem }}
        camNote="You see yourself on your own tile once the table is open."
        soundNote="Used at the table from the next Start session."
      />
    </div>
  );
}

/** A tint that changes almost nothing: the base's own background. Used until the GM picks one. */
const plainTint = (b: 'dark' | 'light') => BASES[b].bg;

/**
 * Layout and appearance. The pickers are the ones of the settings panel at the table.
 * One checkbox, "Same theme for every player", decides whom the theme picker speaks for
 * (GM, 2026-12-17 and 12-18): off, it sets the theme of this computer; on, the same
 * picker sets the theme of the game, which every page at the table then shows and whose
 * switch is greyed out for the players. One picker with a switch beside it, not two
 * pickers: the GM never has to work out which of two themes is in force.
 */
function Look(p: { game: Game; readOnly: boolean; tableOpen: boolean; onSave: (g: Game) => Promise<void> }) {
  const getLive = useLiveDevices();
  const live = getLive();
  const [prefs, setPrefs] = useState(loadPrefs);
  const own = {
    layout: live?.layout ?? prefs.layout ?? 'auto',
    theme: live?.theme ?? prefs.theme ?? 'system',
    accent: live ? live.accent : prefs.accent,
    scale: live?.scale ?? clampScale(prefs.scale ?? 1),
  };
  const setOwn = {
    layout: (l: LayoutPref) => (live ? live.onLayout(l) : setPrefs(savePrefs({ layout: l }))),
    theme: (t: ThemePref) => { if (live) live.onTheme(t); else { setPrefs(savePrefs({ theme: t })); applyTheme(); } },
    accent: (a: string | undefined) => { if (live) live.onAccent(a); else { setPrefs(savePrefs({ accent: a })); applyTheme(); } },
    scale: (v: number) => { if (live) live.onScale(v); else { setPrefs(savePrefs({ scale: clampScale(v) })); applyTheme(); } },
  };

  const forAll = !!p.game.theme;
  const custom = forAll ? p.game.themeCustom : undefined;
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
    // The theme for everyone was switched off meanwhile: nothing to save.
    if (!d || !g.theme) return;
    if (g.themeCustom && d.accent === g.themeCustom.accent && d.tint === g.themeCustom.tint) return;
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
  /** A pick still waiting goes along with the next whole save, so neither undoes the other. */
  const waiting = () => {
    if (!timer.current) return gameRef.current.themeCustom;
    clearTimeout(timer.current);
    timer.current = null;
    return draftRef.current;
  };

  // Without an open table this page shows the game's theme itself, so the GM sees what is
  // being chosen (and each step of a colour drag). With a table open, the table does it.
  const shownCustom = forAll ? draft : undefined;
  useEffect(() => {
    if (p.tableOpen) return;
    enforceTheme(p.game.theme, shownCustom);
    return () => enforceTheme(undefined);
  }, [p.tableOpen, p.game.theme, shownCustom?.accent, shownCustom?.tint]); // eslint-disable-line react-hooks/exhaustive-deps

  const baseNow = (): 'dark' | 'light' => (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');
  const setForAll = (on: boolean) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    draftRef.current = undefined;
    setDraft(undefined);
    // Ticked: everyone gets what this screen shows now, so nothing jumps for the GM.
    void p.onSave({ ...gameRef.current, theme: on ? baseNow() : undefined, themeCustom: undefined });
  };
  const pickTheme = (t: ThemePref) => {
    if (!forAll) return setOwn.theme(t);
    if (t === 'system') return;
    void p.onSave({ ...gameRef.current, theme: t, themeCustom: waiting() });
  };
  const gameBase = p.game.theme ?? 'dark';
  const pickAccent = (a: string | undefined) => {
    if (!forAll) return setOwn.accent(a);
    if (a === undefined) {
      // Back to the plain theme: the tint goes too.
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      draftRef.current = undefined;
      setDraft(undefined);
      return void p.onSave({ ...gameRef.current, themeCustom: undefined });
    }
    change({ accent: a, tint: draftRef.current?.tint ?? plainTint(gameBase) });
  };
  const pickTint = (tint: string) => change({ accent: draftRef.current?.accent ?? BASES[gameBase].accent, tint });

  return (
    <div className="gs-sets">
      <section className="set" data-set="layout">
        <div className="set-title">🪟 Layout</div>
        <LayoutPicker value={own.layout} onChange={setOwn.layout} />
      </section>

      <section className="set" data-set="look" data-anchor="theme" data-section="theme">
        <div className="set-title">🎨 Theme</div>
        <ThemePicker value={forAll ? gameBase : own.theme} onChange={pickTheme} locked={forAll && p.readOnly} noSystem={forAll} />
        <label className="set-check">
          <input type="checkbox" data-game-theme-all checked={forAll} disabled={p.readOnly} onChange={(e) => setForAll(e.target.checked)} />
          <span>
            Same theme for every player <span className="gs-badge">GM only</span>
            <span className="faint small">
              {forAll
                ? ` · on: everyone at this table sees the ${custom ? 'custom ' : ''}${gameBase} theme chosen here, and their own switch is greyed out while they are here. “System” is off, because a game cannot follow each computer.`
                : ' · off: the theme above is for this computer only, and each player keeps the theme of their own device.'}
            </span>
          </span>
        </label>
        <div className="set-label">Accent colour{forAll ? ' · for everyone' : ''}</div>
        <AccentPicker value={forAll ? draft?.accent : own.accent} own={forAll ? BASES[gameBase].accent : accentOfTheme(own.theme)} onChange={pickAccent} locked={forAll && p.readOnly} />
        {forAll && (
          <div className="set-row" data-theme-custom-row>
            <span className="set-label grow">Background tint <span className="gs-badge">GM only</span><span className="faint"> · a colour mixed lightly into the backgrounds; text colours stay the theme's, so it remains readable</span></span>
            <input type="color" className="set-color" data-game-theme-tint aria-label="Background tint" disabled={p.readOnly} value={draft?.tint ?? plainTint(gameBase)} onChange={(e) => pickTint(e.target.value.toLowerCase())} />
          </div>
        )}
        <ScaleRow scale={own.scale} onScale={setOwn.scale} />
      </section>

      {/* Not decided yet (GM, 2026-12-17: "under a feature flag in the GM's settings"); may change or go. */}
      <section className="set" data-section="trying">
        <label className="set-check">
          <input
            type="checkbox"
            data-game-big-avatars
            checked={!!p.game.bigAvatars}
            disabled={p.readOnly}
            onChange={(e) => void p.onSave({ ...p.game, bigAvatars: e.target.checked || undefined })}
          />
          <span>Big pictures when the camera is off <span className="gs-badge">GM only · being tried</span><span className="faint small"> · a person's picture fills most of their tile instead of a small circle. For everyone at this table.</span></span>
        </label>
      </section>
    </div>
  );
}

/** The game's name. Not while its table is open: the links in use carry the name. */
function Rename(p: { game: Game; readOnly: boolean; live: boolean; onSave: (g: Game) => Promise<void> }) {
  return (
    <section className="gs-row" data-section="rename">
      <span className="gs-row-title">Name</span>
      <input
        className="grow"
        data-game-name
        defaultValue={p.game.name}
        disabled={p.readOnly || p.live}
        title={p.live ? 'End the session first' : undefined}
        maxLength={60}
        aria-label="Name of the game"
        onBlur={(e) => {
          const v = e.target.value.trim();
          if (v && v !== p.game.name) void p.onSave({ ...p.game, name: v });
          else e.target.value = p.game.name;
        }}
        onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
      />
      <span className="faint small">The links you have sent keep working.</span>
    </section>
  );
}

/** One button instead of a room password: it makes every link handed out so far useless. */
function ResetLinks(p: { live: boolean; onReset: () => Promise<void> }) {
  const [asking, setAsking] = useState(false);
  const [done, setDone] = useState(false);
  return (
    <section className="gs-row" data-section="reset">
      <span className="gs-row-title">All links</span>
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
