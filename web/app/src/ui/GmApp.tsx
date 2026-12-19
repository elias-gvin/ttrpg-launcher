// The GM's side: choose the storage folder, manage games, open the table.

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { chatFromLog, logName, type ChatItem } from '../state/chat';
import { gmLink, resetLinks, type Game } from '../state/game';
import type { GmSide, Session } from '../state/session';
import { folderAccessSupported, Store, type OpenResult } from '../state/store';
import { GameSettings } from './GameSettings';
import { JoinScreen, type JoinResult } from './JoinScreen';
import { Table } from './Table';

/** Test aids in the address: #gm&store=test (a private in-browser folder), fake=1, auto=1. */
function flags() {
  const p = new URLSearchParams(location.hash.replace(/^#/, ''));
  return { testStore: p.get('store') === 'test', fake: p.get('fake') === '1', auto: p.get('auto') === '1' };
}

type Live = { gameId: string; joined: JoinResult | null; startedAt?: number; history?: ChatItem[]; saveLog?: boolean; board?: boolean };

// A reload of the GM's page must not end the game (GM, 2026-12-17): this tab remembers
// which session is running and since when, and goes back into it. It also remembers
// whether that session writes its log (N3): absent, from before N3, means it does.
const LIVE_KEY = 'table.gm.live';
function rememberedLive(): { gameId: string; startedAt: number; view: 'settings' | 'table'; saveLog?: boolean; board?: boolean } | null {
  try {
    const v = JSON.parse(sessionStorage.getItem(LIVE_KEY) ?? 'null');
    return v && typeof v.gameId === 'string' && typeof v.startedAt === 'number' ? v : null;
  } catch {
    return null;
  }
}

export function GmApp() {
  const f = useRef(flags()).current;
  const [opened, setOpened] = useState<OpenResult | null>(null);
  const [error, setError] = useState<string>();
  const [games, setGames] = useState<Game[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [currentId, setCurrentId] = useState<string | null>(() => localStorage.getItem('table.gm.game'));
  const [view, setView] = useState<'settings' | 'table'>('settings');
  const [live, setLive] = useState<Live | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const gamesRef = useRef<Game[]>([]);
  gamesRef.current = games;

  const store = opened?.state === 'open' ? opened.store : null;

  useEffect(() => {
    Store.restore(f.testStore).then(setOpened).catch((e: Error) => setError(e.message));
  }, [f.testStore]);

  useEffect(() => {
    if (!store) return;
    setLoaded(false);
    store.listGames().then(async (list) => {
      setGames(list);
      const was = rememberedLive();
      if (was && list.some((g) => g.id === was.gameId)) {
        // The chat so far comes back from the session's log. A session without a log
        // (N3) starts again with an empty chat on this page: there is nothing to read.
        const saveLog = was.saveLog !== false;
        const history = saveLog ? chatFromLog(await store.readLog(was.gameId, logName(was.startedAt))) : [];
        // A board that was shown stays shown (N10); a screen share cannot, the browser asks first.
        setLive({ gameId: was.gameId, joined: null, startedAt: was.startedAt, history, saveLog, board: was.board === true });
        setCurrentId(was.gameId);
        setView(was.view === 'table' ? 'table' : 'settings');
      }
      setLoaded(true);
    }).catch((e: Error) => setError(e.message));
  }, [store]);

  useEffect(() => {
    if (currentId) localStorage.setItem('table.gm.game', currentId);
  }, [currentId]);

  const current = games.find((g) => g.id === currentId) ?? games[0] ?? null;

  const save = async (game: Game) => {
    if (!store) return;
    setGames((list) => (list.some((g) => g.id === game.id) ? list.map((g) => (g.id === game.id ? game : g)) : [...list, game]));
    try {
      await store.saveGame(game);
    } catch (e) {
      setError(`Could not save to the storage folder: ${(e as Error).message}`);
    }
  };

  // What the running session needs from this page. It reads the game through a ref, so
  // changes made in Game settings while the table is open take effect at once.
  const gmSide = useMemo<GmSide>(() => ({
    game: () => gamesRef.current.find((g) => g.id === live?.gameId)!,
    seen: (playerId, name, logged) => {
      const game = gamesRef.current.find((g) => g.id === live?.gameId);
      if (!game) return;
      // With the log off (N3) the time of a visit is not kept either; the name still is,
      // because the player list is where names live.
      if (!logged && game.players.find((p) => p.id === playerId)?.name === name) return;
      void save({
        ...game,
        players: game.players.map((p) => (p.id === playerId ? { ...p, name, ...(logged ? { lastSeen: new Date().toISOString() } : {}) } : p)),
      });
    },
    log: (startedAt, event) => {
      if (live && store) store.log(live.gameId, logName(startedAt), event);
    },
    saveMedia: async (file, blob) => {
      // Throws when nothing was written: the session then keeps the bytes in memory
      // instead of counting on reading them back from the folder.
      if (!live || !store || store.readOnly) throw new Error('not saved');
      await store.saveMedia(live.gameId, file, blob);
    },
    loadMedia: async (file) => (live && store ? store.loadMedia(live.gameId, file) : null),
    // The board (N10) is saved whatever the log switch says: it is game content, not the session log.
    saveBoard: async (text) => {
      if (!live || !store || store.readOnly) throw new Error('not saved');
      await store.saveBoard(live.gameId, text);
    },
    loadBoard: async () => (live && store ? store.loadBoard(live.gameId) : null),
    setAsideBoard: async (text) => {
      if (!live || !store) throw new Error('no folder');
      return store.setAsideBoard(live.gameId, text);
    },
    // Everyone's files and notes (N11), in games/<id>/files/<person>/.
    ...(live && store ? { files: store.filesOf(live.gameId) } : {}),
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [live?.gameId, store]);

  // Whether the board is shown, so a reload of this page shows it again (N10).
  const boardOn = useBoardOn(session);

  useEffect(() => {
    if (!live || !session || session.startedAt === null) return;
    try {
      sessionStorage.setItem(LIVE_KEY, JSON.stringify({ gameId: live.gameId, startedAt: session.startedAt, view, saveLog: session.saveLog, board: session.boardOn }));
    } catch { /* the reload then simply starts fresh */ }
  }, [live, session, view, boardOn]);

  // Game settings changed while the table is open: let the session re-check everyone.
  useEffect(() => {
    session?.recheck();
  }, [games, session]);

  // The GM's name or picture changed while the table is open: show it to everyone now.
  const liveNow = live ? games.find((g) => g.id === live.gameId) : undefined;
  const liveName = liveNow?.gmName;
  const liveAvatar = liveNow?.gmAvatar;
  useEffect(() => {
    if (session && liveName) session.setProfile(liveName, liveAvatar);
  }, [session, liveName, liveAvatar]);

  if (error && !store) return <Gate title="Something went wrong" text={error} />;
  if (!opened || (store && !loaded)) return <Gate title="Loading…" />;

  if (opened.state !== 'open') {
    if (!folderAccessSupported) {
      return (
        <Gate
          title="The GM side needs Chromium, Chrome or Edge"
          text="Games and settings are saved as files in a folder on your computer, and only those browsers can do that. Players can use any modern browser."
        />
      );
    }
    const pick = (fn: () => Promise<OpenResult>) => {
      setError(undefined);
      fn().then(setOpened).catch((e: Error) => {
        if (e.name !== 'AbortError') setError(e.message);
      });
    };
    return opened.state === 'locked' ? (
      <Gate
        title="Open your storage folder"
        text={`Your games are in the folder "${opened.name}". The browser asks for a click before it lets this page use it again.`}
        action={`Open "${opened.name}"`}
        onAction={() => pick(opened.unlock)}
        alt="Choose another folder…"
        onAlt={() => pick(async () => ({ state: 'open', store: await Store.choose() }))}
        error={error}
      />
    ) : (
      <Gate
        title="Choose a storage folder"
        text="Your games, player links and settings are saved as plain files in a folder on this computer, so you can back them up or move them. Pick an empty folder, or one you used before. It will hold room passwords, so keep it private."
        action="Choose folder…"
        onAction={() => pick(async () => ({ state: 'open', store: await Store.choose() }))}
        error={error}
      />
    );
  }

  const liveGame = live ? games.find((g) => g.id === live.gameId) ?? null : null;
  // The two-part switch at the table (GM, 2026-12-19 09:15: "I didn't mean remove the toggle").
  // On Game settings it does not come back to the workspace line: there "Go to the table" in the game's row is the way.
  const switcher = (
    <div className="switch" role="tablist">
      <button role="tab" aria-selected={view === 'table'} className={view === 'table' ? 'on' : ''} data-act="show-table" onClick={() => setView('table')}>🎲 Table</button>
      <button role="tab" aria-selected={view === 'settings'} className={view === 'settings' ? 'on' : ''} data-act="open-settings" onClick={() => setView('settings')}>⚙ Game settings</button>
    </div>
  );

  const openTable = () => {
    if (!current) return;
    if (!live) setLive({ gameId: current.id, joined: null });
    setView('table');
  };

  const sessionOver = () => {
    sessionStorage.removeItem(LIVE_KEY);
    setLive(null);
    setSession(null);
    setView('settings');
  };

  return (
    <>
      {/* The table stays mounted while the GM looks at Game settings, so the call goes on. */}
      {live && liveGame && (
        <div style={{ display: view === 'table' ? 'contents' : 'none' }}>
          {live.joined ? (
            <Table
              link={{ ...gmLink(liveGame, opened.store.gmName), fake: f.fake }}
              id={liveGame.gmId}
              joined={live.joined}
              gm={gmSide}
              topSlot={switcher}
              onSession={setSession}
              startedAt={live.startedAt}
              history={live.history}
              saveLog={live.saveLog}
              board={live.board}
              onProfile={(name, avatar) => void save({ ...liveGame, gmName: name, gmAvatar: avatar })}
              onLeft={sessionOver}
            />
          ) : (
            <div className="with-top">
              <header className="topbar"><span className="game">{liveGame.name}</span><span className="grow" />{switcher}</header>
              <JoinScreen
                key={(liveGame.gmName ?? '') + (liveGame.gmAvatar?.length ?? 0)}
                nameFirst
                fixedAvatar={liveGame.gmAvatar ?? null}
                // Start session goes straight to the table with the devices used last time;
                // the preview stays on screen only if the camera or microphone cannot be opened.
                link={{ ...gmLink(liveGame, opened.store.gmName), fake: f.fake, auto: true }}
                intro="You are the GM of"
                action="open the table"
                onJoin={(joined) => {
                  if (joined.name !== (liveGame.gmName ?? '')) void save({ ...liveGame, gmName: joined.name });
                  setLive({ ...live, gameId: liveGame.id, joined });
                }}
              />
            </div>
          )}
        </div>
      )}
      {(view === 'settings' || !live) && (
        <GameSettings
          store={opened.store}
          games={games}
          current={current}
          liveGameId={live?.gameId ?? null}
          session={session}
          error={error}
          onDismissError={() => setError(undefined)}
          onSelect={setCurrentId}
          onSave={save}
          onRemove={async (game) => {
            await opened.store.removeGame(game.id);
            setGames((list) => list.filter((g) => g.id !== game.id));
            setCurrentId(null);
          }}
          onChangeFolder={async () => {
            const next = await Store.choose();
            setOpened({ state: 'open', store: next });
            setCurrentId(null);
          }}
          onOpenTable={openTable}
          onEndSession={() => {
            // Before the table has opened there is no session to end yet, only the wish to start one.
            if (session) void session.end();
            else sessionOver();
          }}
          onResetLinks={async (game) => {
            // The open table sits in the room of the old secret, and everyone at it holds
            // an old link, so a reset during a game ends the session first.
            if (live?.gameId === game.id && session) await session.end();
            await save(resetLinks(game));
          }}
        />
      )}
    </>
  );
}

function Gate(p: {
  title: string;
  text?: string;
  action?: string;
  onAction?: () => void;
  alt?: string;
  onAlt?: () => void;
  error?: string;
}) {
  return (
    <div className="center">
      <div className="card narrow">
        <h1>{p.title}</h1>
        {p.text && <p className="dim">{p.text}</p>}
        {p.error && <div className="warn">{p.error}</div>}
        {p.action && <button className="primary" onClick={p.onAction}>{p.action}</button>}
        {p.alt && <button className="quiet" onClick={p.onAlt}>{p.alt}</button>}
      </div>
    </div>
  );
}

/** Whether the session shows the board; re-renders only when that changes. */
function useBoardOn(session: Session | null): boolean {
  const subscribe = useCallback((fn: () => void) => session?.subscribe(fn) ?? (() => undefined), [session]);
  return useSyncExternalStore(subscribe, () => !!session?.boardOn);
}
