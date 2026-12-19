// Game settings: one long sheet per game, with a list on the left whose entries jump to a
// place on the sheet and unfold what they name (design version 12, accepted by the GM on
// 2026-12-18; reasons in DEV-PLAN.md, "Building version 12 of Game settings").
//
// Order from the top: the workspace (the folder all games live in), the game (a drop-down
// of the games in that folder), then the game's settings as cards. The GM's own name,
// picture, microphone, camera, sound, layout and theme use the same components as the
// settings panel at the table (ui/Pickers.tsx), so the two look and behave alike.

import { Fragment, useEffect, useRef, useState } from 'react';
import { guestLink, newGame, newGuestKey, newPlayer, playerLink, REC, recordingLink, savesLog, type Game, type Player } from '../state/game';
import { allowed, cleanName, extsFor, freeName, GM_FILES, kindOf, limitFor, limitsLine, MAX_FILES, type FileEntry } from '../state/files';
import { sizeText } from '../state/chat';
import { loadPrefs, savePrefs } from '../state/prefs';
import { randomId, type RecChoices, type RecShow } from '../protocol/link';
import { listDevices, openTrack, type Devices } from '../rtc/media';
import { BIG_TILE_PX, bigTileFull, QUALITIES, type Quality } from '../rtc/quality';
import type { Session } from '../state/session';
import type { Store } from '../state/store';
import { BASES, READY_TINTS, tintOf } from './colors';
import type { LayoutPref } from './layout';
import { useLiveDevices } from './liveDevices';
import { AccentPicker, accentOfTheme, BackgroundPicker, DeviceSettings, FontPicker, LayoutPicker, ResetLook, ScaleRow, ThemePicker } from './Pickers';
import { ProfileBlock } from './Profile';
import { ReportProblem } from './Report';
import { applyTheme, baseFor, clampScale, enforceTheme, fontOf, ownBackground, type FontId, type ThemePref } from './theme';
import { Avatar } from './Tile';
import { useSession } from './Table';

type SaveGame = (game: Game) => Promise<boolean>;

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
  onSave: SaveGame;
  onRemove: (game: Game) => Promise<void>;
  onChangeFolder: () => Promise<void>;
  onOpenTable: () => void;
  /** Ends the running session for everyone. */
  onEndSession: () => void;
  onResetLinks: SaveGame;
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
  /** Whose file lists are unfolded on the sheet. Kept here so the "Files" shortcut on the left shows and changes the same state as the rows. */
  const [filesOpen, setFilesOpen] = useState<ReadonlySet<string>>(new Set());
  const [streamsOpen, setStreamsOpen] = useState(false);
  useEffect(() => setFilesOpen(new Set()), [game?.id]);
  const [here, pin] = useHere(!!game && !creating);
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
    if (!await p.onSave(g)) return;
    p.onSelect(g.id);
    setCreating(false);
  };

  /** Is the part a shortcut unfolds open now? "Files" is open while anyone's list is. */
  const isOpen = (u: Unfold) => (u === 'files' ? [...filesOpen].some((id) => id === GM_FILES || !!game?.players.some((x) => x.id === id)) : streamsOpen);
  // A jump must be seen (the worry with one long page): scroll there, and outline the place for a moment.
  // A shortcut to a folded part opens it on the first click and folds it on the second (GM, 2026-12-18 14:45);
  // it scrolls there both times, so the change is seen.
  const go = (key: string, anchor: string, unfold?: Unfold) => {
    pin(key);
    if (unfold === 'files') setFilesOpen(isOpen('files') ? new Set() : new Set([GM_FILES, ...(game?.players.map((x) => x.id) ?? [])]));
    if (unfold === 'streams') setStreamsOpen(!streamsOpen);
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
          <span className="faint small ws-count">· {games.length} {games.length === 1 ? 'game' : 'games'} in this folder</span>
          <span className="grow" />
          <span className="faint small ws-hint">Another folder shows its own games</span>
          <button className="ws-btn" disabled={p.liveGameId !== null} title={p.liveGameId ? 'End the session first' : `Storage format v${store.formatVersion}`} onClick={() => void p.onChangeFolder().catch(() => undefined)}>Change…</button>
        </span>
      </header>
      {/* One bar for the game (board version 12): its name is the drop-down, then who you are, the state of the session and its buttons. */}
      {sheet && (
        <div className="gs-bar">
          {/* A drop-down, not a strip of buttons: a strip breaks past four or five games (GM, 2026-12-18). */}
          <div className="picker" onClick={(e) => e.stopPropagation()}>
            <button className="picker-btn" data-act="picker" onClick={() => setPicker(!picker)}>{game.name} ▾</button>
            {picker && (
              <div className="popover down">
                <span className="label pop-head">GAMES IN THIS WORKSPACE</span>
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
          <span className="gs-tag">GM</span>
          <span className="grow" />
          <SessionButtons liveHere={liveHere} otherLive={otherLive} onStart={p.onOpenTable} onEnd={p.onEndSession} />
        </div>
      )}
      <div className="gs">
        {sheet && (
          <nav className="gs-nav" aria-label="Places on this page">
            {NAV.map((n) => {
              const inside = here !== n.id && !!n.sub?.some((x) => (x.unfold ?? x.id) === here);
              return (
                <div key={n.id}>
                  <button className={'gs-nav-top' + (inside ? ' inside' : '')} data-nav={n.id} aria-current={here === n.id ? 'location' : undefined} onClick={() => go(n.id, n.id)}>{n.label}</button>
                  {n.sub?.map((x) => {
                    const key = x.unfold ?? x.id;
                    return (
                      <button
                        key={x.label}
                        className="gs-nav-sub"
                        data-nav={key}
                        aria-current={here === key ? 'location' : undefined}
                        aria-expanded={x.unfold ? isOpen(x.unfold) : undefined}
                        title={x.unfold ? (isOpen(x.unfold) ? 'Open: click to fold' : 'Folded: click to go there and open') : undefined}
                        onClick={() => go(key, x.id, x.unfold)}
                      >
                        {x.unfold && <span className="arrow" aria-hidden>{isOpen(x.unfold) ? '▾' : '▸'}</span>}
                        {x.label}
                      </button>
                    );
                  })}
                </div>
              );
            })}
            <ReportProblem role="GM (Game settings)" />
          </nav>
        )}
        <main className="settings">
          {p.error && <div className="banner bad">{p.error} <button className="quiet" onClick={p.onDismissError}>Dismiss</button></div>}
          {readOnly && (
            <div className="banner">
              This folder was saved by a newer version of the app (format {store.formatVersion}). It is shown read-only here so nothing gets damaged. Reload the page to get the current version.
            </div>
          )}

          {/* While a new game is being named, the current one is out of the picture (GM, 2026-12-17). */}
          {creating && <div className="title-row"><h1>New game</h1></div>}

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
              <Card id="people" title="People" sub="Who is in this game and how they get in. Files of a person unfold from their row.">
                <Players key={game.id} game={game} store={store} readOnly={readOnly} session={liveHere ? p.session : null} open={filesOpen} onOpen={setFilesOpen} onSave={p.onSave} />
                <Guests key={game.id} game={game} readOnly={readOnly} onSave={p.onSave} />
                <PrivateMessages game={game} readOnly={readOnly} onSave={p.onSave} />
              </Card>

              <Card id="you" title="You" sub="Your name and picture in this game. The same block a player has in their settings.">
                <You game={game} fallbackName={store.gmName} readOnly={readOnly} liveHere={liveHere} onSave={p.onSave} />
              </Card>

              <Card id="devices" title="Mic, camera and sound" sub="This device, the same in every game. The same rows a player has behind the gear at the table.">
                <DevicesCard live={liveHere} />
              </Card>

              <Card id="look" title="Layout and appearance" sub="The same picture controls a player gets; the rows marked GM only are added for you.">
                {/* Keyed by game: a colour pick still waiting to be saved goes to its own game when another is opened. */}
                <Look key={game.id} game={game} readOnly={readOnly} tableOpen={p.liveGameId !== null} onSave={p.onSave} />
              </Card>

              <Card id="quality" title="Call quality" sub="For the call itself: how much video everyone sends. Recording links are not affected, they always get the best.">
                <VideoQuality game={game} readOnly={readOnly} onSave={p.onSave} />
              </Card>

              <Card id="recording" title="Streaming and recording" sub="Everything that leaves the table as a stream or a file. Recording links are watch-only; nobody sees them in the call.">
                <Recording key={game.id} game={game} readOnly={readOnly} open={streamsOpen} onOpen={setStreamsOpen} onSave={p.onSave} />
                <GameLog game={game} readOnly={readOnly} session={liveHere ? p.session : null} onSave={p.onSave} />
              </Card>

              <Card id="game" title="The whole game" sub="Rarely needed. Each asks first.">
                <WholeGame key={game.id} game={game} readOnly={readOnly} live={liveHere} onSave={p.onSave} onReset={() => p.onResetLinks(game)} onRemove={() => setRemoving(true)} />
              </Card>
            </>
          )}
          {!sheet && <ReportProblem role="GM (Game settings)" />}
        </main>
      </div>
    </div>
  );
}

