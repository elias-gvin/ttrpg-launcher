// The board itself (N10): Excalidraw, loaded only when a board is opened (BoardSlot.tsx
// imports this file lazily, so the table does not pay for Excalidraw until then).
//
// On the GM's page Excalidraw is the editor: every change goes to the session's BoardHost,
// which sends it on, and the board is saved as games/<id>/board.excalidraw a second
// after the last change. On every other page Excalidraw only shows (view mode) what the
// session's BoardClient received, and follows the GM's view until the person moves the
// view themselves.

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { CaptureUpdateAction, Excalidraw, getSceneVersion, loadFromBlob, MainMenu, restoreElements, serializeAsJSON } from '@excalidraw/excalidraw';
import type { OrderedExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import type { AppState, BinaryFileData, BinaryFiles, ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types';
import '@excalidraw/excalidraw/index.css';
import { boardGrid, differs, fileBytes, fileIdsOf, importedScene, MAX_BOARD_FILE_BYTES, scrollFor, sendableFile, validEl, viewOf, type BoardEl, type BoardFile, type Scroll } from '../state/board';
import { download } from './download';
import { BoardControls } from './BoardControls';
import { Marks } from './Marks';
import { appliedTheme, subscribeAppliedTheme, type ThemeBase } from './theme';
import { features } from '../config';
import { BoardFiles, type BoardAction } from './BoardFiles';
import type { Session } from '../state/session';

// Excalidraw's fonts come from this site (copied next to the build by vite.config.ts), not
// from its CDN: a page at the table loads nothing from third parties. Only the large
// Chinese, Japanese and Korean font is left out; Excalidraw then falls back to its CDN for it.
declare global { interface Window { EXCALIDRAW_ASSET_PATH?: string | string[] } }
window.EXCALIDRAW_ASSET_PATH = new URL('./excalidraw-assets/', document.baseURI).href;

const scrollOf = (a: AppState): Scroll => ({ scrollX: a.scrollX, scrollY: a.scrollY, zoom: a.zoom.value });

/** Only shared scene content affects autosave. Local tools and navigation do not. */
function sharedState(viewBackgroundColor = '#ffffff', grid?: ReturnType<typeof boardGrid>) {
  return {
    viewBackgroundColor, gridModeEnabled: grid?.gridModeEnabled ?? false,
    gridSize: (grid?.gridSize ?? 20) as AppState['gridSize'], gridStep: grid?.gridStep ?? 5,
  };
}

const saveKey = (els: readonly OrderedExcalidrawElement[], files: BinaryFiles, app: AppState) =>
  `${getSceneVersion(els)}:${Object.keys(files).length}:${app.viewBackgroundColor}:${JSON.stringify(boardGrid(app))}`;

const plural = (n: number, one: string, many: string) => (n === 1 ? one : `${n} ${many}`);

/** For tests and for a look in the page's inspector: how many elements are shown, and at what zoom. */
function mark(box: HTMLElement | null, els: readonly { isDeleted?: boolean }[] | null, app: AppState | null) {
  if (!box) return;
  if (els) box.dataset.els = String(els.filter((e) => !e.isDeleted).length);
  if (app) box.dataset.grid = String(app.gridModeEnabled);
  if (app) box.dataset.zoom = app.zoom.value.toFixed(3);
}

/**
 * Excalidraw hands out its API before it loads its first scene, and that load then replaces
 * whatever was put in meanwhile (with an empty scene: no initialData is given). It calls
 * `initialData` inside that load, and the scene is in place by the next task: `ready`
 * resolves then. Until it does, nothing is put on the board.
 */
function sceneGate(): { ready: Promise<void>; initialData: () => null } {
  let open = () => undefined as void;
  const ready = new Promise<void>((r) => { open = r; });
  return { ready, initialData: () => { setTimeout(open, 0); return null; } };
}

export default function Board({ session, follow }: { session: Session; follow?: 'always' }) {
  const theme = useSyncExternalStore(subscribeAppliedTheme, appliedTheme);
  return session.isGm ? <GmBoard session={session} theme={theme} /> : <ViewBoard session={session} theme={theme} always={follow === 'always'} />;
}

/** The GM's board: the editor. */
function GmBoard({ session, theme }: { session: Session; theme: ThemeBase }) {
  const api = useRef<ExcalidrawImperativeAPI | null>(null);
  const viewport = useRef<(app:AppState) => void>(() => {});
  const [gate] = useState(sceneGate);
  /** The saved board has been put in place; changes before that are Excalidraw starting up. */
  const ready = useRef(false);
  const seen = useRef('');
  const reported = useRef(false);
  const [dialog, choose] = useState<BoardAction>();
  const saves = session.boardSaves;
  const [recovery, offer] = useState<{ text: string; decide: (restore: boolean) => void }>();
  const [, refresh] = useState(0);
  /**
   * The saved board could not be read: this board is never saved, or the empty board would
   * be written over the GM's drawing a second later.
   */
  const noSave = useRef(false);
  /** What the others do not get: pictures too large, pictures of a kind they do not take, web embeds. */
  const [held, setHeld] = useState({ big: 0, kind: 0, embeds: 0 });
  const [tooLarge, setTooLarge] = useState(session.boardHost.tooLarge);
  const [problem, setProblem] = useState<string>();
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    saves.onChange = () => refresh(n => n + 1);
    const warn = (event: BeforeUnloadEvent) => {
      if (!saves.dirty) return;
      saves.checkpoint();
      event.preventDefault();
      event.returnValue = true;
    };
    const hidden = () => { if (document.hidden) void saves.flush(); };
    window.addEventListener('beforeunload', warn);
    window.addEventListener('pagehide', saves.checkpoint);
    document.addEventListener('visibilitychange', hidden);
    return () => {
      saves.onChange = () => {};
      saves.checkpoint();
      void saves.flush();
      window.removeEventListener('beforeunload', warn);
      window.removeEventListener('pagehide', saves.checkpoint);
      document.removeEventListener('visibilitychange', hidden);
    };
  }, [saves]);

  // Load the board saved with the game, then let changes through.
  const start = async (a: ExcalidrawImperativeAPI) => {
    let text: string | null = null;
    // Else Excalidraw's own start could wipe the loaded board, and the empty one be saved over it.
    await gate.ready;
    try {
      await saves.settled();
      text = await session.loadBoardFile();
      const draft = await saves.recover(text);
      if (!box.current) return;
      let restore = false;
      if (draft) {
        restore = await new Promise<boolean>(decide => offer({ text: draft, decide }));
        if (!box.current) return;
        offer(undefined);
        if (restore) {
          if (text) await session.setAsideBoardFile(text, 'before-restore');
          text = draft;
        } else await saves.discard();
      }
      if (!box.current) return;
      if (text !== null) {
        const data = await loadFromBlob(new Blob([text], { type: 'application/json' }), null, null);
        if (!box.current) return;
        if (data.files) a.addFiles(Object.values(data.files));
        a.updateScene({ elements: data.elements, appState: sharedState(data.appState.viewBackgroundColor, boardGrid(data.appState)), captureUpdate: CaptureUpdateAction.NEVER });
        a.history.clear();
        a.scrollToContent();
        if (!restore) seen.current = saveKey(a.getSceneElementsIncludingDeleted(), a.getFiles(), data.appState as AppState);
      } else {
        // No board yet: an untouched empty one is not written.
        seen.current = saveKey(a.getSceneElementsIncludingDeleted(), a.getFiles(), a.getAppState());
      }
    } catch (e) {
      // Never saved over: first a copy of the file that could not be read, then the GM is told.
      noSave.current = true;
      const why = (e as Error)?.message || String(e);
      if (text) {
        try {
          const name = await session.setAsideBoardFile(text);
          setProblem(`The saved board could not be read; it was kept as ${name}. Changes are not saved until board.excalidraw is fixed or moved out of the game's folder.`);
        } catch (e2) {
          setProblem(`The saved board could not be read (${why}), nor copied aside (${(e2 as Error)?.message || e2}). It is left as it is; changes are not saved until it is fixed or moved out of the game's folder.`);
        }
      } else {
        setProblem(`The saved board could not be read (${why}). Saving is paused. Check folder access and reopen the board.`);
      }
    }
    ready.current = true;
    refresh(n => n + 1);
    report(a.getSceneElementsIncludingDeleted(), a.getAppState(), a.getFiles());
    void openPending(a);
  };

  /** The board file the GM chose in Files (N11) that is not on the board yet. */
  const opened = useRef(0);
  /**
   * Puts a board file from the GM's files on the board, as Excalidraw's own "Open" does: it
   * replaces the scene, is sent to everyone and saved as the game's board; the file itself
   * is not changed. One step of undo takes it back.
   */
  const openPending = async (a: ExcalidrawImperativeAPI) => {
    const p = session.boardLoad;
    if (!p || p.seq === opened.current || !ready.current || !box.current) return;
    if (noSave.current) { session.finishBoardLoad(p.seq, false); return; }
    opened.current = p.seq;
    try {
      const data = await loadFromBlob(new Blob([p.text], { type: 'application/json' }), null, null);
      if (!box.current || session.boardLoad !== p) return;
      const scene = importedScene(data.elements, data.files ?? {}, a.getFiles());
      if (scene.files.length) a.addFiles(scene.files);
      a.updateScene({ elements: scene.elements, appState: sharedState(data.appState.viewBackgroundColor, boardGrid(data.appState)), captureUpdate: CaptureUpdateAction.IMMEDIATELY });
      a.scrollToContent();
      // Different files can have identical version sums. Publish the actual replacement.
      seen.current = '';
      report(a.getSceneElementsIncludingDeleted(), a.getAppState(), a.getFiles());
      session.finishBoardLoad(p.seq);
      setProblem(undefined);
    } catch (e) {
      if (!box.current || !session.finishBoardLoad(p.seq, false)) return;
      setProblem(`“${p.name}” could not be opened on the board: ${(e as Error)?.message || e}`);
    }
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => session.subscribe(() => { if (api.current) void openPending(api.current); }), [session]);

  const report = (els: readonly OrderedExcalidrawElement[], app: AppState, files: BinaryFiles) => {
    if (!ready.current) return;
    viewport.current(app);
    mark(box.current, els, app);
    const v = viewOf(scrollOf(app), app.width, app.height);
    if (v) session.boardHost.setView(v);
    const key = saveKey(els, files, app);
    if (key === seen.current && reported.current) return;
    const changed = key !== seen.current;
    seen.current = key;
    reported.current = true;
    session.boardHost.setScene(els as unknown as BoardEl[], files as unknown as Record<string, BoardFile>, app.viewBackgroundColor, boardGrid(app));
    const used = fileIdsOf(els as unknown as BoardEl[]);
    let big = 0;
    let kind = 0;
    for (const id of used) {
      const f = files[id] as unknown as BoardFile | undefined;
      if (!f || sendableFile(f)) continue;
      if (fileBytes(f) > MAX_BOARD_FILE_BYTES) big++;
      else kind++;
    }
    // Web embeds would make every page load a site somebody chose; BoardHost leaves them out.
    // (Excalidraw has no option to take the tool away, only the picture tool.)
    const embeds = els.filter((e) => !e.isDeleted && !validEl(e)).length;
    setHeld((h) => (h.big === big && h.kind === kind && h.embeds === embeds ? h : { big, kind, embeds }));
    if (changed && !noSave.current) saves.change(() => serializeAsJSON(els, app, files, 'local'));
  };

  useEffect(() => {
    const host = session.boardHost;
    host.onNote = () => setTooLarge(host.tooLarge);
    setTooLarge(host.tooLarge);
    return () => { host.onNote = () => undefined; };
  }, [session]);

  const notes = [
    problem,
    noSave.current && session.boardHidden && 'Reopen the board after fixing the save problem to show it to players.',
    tooLarge && 'The board is too large to send: the others do not see the latest changes. Remove some of it (large pictures first).',
    held.big > 0 && `${plural(held.big, 'A picture', 'pictures')} on the board ${held.big === 1 ? 'is' : 'are'} over 3.2 MB: the others do not see ${held.big === 1 ? 'it' : 'them'}.`,
    held.kind > 0 && `${plural(held.kind, 'A picture', 'pictures')} on the board ${held.kind === 1 ? 'is' : 'are'} not PNG, JPEG, WebP or GIF: the others do not see ${held.kind === 1 ? 'it' : 'them'}.`,
    held.embeds > 0 && `${plural(held.embeds, 'A web embed', 'web embeds')} on the board ${held.embeds === 1 ? 'is' : 'are'} not shown to the others.`,
  ].filter((n): n is string => !!n);

  return (
    <div className="board-in" data-board="gm" ref={box} onKeyDownCapture={e => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
      const key = e.key.toLowerCase();
      if (key !== 's' && key !== 'o') return;
      e.preventDefault();
      e.stopPropagation();
      if (!dialog) choose(key === 's' ? 'save' : 'open');
    }}>
      <Excalidraw
        excalidrawAPI={(a) => {
          if (api.current) return;
          api.current = a;
          void start(a);
        }}
        initialData={gate.initialData}
        onChange={report}
        theme={theme}
        validateEmbeddable={false}
        UIOptions={{ canvasActions: { toggleTheme: false, loadScene: false, saveToActiveFile: false } }}
      >
        <MainMenu>
          <MainMenu.Item onSelect={() => choose('open')}>Open…</MainMenu.Item>
          <MainMenu.Item onSelect={() => choose('save')}>Save as…</MainMenu.Item>
          <MainMenu.DefaultItems.SaveAsImage />
          <MainMenu.DefaultItems.ClearCanvas />
          <MainMenu.Separator />
          <MainMenu.DefaultItems.ChangeCanvasBackground />
          <MainMenu.DefaultItems.Help />
        </MainMenu>
      </Excalidraw>
      {features.boardAnnotations && <Marks viewport={viewport} session={session} />}
      <BoardControls session={session} ready={ready.current && !noSave.current} />
      {dialog && <BoardFiles session={session} mode={dialog} close={() => choose(undefined)} snapshot={() => {
        const a = api.current;
        if (!a || !ready.current) throw new Error('Wait for the board to load.');
        return new Blob([serializeAsJSON(a.getSceneElements(), a.getAppState(), a.getFiles(), 'local')], {type:'application/json'});
      }} />}
      {recovery && <dialog className="board-files" ref={d => { if (d && !d.open) d.showModal(); }} onCancel={e => e.preventDefault()}>
        <h3>Unsaved board found</h3>
        <p>Restoring this browser’s draft keeps a separate copy of the current board in the game folder.</p>
        <button onClick={() => download(new Blob([recovery.text]), 'draft.excalidraw')}>Download draft</button>
        <button onClick={() => recovery.decide(false)}>Discard draft</button>
        <button className="primary" data-act="restore-draft" onClick={() => recovery.decide(true)}>Restore draft</button>
      </dialog>}
      {saves.dirty && !saves.error && !notes.length && <div className="board-note" role="status">Saving…</div>}
      {(notes.length > 0 || saves.error) && (
        <div className="board-note bad" data-board-note>
          {saves.error && <div role="alert">{saves.error} <button className="quiet" onClick={saves.flush}>Retry save</button></div>}
          {notes.map((n) => <div key={n}>{n}</div>)}
        </div>
      )}
    </div>
  );
}

/** Everyone else: the board as the GM draws it, view only, following the GM's view. */
function ViewBoard({ session, theme, always }: { session: Session; theme: ThemeBase; always: boolean }) {
  const client = session.boardClient;
  const api = useRef<ExcalidrawImperativeAPI | null>(null);
  const viewport = useRef<(app:AppState) => void>(() => {});
  const [gate] = useState(sceneGate);
  const [following, setFollowing] = useState(true);
  const followRef = useRef(true);
  followRef.current = following;
  /** Elements already handed to Excalidraw, by ID, so only changed ones are restored again. */
  const shown = useRef(new Map<string, { version: number; el: OrderedExcalidrawElement }>());
  const filesGiven = useRef(new Set<string>());
  const drawnRev = useRef(-1);
  const firstFit = useRef(false);
  /** The view this page last put in place, and for what canvas size. */
  const applied = useRef<{ s: Scroll; w: number; h: number } | null>(null);
  /** When the person last touched the board (pointer, wheel, keys): a view change right after is theirs. */
  const touched = useRef(0);
  const box = useRef<HTMLDivElement>(null);

  const applyView = (a: ExcalidrawImperativeAPI) => {
    const v = client.view;
    const app = a.getAppState();
    if (!v || !(app.width > 0 && app.height > 0)) return;
    const s = scrollFor(v, app.width, app.height);
    applied.current = { s, w: app.width, h: app.height };
    a.updateScene({ appState: { scrollX: s.scrollX, scrollY: s.scrollY, zoom: { value: s.zoom as AppState['zoom']['value'] } }, captureUpdate: CaptureUpdateAction.NEVER });
  };

  const draw = () => {
    const a = api.current;
    if (!a || client.rev === drawnRev.current) return;
    drawnRev.current = client.rev;
    const next: OrderedExcalidrawElement[] = [];
    const keep = new Map<string, { version: number; el: OrderedExcalidrawElement }>();
    for (const e of client.els) {
      const had = shown.current.get(e.id);
      let el = had && had.version === e.version ? had.el : undefined;
      if (!el) {
        // Excalidraw's own check and repair of every field, on what came over the wire.
        el = restoreElements([e as never], null, { refreshDimensions: false, repairBindings: false })[0];
        if (!el) continue;
      }
      keep.set(e.id, { version: e.version, el });
      next.push(el);
    }
    shown.current = keep;
    const newFiles: BinaryFileData[] = [];
    for (const f of client.files.values()) {
      if (filesGiven.current.has(f.id)) continue;
      filesGiven.current.add(f.id);
      newFiles.push(f as unknown as BinaryFileData);
    }
    if (newFiles.length) a.addFiles(newFiles);
    a.updateScene({ elements: next, appState: sharedState(client.bg, client.grid), captureUpdate: CaptureUpdateAction.NEVER });
    if (followRef.current && client.view) applyView(a);
    else if (!firstFit.current && client.whole && next.length) {
      // No view from the GM yet: show everything once.
      firstFit.current = true;
      a.scrollToContent();
    }
  };

  useEffect(() => {
    client.onChange = draw;
    session.wantBoard(true);
    return () => {
      client.onChange = () => undefined;
      session.wantBoard(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session]);

  const onChange = (els: readonly OrderedExcalidrawElement[], app: AppState) => {
    viewport.current(app);
    mark(box.current, els, app);
    const last = applied.current;
    const a = api.current;
    if (!a || !followRef.current) return;
    // The GM's view came while the board had no size yet: put it in place now.
    if (!last) return void (client.view && applyView(a));
    // The window or the chat changed the canvas size: fit the GM's view again.
    if (app.width !== last.w || app.height !== last.h) return applyView(a);
    // The view moved, right after the person touched the board: they took over.
    if (!always && differs(scrollOf(app), last.s) && Date.now() - touched.current < 800) setFollowing(false);
  };

  const followAgain = () => {
    setFollowing(true);
    followRef.current = true;
    if (api.current) applyView(api.current);
  };

  const touch = () => { touched.current = Date.now(); };
  return (
    <>
    <div className="board-in" data-board="view" ref={box} data-following={following ? '1' : '0'} onPointerDownCapture={touch} onWheelCapture={touch} onKeyDownCapture={touch} onTouchStartCapture={touch}>
      <Excalidraw
        excalidrawAPI={(a) => {
          if (api.current) return;
          // Not before Excalidraw's own start: it would wipe a scene that had already come
          // (a reload while the board is shown).
          void gate.ready.then(() => {
            api.current = a;
            drawnRev.current = -1;
            draw();
          });
        }}
        initialData={gate.initialData}
        onChange={onChange}
        viewModeEnabled
        theme={theme}
        validateEmbeddable={false}
        UIOptions={{ canvasActions: { changeViewBackgroundColor: false, clearCanvas: false, export: false, loadScene: false, saveAsImage: false, saveToActiveFile: false, toggleTheme: false } }}
      >
        <MainMenu>
          <MainMenu.DefaultItems.Help />
        </MainMenu>
      </Excalidraw>
      {features.boardAnnotations && <Marks viewport={viewport} session={session} />}
    </div>
    {/* Outside the board, so its click does not count as the person moving the view. */}
    {!following && !always && client.view && (
      <button className="board-follow primary" data-act="board-follow" onClick={followAgain}>Follow the GM</button>
    )}
    </>
  );
}