/**
 * Which entry of the left list is "here" (GM, 2026-12-18 14:42: the list should highlight
 * the part you are looking at). The window scrolls; the place whose top has passed nearest
 * under the top of the window wins, and at the very bottom the last section wins, so a short
 * last section can still be reached. A click pins its entry at once and holds it while the
 * page glides there; the first scroll after the glide has stopped is the person's own, and
 * the list follows the page again.
 */
function useHere(on: boolean): [string, (key: string) => void] {
  const [here, setHere] = useState(NAV[0].id);
  const pinned = useRef<{ key: string; settled: boolean } | null>(null);
  const quiet = useRef<ReturnType<typeof setTimeout> | null>(null);
  const settle = () => {
    if (quiet.current) clearTimeout(quiet.current);
    quiet.current = setTimeout(() => { if (pinned.current) pinned.current.settled = true; }, 180);
  };
  useEffect(() => {
    if (!on) return;
    // In page order: each section, and the shortcuts with a place of their own.
    const keys = NAV.flatMap((n) => [n.id, ...(n.sub ?? []).filter((x) => !x.unfold || x.id !== n.id).map((x) => x.unfold ?? x.id)]);
    const anchorOf = (key: string) => NAV.flatMap((n) => n.sub ?? []).find((x) => (x.unfold ?? x.id) === key)?.id ?? key;
    const spy = () => {
      if (pinned.current) {
        if (!pinned.current.settled) return settle();
        pinned.current = null;
      }
      const line = 90;
      const doc = document.documentElement;
      let now = keys[0];
      if (window.scrollY + window.innerHeight >= doc.scrollHeight - 2 && window.scrollY > 0) now = NAV[NAV.length - 1].id;
      else {
        for (const k of keys) {
          const el = document.querySelector(`[data-anchor="${anchorOf(k)}"]`);
          if (el && el.getBoundingClientRect().top <= line) now = k;
        }
      }
      setHere(now);
    };
    spy();
    window.addEventListener('scroll', spy, { passive: true });
    window.addEventListener('resize', spy);
    return () => { window.removeEventListener('scroll', spy); window.removeEventListener('resize', spy); };
  }, [on]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { if (quiet.current) clearTimeout(quiet.current); }, []);
  const pin = (key: string) => {
    pinned.current = { key, settled: false };
    setHere(key);
    settle();
  };
  return [here, pin];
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
      <span className="end-ask">
        <span className="gs-state" title="Until you start, players, guests and spectators see “The game has not started yet”">Not started</span>
        <button className="primary start-btn" data-act="start-session" disabled={p.otherLive} title={p.otherLive ? 'End the session of the other game first' : undefined} onClick={p.onStart}>
          Start session
        </button>
      </span>
    );
  }
  return !asking ? (
    <span className="end-ask">
      <span className="gs-state live">● Session is on</span>
      <button className="danger-btn start-btn" data-act="end-session" onClick={() => setAsking(true)}>End session</button>
      <button className="primary start-btn" data-act="go-table" onClick={p.onStart}>Go to the table →</button>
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
function You(p: { game: Game; fallbackName: string; readOnly: boolean; liveHere: boolean; onSave: SaveGame }) {
  const name = p.game.gmName || p.fallbackName;
  return (
    <section className="set" data-section="start">
      <ProfileBlock
        draftKey={'profile:' + p.game.gmId}
        saved={{ name, avatar: p.game.gmAvatar }}
        onSave={async (x) => {
          if (!await p.onSave({ ...p.game, gmName: x.name, gmAvatar: x.avatar })) throw new Error('Profile not saved');
        }}
        readOnly={p.readOnly}
        hooks="gm"
        note={(p.liveHere ? 'The session is running: the players see a change when you press Save.' : 'Saved with Save. May differ from game to game.') + ' The same block is in Settings at the table.'}
      />
    </section>
  );
}

function CopyButton({ text, path = false }: { text: string; path?: boolean }) {
  const [result, setResult] = useState<{ text: string; ok: boolean }>();
  useEffect(() => {
    if (!result?.ok) return;
    const t = setTimeout(() => setResult(undefined), 1500);
    return () => clearTimeout(t);
  }, [result]);
  const copy = async () => {
    setResult(undefined);
    try {
      await navigator.clipboard.writeText(text);
      setResult({ text, ok: true });
    } catch {
      setResult({ text, ok: false });
    }
  };
  return (
    <>
      <button type="button" className="quiet" data-link={path ? undefined : text} onClick={copy}>
        {result?.text === text && result.ok ? 'Copied ✓' : path ? 'Copy path' : '⧉ Copy link'}
      </button>
      {result?.text === text && !result.ok && (
        <label className="manual-copy small" role="alert">
          Copy failed. Select and copy manually.
          <input readOnly value={text} onFocus={e => e.currentTarget.select()} />
        </label>
      )}
    </>
  );
}

function status(p: Player, session: Session | null): { text: string; live: boolean } {
  // Only "in the session" is shown (GM, 2026-12-16: "never joined yet" and dates are
  // excessive). lastSeen is still saved with the player.
  return session?.roster.has(p.id) ? { text: 'in the session', live: true } : { text: '', live: false };
}

// The same units as the limits (1 MB = 1,000,000 bytes), so a file of 3.1 MB is never shown against a limit of "3.0 MB".
const kb = sizeText;

/** How many files a person's unfolded list shows before "… N more". */
const FILES_SHOWN = 6;
/** The files changed last, which are the ones most likely looked for. */
const newest = (files: FileEntry[]) => [...files].sort((a, b) => b.at - a.at).slice(0, FILES_SHOWN);

/** The text of a file's extension, without the dot. */
const extOf = (name: string) => /\.([A-Za-z0-9]{1,10})$/.exec(name)?.[1] ?? '';

/**
 * A person's files, folded under their row (GM, 2026-12-18: rarely needed parts fold).
 * The GM can put files into anyone's folder from here, by dropping them or with "Add
 * files…" (GM, 2026-12-18 12:00: the files part "doesn't allow to open dir and to put my
 * own files"). This replaces the earlier rule that the GM changes a player's files only
 * with the file manager (OPEN-QUESTIONS 77). Nothing is ever overwritten: a file whose
 * name is taken is saved under the next free name. Opening and editing stay at the table.
 */
function FileFold(p: { person: string; gameId: string; files: FileEntry[] | undefined; mine: boolean; readOnly: boolean; note?: string; onAdd: (files: File[]) => void; onOpen: () => void }) {
  const [over, setOver] = useState(false);
  const [all, setAll] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const path = `games/${p.gameId}/files/${p.person}/`;
  return (
    <div
      className={'gs-fold' + (over ? ' over' : '')}
      data-files-of={p.person}
      onDragOver={(e) => { if (p.readOnly) return; e.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { if (p.readOnly) return; e.preventDefault(); setOver(false); p.onAdd([...e.dataTransfer.files]); }}
    >
      {p.files === undefined ? <span className="faint small">Reading the folder…</span>
        : p.files.length === 0 ? <span className="faint small">No files yet.</span>
          : (
            <div className="gs-files">
              {/* A long list would push everything else away (GM, 2026-12-18): the newest few, then "… N more". */}
              {(all ? p.files : newest(p.files)).map((f) => <span key={f.name} className="gs-file" title={new Date(f.at).toLocaleString()}>{f.name} <span className="faint">{kb(f.bytes)}</span></span>)}
              {p.files.length > FILES_SHOWN && (
                <button type="button" className="quiet gs-more" data-act="files-more" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `… ${p.files.length - FILES_SHOWN} more`}</button>
              )}
            </div>
          )}
      {!p.readOnly && (
        <div className="gs-drop">
          <span className="faint small grow" data-files-limits title={`Kinds: ${extsFor(p.mine).map((x) => '.' + x).join(', ')}`}>Drop files here{p.mine ? '' : ' to give them to this player'} · {limitsLine(p.mine).split(' · ').map((part, i) => <Fragment key={i}>{i > 0 && ' · '}<span className="nowrap">{part}</span></Fragment>)}</span>
          <input ref={input} type="file" multiple hidden data-files-input accept={extsFor(p.mine).map((x) => '.' + x).join(',')} onChange={(e) => { p.onAdd([...(e.target.files ?? [])]); e.target.value = ''; }} />
          <button type="button" className="set-step" data-act="add-files" onClick={() => input.current?.click()}>Add files…</button>
          <button type="button" className="set-step" data-act="open-folder" title="Opens the system's file dialog at this folder. Files you pick there from another place are added here." onClick={p.onOpen}>Open folder</button>
        </div>
      )}
      {p.note && <div className="small set-enforced" data-files-note>{p.note}</div>}
      <div className="faint small gs-path">
        Folder: <span className="mono">{path}</span> inside the workspace folder
        <CopyButton text={path} path />
        <span>· {p.mine ? 'you open and edit them in the Files panel at the table' : 'the player opens and edits them at the table'}</span>
      </div>
    </div>
  );
}

function Players(p: { game: Game; store: Store; readOnly: boolean; session: Session | null; open: ReadonlySet<string>; onOpen: (open: ReadonlySet<string>) => void; onSave: SaveGame }) {
  const { game } = p;
  const [menu, setMenu] = useState<string | null>(null);
  const [adding, setAdding] = useState('');
  const [files, setFiles] = useState<Record<string, FileEntry[]>>({});
  const { open } = p;
  const [refresh, setRefresh] = useState(0);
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
  useEffect(read, [game.id, idKey, open.size, refresh]);

  const [notes, setNotes] = useState<Record<string, string>>({});
  /** Puts files into a person's folder. Never replaces a file: a taken name gets the next free one. */
  const addFiles = async (person: string, list: File[]) => {
    const gm = person === GM_FILES;
    const taken = [...(await p.store.listFiles(game.id, person).catch(() => [] as FileEntry[]))].map((f) => f.name);
    const said: string[] = [];
    let added = 0;
    for (const file of list) {
      const clean = cleanName(file.name);
      const kind = allowed(clean, gm) ? kindOf(clean) : null;
      if (!kind) { said.push(`“${file.name}” is not a kind of file ${gm ? 'the app keeps' : 'a player keeps'}`); continue; }
      // A player's file travels to their page when they open it, so it is held to what can travel (MAX_SENT_BYTES).
      if (file.size > limitFor(kind, gm)) { said.push(`“${file.name}” is too big (${kb(file.size)}, at most ${kb(limitFor(kind, gm))})`); continue; }
      if (taken.length >= MAX_FILES) { said.push(`the folder is full (${MAX_FILES} files)`); break; }
      const ext = extOf(clean);
      const name = freeName(clean.slice(0, clean.length - ext.length - 1), ext, taken);
      try {
        await p.store.writeFile(game.id, person, name, file);
        taken.push(name);
        added++;
        if (name !== clean) said.push(`“${clean}” was there already, saved as “${name}”`);
      } catch (e) {
        said.push(`“${file.name}” could not be saved: ${(e as Error)?.message || String(e)}`);
      }
    }
    setNotes((n) => ({ ...n, [person]: [added ? `Added ${added} ${added === 1 ? 'file' : 'files'}.` : '', ...said.map((x) => x + '.')].filter(Boolean).join(' ') }));
    setRefresh((n) => n + 1);
  };

  /** The system's file dialog at the person's folder. Files picked from elsewhere are added; files already in the folder are left as they are. */
  const openFolder = async (person: string) => {
    try {
      const picked = await p.store.showFolder(game.id, person);
      const here = new Map((await p.store.listFiles(game.id, person).catch(() => [] as FileEntry[])).map((f) => [f.name, f]));
      const fresh = picked.filter((f) => { const same = here.get(f.name); return !(same && same.bytes === f.size && same.at === f.lastModified); });
      if (fresh.length) await addFiles(person, fresh);
      else setRefresh((n) => n + 1);
    } catch (e) {
      setNotes((n) => ({ ...n, [person]: `Could not open the folder: ${(e as Error)?.message || String(e)}` }));
    }
  };

  const toggle = (id: string) => {
    const next = new Set(open);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    p.onOpen(next);
  };
  const filesButton = (id: string) => (
    <button className="quiet gs-files-btn" data-act="files" aria-expanded={open.has(id)} onClick={() => toggle(id)}>
      {open.has(id) ? '▾' : '▸'} Files · {files[id]?.length ?? '…'}
    </button>
  );

  return (
    <section data-section="players">
      <div className="list">
        <div className="line-wrap">
          <div className="line" data-gm-row>
            <Avatar name={game.gmName || p.store.gmName} image={game.gmAvatar} />
            <span className="name-fixed">{game.gmName || p.store.gmName}</span>
            <span className="status small">you, the GM</span>
            <span className="grow" />
            {filesButton(GM_FILES)}
            <span className="faint small no-link">no link needed</span>
          </div>
          {open.has(GM_FILES) && <FileFold person={GM_FILES} gameId={game.id} files={files[GM_FILES]} mine readOnly={p.readOnly} note={notes[GM_FILES]} onAdd={(l) => void addFiles(GM_FILES, l)} onOpen={() => void openFolder(GM_FILES)} />}
        </div>
        {game.players.map((pl) => {
          const st = status(pl, p.session);
          return (
            <div className="line-wrap" key={pl.id}>
              <div className="line" data-player={pl.name}>
                <Avatar name={pl.name} />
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
              {open.has(pl.id) && <FileFold person={pl.id} gameId={game.id} files={files[pl.id]} mine={false} readOnly={p.readOnly} note={notes[pl.id]} onAdd={(l) => void addFiles(pl.id, l)} onOpen={() => void openFolder(pl.id)} />}
            </div>
          );
        })}
        {game.players.length === 0 && <div className="faint small">No players yet.</div>}
      </div>
      {!p.readOnly && (
        <form className="form add" onSubmit={(e) => { e.preventDefault(); if (adding.trim()) { void set([...game.players, newPlayer(adding)]); setAdding(''); } }}>
          <input value={adding} maxLength={40} placeholder="New player’s name" aria-label="New player’s name" onChange={(e) => setAdding(e.target.value)} />
          <button data-act="add-player" disabled={!adding.trim()} title="Creates a link for this player. It stays the same for every session, so you send it once.">Add player</button>
        </form>
      )}
    </section>
  );
}

function Guests(p: { game: Game; readOnly: boolean; onSave: SaveGame }) {
  const { game } = p;
  const [replaced, setReplaced] = useState<string | null>(null);
  const [menu, setMenu] = useState<string | null>(null);
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [menu]);
  const rows = [
    { id: 'guest', title: 'Guest player', text: 'Types a name, talks and rolls. Shown as “Name (Guest)”.' },
    { id: 'watch', title: 'Spectator', text: 'Watches and listens only. Everyone sees how many are watching.' },
  ];
  return (
    <section data-section="guests" data-anchor="guests">
      <div className="set-title">Anyone with the link</div>
      <div className="list">
        {rows.map((row) => {
          const g = game.guestLinks.find((x) => x.id === row.id);
          if (!g) return null;
          return (
            <div className="line" key={row.id} data-guest={row.id}>
              <span className="link-title">{row.title}</span>
              <span className="faint small grow">{replaced === row.id ? 'Replaced ✓ the old link is off, copy the new one.' : row.text}</span>
              <CopyButton text={guestLink(base(), game, g)} />
              {!p.readOnly && (
                <div className="picker" onClick={(e) => e.stopPropagation()}>
                  <button className="quiet" aria-label={`More for the ${row.title.toLowerCase()} link`} onClick={() => setMenu(menu === row.id ? null : row.id)}>⋮</button>
                  {menu === row.id && (
                    <div className="popover down right">
                      {/* Behind the menu as on a player's row: it is rare, and it cuts off everyone who has the link. */}
                      <button className="item" data-act="new-guest-link" onClick={async () => {
                        setMenu(null);
                        setReplaced(null);
                        if (!await p.onSave(newGuestKey(game, row.id))) return;
                        setReplaced(row.id);
                        setTimeout(() => setReplaced(null), 2500);
                      }}>
                        ↻ Replace link (the old one stops working)
                      </button>
                    </div>
                  )}
                </div>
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
  { id: 'screen', label: 'Board or shared screen' },
  { id: 'person', label: 'One person' },
  { id: 'sound', label: 'Sound only' },
  { id: 'music', label: 'Music only' },
];

/**
 * Recording links for OBS (N2). In front: one link that records everything, which is what
 * the GM uses nine times out of ten ("90% of the time I will use only the common link,
 * which records everything and which I can easily paste into OBS"). Folded under it: one
 * row per separate stream (the screen, the faces, the sound, each person), and below the
 * list a builder for any other combination. Every link has the same key, so "Replace
 * links" and "Reset all links" stop all of them.
 */
function Recording(p: { game: Game; readOnly: boolean; open: boolean; onOpen: (open: boolean) => void; onSave: SaveGame }) {
  const { game } = p;
  const [rec, setRec] = useState<RecChoices>({ show: 'all', names: true, sound: true });
  const [replaced, setReplaced] = useState(false);
  const [menu, setMenu] = useState(false);
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(false);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [menu]);
  // Guests get a new ID on every visit, so only the GM and listed players can be picked.
  const people = [{ id: game.gmId, name: game.gmName ? `${game.gmName} (GM)` : 'GM' }, ...game.players.map((x) => ({ id: x.id, name: x.name }))];
  const who = rec.who && people.some((x) => x.id === rec.who) ? rec.who : people[0].id;
  const audioOnly = rec.show === 'sound' || rec.show === 'music';
  const choices: RecChoices = {
    ...rec, who: rec.show === 'person' ? who : undefined,
    sound: audioOnly || rec.sound, names: !audioOnly && rec.names,
  };
  const link = recordingLink(base(), game, choices);
  const everything = recordingLink(base(), game, { show: 'all', names: true, sound: true });
  const streams: { key: string; name: string; what: string; choices: RecChoices }[] = [
    { key: 'screen', name: 'Board or shared screen', what: 'follows the GM, no sound', choices: { show: 'screen', names: false, sound: false } },
    { key: 'faces', name: 'Faces', what: 'all cameras with names, no sound', choices: { show: 'faces', names: true, sound: false } },
    { key: 'music', name: 'Music only', what: 'no voices or shared audio', choices: { show: 'music', names: false, sound: true } },
    { key: 'sound', name: 'Sound only', what: 'voices, music and shared audio, no picture', choices: { show: 'sound', names: false, sound: true } },
    ...people.map((x) => ({ key: x.id, name: x.name, what: 'camera and voice of one person', choices: { show: 'person' as RecShow, who: x.id, names: false, sound: true } })),
  ];
  return (
    <>
      <section className="gs-front" data-section="record-all">
        <div className="gs-front-main">
          <b>Record everything</b>
          <span className="faint small">The table as players see it: faces, what is shown, all sound in one. Paste into OBS as a Browser Source.</span>
          <span className="faint small">{game.recQuality === 'call' ? 'Picture: the same as the call, for every recording link. Lighter on everyone’s upload.' : 'Picture: the best every camera can send, for every recording link.'}</span>
          {replaced && <span className="small set-enforced">Replaced ✓ every old recording link is off, copy the new ones.</span>}
        </div>
        {/* A switch on the link the GM uses most (GM, 2026-12-18: "I'd probably have some switch anyway. Especially, for the Record everything").
            It speaks for every recording link: the pages that send cannot tell one recording link from another. */}
        <div className="seg" role="radiogroup" aria-label="Picture for recording" title="For all recording links. Best: the sharpest picture every camera can send, whatever the call quality. Same as the call: lighter, for when upload is short.">
          <button role="radio" aria-checked={game.recQuality !== 'call'} className={game.recQuality !== 'call' ? 'on' : ''} data-rec-quality="best" disabled={p.readOnly} onClick={() => void p.onSave({ ...game, recQuality: undefined })}>Best</button>
          <button role="radio" aria-checked={game.recQuality === 'call'} className={game.recQuality === 'call' ? 'on' : ''} data-rec-quality="call" disabled={p.readOnly} onClick={() => void p.onSave({ ...game, recQuality: 'call' })}>Same as the call</button>
        </div>
        <span className="gs-link mono" title={everything}>{everything}</span>
        <CopyButton text={everything} />
        {!p.readOnly && (
          <div className="picker" onClick={(e) => e.stopPropagation()}>
            <button className="quiet" aria-label="More for the recording links" onClick={() => setMenu(!menu)}>⋮</button>
            {menu && (
              <div className="popover down right">
                <button className="item" data-act="new-rec-link" onClick={async () => {
                  setMenu(false);
                  setReplaced(false);
                  if (!await p.onSave(newGuestKey(game, REC))) return;
                  setReplaced(true);
                  setTimeout(() => setReplaced(false), 2500);
                }}>
                  ↻ Replace all recording links (the old ones stop working)
                </button>
              </div>
            )}
          </div>
        )}
      </section>

      <div data-anchor="streams" className="gs-foldbox">
        <button className="gs-fold-btn" data-act="streams" aria-expanded={p.open} onClick={() => p.onOpen(!p.open)}>
          <span className="arrow">{p.open ? '▾' : '▸'}</span>
          <b>Separate streams · {streams.length}</b>
          <span className="faint small">only what is shown, only the sound, one per person</span>
        </button>
        {/* Stays in the page while folded, so the choices below are kept. */}
        <div className="gs-fold-body" hidden={!p.open}>
          <div className="list" data-section="streams">
            {streams.map((st) => (
              <div className="line" key={st.key} data-stream={st.key}>
                <Avatar name={st.name} />
                <span className="link-title">{st.name}</span>
                <span className="faint small grow">{st.what}</span>
                <CopyButton text={recordingLink(base(), game, st.choices)} />
              </div>
            ))}
          </div>
          <div data-section="recording" className="gs-builder">
            <div className="faint small">Any other combination: choose, copy, then choose again for the next OBS source.</div>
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
                <input type="checkbox" data-rec-names checked={choices.names} disabled={audioOnly} onChange={(e) => setRec({ ...rec, names: e.target.checked })} />
                Names on tiles
              </label>
              <label className="inline small">
                <input type="checkbox" data-rec-sound checked={choices.sound} disabled={audioOnly} onChange={(e) => setRec({ ...rec, sound: e.target.checked })} />
                {rec.show === 'person' ? 'Voice' : rec.show === 'music' ? 'Music' : 'Full mix (voices, music and shared audio)'}
              </label>
              <span className="grow" />
              <CopyButton text={link} />
            </div>
          </div>
          <div className="faint small">Use one full mix or combine individual voices with Music only. Mixing both duplicates audio. Existing links keep their original sound settings.</div>
          <div className="faint small">In OBS: Sources → + → Browser, paste the link, set the size you record in (for example 1920 × 1080), and tick “Control audio via OBS” to mix its sound.</div>
        </div>
      </div>
      <div className="set-title">Kept on disk</div>
    </>
  );
}

/**
 * "Save full game log" (N3, GM item 69): checked by default. Off means nothing of the
 * session reaches the folder, so the box must say what that costs: the GM's page then
 * cannot bring the chat back after a reload.
 */
function GameLog(p: { game: Game; readOnly: boolean; session: Session | null; onSave: SaveGame }) {
  const on = savesLog(p.game);
  const running = p.session?.isGm ? p.session.saveLog : undefined;
  return (
    <section className="gs-check" data-section="game-log" data-anchor="game-log">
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
              ? ' · the chat (direct messages too), rolls, pictures and who came and went are saved in this game\'s folder. Unticked, nothing is saved: a reload of your page loses the chat and its pictures, and blind rolls from before it can no longer be revealed.'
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
 * "Show direct messages in my chat" (N9, left open in M3): on for new games. When on, everyone's
 * chat says so, because private must not silently stop being private. Only messages sent
 * while it is on are shown, so switching it on does not open up older ones.
 */
function PrivateMessages(p: { game: Game; readOnly: boolean; onSave: SaveGame }) {
  return (
    <section className="gs-check" data-section="private">
      <label className="inline small grow">
        <input
          type="checkbox"
          data-game-show-private
          checked={!!p.game.showPrivate}
          disabled={p.readOnly}
          onChange={(e) => void p.onSave({ ...p.game, showPrivate: e.target.checked || undefined })}
        />
        <span>
          Show direct messages in my chat
          <span className="faint"> · messages between players appear in your chat, marked “Direct: Ann → Bob”. Everyone's chat then says “The GM sees direct messages in live chat”. Only messages sent while this is on are shown.</span>
        </span>
      </label>
    </section>
  );
}

const QUALITY_WHAT: Record<Quality, string> = {
  auto: 'Auto follows the number of people: fewer people, sharper cameras. Right for most tables.',
  low: 'Low is for weak connections: small pictures, 15 frames a second.',
  balanced: 'Balanced: medium cameras for everyone.',
  high: 'High: sharp cameras; needs a good upload at every seat.',
};

/** The most people at the table with which Auto still sends a big tile at full size (from the rule itself, never typed). */
const autoFullUpTo = () => {
  let n = 1;
  while (n < 50 && bigTileFull('auto', n)) n++;
  return n; // n - 1 viewers + the sender
};

/**
 * What a camera shown big gets with each choice (GM, 2026-12-18: "I still get low qual image
 * in the big screen"; measured 2026-12-19, DEV-PLAN). Said plainly, so nobody has to guess.
 */
function bigWhat(q: Quality): string {
  const what = bigWhatFor(q);
  return q === 'high' || q === 'auto' ? what + ' Measured with Chrome; a player on Firefox may still send a smaller picture.' : what;
}

function bigWhatFor(q: Quality): string {
  const big = `A camera shown big (Speaker big, the only other person, or any tile wider than ${BIG_TILE_PX} px)`;
  if (q === 'high') return `${big} comes at full size, 1280×720, at no extra upload.`;
  if (q === 'auto') return `${big} comes at full size, 1280×720, while the table has up to ${autoFullUpTo()} people; with more it is as sharp as a small tile.`;
  return `${big} is no sharper than a small tile: too little for 1280×720 to stay smooth. Choose High, or Auto with up to ${autoFullUpTo()} people, for that.`;
}

/**
 * Room video quality (N1): how much each camera sends to each viewer. Only the GM sets
 * it (decided 2026-12-16 and 12-17); every page applies it to what it sends. Its own
 * section (GM, 2026-12-18), one row with the four choices in sight.
 */
function VideoQuality(p: { game: Game; readOnly: boolean; onSave: SaveGame }) {
  const q: Quality = p.game.quality ?? 'auto';
  return (
    <section data-section="quality" className="gs-rows">
      <div className="set-row">
        <span className="set-label grow">Overall bitrate<span className="faint"> · players have no setting of their own</span></span>
        <div className="seg" role="radiogroup" aria-label="Overall bitrate">
          {QUALITIES.map((x) => (
            <button key={x.id} role="radio" aria-checked={q === x.id} className={q === x.id ? 'on' : ''} data-quality-pick={x.id} disabled={p.readOnly} onClick={() => void p.onSave({ ...p.game, quality: x.id === 'auto' ? undefined : x.id })}>
              {x.label}
            </button>
          ))}
        </div>
      </div>
      <div className="faint small">{QUALITY_WHAT[q]} The shared screen always stays sharper than a camera.</div>
      <div className="faint small" data-quality-big>{bigWhat(q)}</div>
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

  if (live) return <div className="gs-rows"><DeviceSettings {...live} /></div>;
  const cleanup = prefs.cleanup !== false;
  return (
    <div className="gs-rows">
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
function Look(p: { game: Game; readOnly: boolean; tableOpen: boolean; onSave: SaveGame }) {
  const getLive = useLiveDevices();
  const live = getLive();
  const [prefs, setPrefs] = useState(loadPrefs);
  const own = {
    layout: live?.layout ?? prefs.layout ?? 'auto',
    theme: live?.theme ?? prefs.theme ?? 'system',
    accent: live ? live.accent : prefs.accent,
    scale: live?.scale ?? clampScale(prefs.scale ?? 1),
    font: live ? live.font : fontOf(prefs.font),
    background: live ? live.background : ownBackground(prefs.background, baseFor(prefs.theme ?? 'system')),
  };
  const setOwn = {
    layout: (l: LayoutPref) => (live ? live.onLayout(l) : setPrefs(savePrefs({ layout: l }))),
    theme: (t: ThemePref) => { if (live) live.onTheme(t); else { setPrefs(savePrefs({ theme: t })); applyTheme(); } },
    accent: (a: string | undefined) => { if (live) live.onAccent(a); else { setPrefs(savePrefs({ accent: a })); applyTheme(); } },
    scale: (v: number) => { if (live) live.onScale(v); else { setPrefs(savePrefs({ scale: clampScale(v) })); applyTheme(); } },
    font: (f: FontId) => { if (live) live.onFont(f); else { setPrefs(savePrefs({ font: f === 'default' ? undefined : f })); applyTheme(); } },
    background: (v: string | undefined) => {
      if (live) return live.onBackground(v);
      const now = loadPrefs();
      setPrefs(savePrefs({ background: { ...now.background, [baseFor(now.theme ?? 'system')]: v } }));
      applyTheme();
    },
    resetLook: () => { if (live) live.onResetLook(); else { setPrefs(savePrefs({ font: undefined, accent: undefined, background: undefined })); applyTheme(); } },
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
  /** Back to the plain theme for everyone: no colours of the game's own. */
  const clearGame = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    draftRef.current = undefined;
    setDraft(undefined);
    void p.onSave({ ...gameRef.current, themeCustom: undefined });
  };
  const setForAll = (on: boolean) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    draftRef.current = undefined;
    setDraft(undefined);
    // Ticked: everyone gets what this screen shows now, the GM's own accent and background
    // included, so nothing jumps for the GM (2026-12-19).
    const base = baseNow();
    // An own colour equal to the theme's own counts as none, so the game is not "custom" for nothing.
    const accent = on && own.accent && own.accent !== BASES[base].accent ? own.accent : undefined;
    const tint = !on ? undefined : tintOf(base, own.background);
    const themeCustom = accent || tint ? { accent: accent ?? BASES[base].accent, tint: tint ?? plainTint(base) } : undefined;
    void p.onSave({ ...gameRef.current, theme: on ? base : undefined, themeCustom });
  };
  const gameBase = p.game.theme ?? 'dark';
  const pickTheme = (t: ThemePref) => {
    if (!forAll) return setOwn.theme(t);
    if (t === 'system' || t === gameBase) return;
    // The game's colours follow to the other base: the theme's own stays the theme's own,
    // and a ready background becomes the same ready background made for that base.
    const c = waiting();
    let themeCustom = c;
    if (c) {
      const from = gameBase;
      const ready = READY_TINTS[from].find((r) => r.hex === c.tint);
      const accent = c.accent === BASES[from].accent ? BASES[t].accent : c.accent;
      const tint = c.tint === plainTint(from) ? plainTint(t) : ready ? tintOf(t, ready.id)! : c.tint;
      themeCustom = accent === BASES[t].accent && tint === plainTint(t) ? undefined : { accent, tint };
    }
    void p.onSave({ ...gameRef.current, theme: t, themeCustom });
  };
  /** One of the game's two colours changed; both back to the theme's own means no colours of its own. */
  const changeGame = (next: { accent: string; tint: string }) => {
    if (next.accent === BASES[gameBase].accent && next.tint === plainTint(gameBase)) return clearGame();
    change(next);
  };
  const gameAccent = draft?.accent ?? BASES[gameBase].accent;
  const gameTint = draft?.tint ?? plainTint(gameBase);
  const pickAccent = (a: string | undefined) => (forAll ? changeGame({ accent: a ?? BASES[gameBase].accent, tint: gameTint }) : setOwn.accent(a));
  const pickBackground = (v: string | undefined) => (forAll ? changeGame({ accent: gameAccent, tint: tintOf(gameBase, v) ?? plainTint(gameBase) }) : setOwn.background(v));
  const resetLook = () => {
    if (!forAll) return setOwn.resetLook();
    setOwn.font('default');
    clearGame();
  };
  const lookChanged = own.font !== 'default' || (forAll ? !!draft : !!own.accent || !!own.background);
  const forAllNote = forAll ? '; for everyone' : '';

  return (
    <div className="gs-rows" data-set="look" data-section="theme">
      <div className="set-row tall">
        <span className="set-label grow">Layout<span className="faint"> · where the faces go while a screen is shared</span></span>
        <div className="gs-pick"><LayoutPicker value={own.layout} onChange={setOwn.layout} full /></div>
      </div>
      <div className="set-row tall" data-anchor="theme">
        <span className="set-label grow">Theme{forAll && <span className="faint"> · for everyone at this table</span>}</span>
        <div className="gs-pick"><ThemePicker value={forAll ? gameBase : own.theme} onChange={pickTheme} locked={forAll && p.readOnly} noSystem={forAll} /></div>
      </div>
      <div className="set-row">
        <span className="set-label grow">Accent colour<span className="faint"> · the first one is the theme's own colour{forAllNote}</span></span>
        <AccentPicker value={forAll ? (draft && draft.accent !== BASES[gameBase].accent ? draft.accent : undefined) : own.accent} own={forAll ? BASES[gameBase].accent : accentOfTheme(own.theme)} onChange={pickAccent} locked={forAll && p.readOnly} />
      </div>
      <div className="set-row" data-theme-custom-row>
        <span className="set-label grow">Background<span className="faint"> · mixed into the page and panels; text stays readable{forAllNote}</span></span>
        <BackgroundPicker base={forAll ? gameBase : baseFor(own.theme)} value={forAll ? (draft && draft.tint !== plainTint(gameBase) ? draft.tint : undefined) : own.background} onChange={pickBackground} locked={forAll && p.readOnly} />
      </div>
      <div className="set-row tall">
        <span className="set-label grow">Font<span className="faint"> · for this computer{forAll ? '; each player keeps their own' : ''}</span></span>
        <div className="gs-pick"><FontPicker value={own.font} onChange={setOwn.font} /></div>
      </div>
      <ScaleRow scale={own.scale} onScale={setOwn.scale} />
      <div className="set-row">
        <span className="grow" />
        <ResetLook changed={lookChanged} onReset={resetLook} note={forAll ? "Your font, and the game's accent colour and background" : undefined} />
      </div>
      <label className="set-row check">
        <input type="checkbox" data-game-theme-all checked={forAll} disabled={p.readOnly} onChange={(e) => setForAll(e.target.checked)} />
        <span className="grow">
          Same theme for every player in this game <span className="gs-badge">GM only</span>
          <br />
          <span className="faint small">
            {forAll
              ? `On: players get the ${custom ? 'custom ' : ''}${gameBase} theme chosen above with its accent colour and background, and those rows in their settings are greyed out; font and size stay each player's own. “System” is off, because a game cannot follow each computer.`
              : 'On: players get your theme, accent colour and background, and those rows in their settings are greyed out; font and size stay each player\'s own. Off: the rows above are for this computer only.'}
          </span>
        </span>
      </label>
      {/* Not decided yet (GM, 2026-12-17: "under a feature flag in the GM's settings"); may change or go. */}
      <label className="set-row check" data-section="trying">
        <input
          type="checkbox"
          data-game-big-avatars
          checked={!!p.game.bigAvatars}
          disabled={p.readOnly}
          onChange={(e) => void p.onSave({ ...p.game, bigAvatars: e.target.checked || undefined })}
        />
        <span className="grow">
          Big pictures when the camera is off <span className="gs-badge">GM only</span> <span className="gs-badge quiet">being tried</span>
          <br />
          <span className="faint small">A person's picture fills most of their tile instead of a small circle. For everyone at this table.</span>
        </span>
      </label>
    </div>
  );
}

/**
 * Rename, reset all links, remove: three buttons as on the board, each asking first.
 * A game is not renamed or removed while its table is open: the links in use carry the name.
 */
function WholeGame(p: { game: Game; readOnly: boolean; live: boolean; onSave: SaveGame; onReset: () => Promise<boolean>; onRemove: () => void }) {
  const [mode, setMode] = useState<'rename' | 'reset' | null>(null);
  const [name, setName] = useState(p.game.name);
  const [done, setDone] = useState(false);
  if (p.readOnly) return <div className="faint small">This folder is read-only here.</div>;
  return (
    <>
      <div className="gs-actions">
        <button data-act="rename-game" disabled={p.live} title={p.live ? 'End the session first' : undefined} onClick={() => { setName(p.game.name); setMode(mode === 'rename' ? null : 'rename'); }}>Rename game…</button>
        <button className="danger-btn" data-act="reset-links" onClick={() => { setMode('reset'); setDone(false); }}>Reset all links…</button>
        <button className="danger-btn" data-act="remove-game" disabled={p.live} title={p.live ? 'End the session first' : undefined} onClick={p.onRemove}>Remove game…</button>
      </div>
      {mode === 'rename' && (
        <form className="gs-ask" data-section="rename" onSubmit={(e) => { e.preventDefault(); const v = name.trim(); if (v && v !== p.game.name) void p.onSave({ ...p.game, name: v }); setMode(null); }}>
          <input className="grow" autoFocus data-game-name value={name} maxLength={60} aria-label="Name of the game" onChange={(e) => setName(e.target.value)} />
          <button type="button" onClick={() => setMode(null)}>Cancel</button>
          <button className="primary small-btn" disabled={!name.trim()}>Rename</button>
          <span className="faint small">The links you have sent keep working.</span>
        </form>
      )}
      {mode === 'reset' && (
        <div className="gs-ask" data-section="reset">
          <span className="grow small">
            Every player, guest, spectator and recording link stops working and gets replaced.
            {p.live && <b> The table is open: this ends the session for everyone.</b>} You then send the new links.
          </span>
          <button onClick={() => setMode(null)}>Cancel</button>
          <button className="danger-btn solid" data-act="reset-links-yes" onClick={() => void p.onReset().then(saved => { setMode(null); setDone(saved); })}>Reset all links</button>
        </div>
      )}
      {done && <div className="small set-enforced">Done. Every link is new: copy them again and send them out.</div>}
    </>
  );
}
