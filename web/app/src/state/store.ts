// The GM's storage folder: plain files on the GM's machine, through Chromium's File
// System Access API.
//
// Why a folder (GM, 2026-12-16; PRD §5.10): plain files can be backed up, synced and
// moved, and they survive a cleared browser profile. The folder holds room passwords,
// so it must stay private.
//
// Layout:
//   table.json                formatVersion, the app version that last wrote it, GM name
//   games/<game id>/game.json one game
//   removed/<game id>-<time>/ games the GM removed (moved here, never erased)

import { FORMAT_VERSION, linksChanged, normalize, type Game } from './game';

export const APP_VERSION = '0.2.0';
/** The game's board (N10), in the game's folder. */
export const BOARD_FILE = 'board.excalidraw';

interface TableFile {
  formatVersion: number;
  appVersion: string;
  gmName: string;
}

type Dir = FileSystemDirectoryHandle;
type Permission = 'granted' | 'denied' | 'prompt';
interface WithPermission {
  queryPermission(d: { mode: 'readwrite' }): Promise<Permission>;
  requestPermission(d: { mode: 'readwrite' }): Promise<Permission>;
}

export const folderAccessSupported = typeof window !== 'undefined' && 'showDirectoryPicker' in window;

// --- remembering the chosen folder between visits (a handle cannot go in localStorage) ---

function db(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('table', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('handles');
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
}

async function remember(dir: Dir | null): Promise<void> {
  const d = await db();
  await new Promise<void>((resolve, reject) => {
    const tx = d.transaction('handles', 'readwrite');
    if (dir) tx.objectStore('handles').put(dir, 'root');
    else tx.objectStore('handles').delete('root');
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function remembered(): Promise<Dir | null> {
  const d = await db();
  return new Promise((resolve, reject) => {
    const get = d.transaction('handles').objectStore('handles').get('root');
    get.onsuccess = () => resolve((get.result as Dir | undefined) ?? null);
    get.onerror = () => reject(get.error);
  });
}

// --- small file helpers ---

async function readJson<T>(dir: Dir, name: string): Promise<T | null> {
  try {
    const file = await (await dir.getFileHandle(name)).getFile();
    return JSON.parse(await file.text()) as T;
  } catch (err) {
    if ((err as DOMException).name === 'NotFoundError') return null;
    throw err;
  }
}

async function writeJson(dir: Dir, name: string, value: unknown): Promise<void> {
  const handle = await dir.getFileHandle(name, { create: true });
  const w = await handle.createWritable();
  await w.write(JSON.stringify(value, null, 2) + '\n');
  await w.close();
}

async function copyDir(from: Dir, to: Dir): Promise<void> {
  for await (const [name, entry] of from as unknown as AsyncIterable<[string, FileSystemHandle]>) {
    if (entry.kind === 'file') {
      const file = await (entry as FileSystemFileHandle).getFile();
      const w = await (await to.getFileHandle(name, { create: true })).createWritable();
      await w.write(file);
      await w.close();
    } else {
      await copyDir(entry as Dir, await to.getDirectoryHandle(name, { create: true }));
    }
  }
}

// --- the store ---

export type OpenResult =
  | { state: 'none' }
  /** A folder is remembered, but the browser wants a click before it gives access again. */
  | { state: 'locked'; name: string; unlock: () => Promise<OpenResult> }
  | { state: 'open'; store: Store };

export class Store {
  private constructor(
    private readonly root: Dir,
    private table: TableFile,
    /**
     * True when the folder was written by a newer version of the app: it is shown but
     * never changed, so a newer layout cannot be damaged by older code.
     */
    readonly readOnly: boolean,
  ) {}

  get folderName(): string { return this.root.name; }
  get formatVersion(): number { return this.table.formatVersion; }
  get gmName(): string { return this.table.gmName; }

  /** The folder remembered from last time, if any. */
  static async restore(testFolder?: boolean): Promise<OpenResult> {
    if (testFolder) {
      // Automated tests: a private folder inside the browser, same API as a real one.
      const opfs = await navigator.storage.getDirectory();
      return { state: 'open', store: await Store.open(await opfs.getDirectoryHandle('table-test', { create: true })) };
    }
    const dir = await remembered().catch(() => null);
    if (!dir) return { state: 'none' };
    const p = dir as unknown as WithPermission;
    if ((await p.queryPermission({ mode: 'readwrite' })) === 'granted') {
      return { state: 'open', store: await Store.open(dir) };
    }
    return {
      state: 'locked',
      name: dir.name,
      unlock: async () => {
        if ((await p.requestPermission({ mode: 'readwrite' })) !== 'granted') return { state: 'none' };
        return { state: 'open', store: await Store.open(dir) };
      },
    };
  }

  /** Ask the GM to pick a folder. Rejects with AbortError when the picker is closed. */
  static async choose(): Promise<Store> {
    const pick = (window as unknown as {
      showDirectoryPicker(o: { mode: 'readwrite'; id: string }): Promise<Dir>;
    }).showDirectoryPicker;
    const dir = await pick({ mode: 'readwrite', id: 'table-storage' });
    const store = await Store.open(dir);
    await remember(dir);
    return store;
  }

  private static async open(root: Dir): Promise<Store> {
    let table = await readJson<TableFile>(root, 'table.json');
    if (!table) {
      table = { formatVersion: FORMAT_VERSION, appVersion: APP_VERSION, gmName: 'GM' };
      await writeJson(root, 'table.json', table);
    }
    if (typeof table.formatVersion !== 'number') throw new Error('table.json in this folder is not readable.');
    // Older formats would be upgraded here, after copying the old files aside. There is
    // only format 1 so far.
    return new Store(root, table, table.formatVersion > FORMAT_VERSION);
  }

  /**
   * Writes run one after another. Two writes to the same file at the same moment can
   * fail or finish in the wrong order, and the older content would win.
   */
  private queue: Promise<unknown> = Promise.resolve();
  private inTurn<T>(job: () => Promise<T>): Promise<T> {
    const run = this.queue.then(job, job);
    this.queue = run.catch(() => undefined);
    return run;
  }

  private guard(): void {
    if (this.readOnly) throw new Error('This folder was written by a newer version of the app and is read-only here.');
  }

  private async saveTable(change: Partial<TableFile>): Promise<void> {
    this.guard();
    this.table = { ...this.table, ...change, appVersion: APP_VERSION };
    const table = this.table;
    await this.inTurn(() => writeJson(this.root, 'table.json', table));
  }

  setGmName(gmName: string): Promise<void> {
    return this.saveTable({ gmName });
  }

  async listGames(): Promise<Game[]> {
    const games: Game[] = [];
    let dir: Dir;
    try {
      dir = await this.root.getDirectoryHandle('games');
    } catch {
      return games;
    }
    for await (const [, entry] of dir as unknown as AsyncIterable<[string, FileSystemHandle]>) {
      if (entry.kind !== 'directory') continue;
      const game = await readJson<Game>(entry as Dir, 'game.json').catch(() => null);
      if (game && typeof game.id === 'string' && Array.isArray(game.players)) {
        const current = normalize(game);
        games.push(current);
        // A file from before a fixed shared link (guest, watch, rec) existed: save the
        // new links once, or their keys would be different after every reload.
        if (linksChanged(game, current) && !this.readOnly) await this.saveGame(current);
      }
    }
    return games.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  async saveGame(game: Game): Promise<void> {
    this.guard();
    await this.inTurn(async () => {
      const games = await this.root.getDirectoryHandle('games', { create: true });
      const dir = await games.getDirectoryHandle(game.id, { create: true });
      await writeJson(dir, 'game.json', { ...game, formatVersion: FORMAT_VERSION });
    });
  }

  /**
   * Moves the game's folder to removed/, so a mistake can be undone by hand.
   * Why not erase (PRD §5.10): disk space is cheap, a lost campaign is not.
   */
  async removeGame(id: string, now = new Date()): Promise<void> {
    this.guard();
    await this.inTurn(async () => {
      const games = await this.root.getDirectoryHandle('games');
      const from = await games.getDirectoryHandle(id);
      const removed = await this.root.getDirectoryHandle('removed', { create: true });
      const stamp = now.toISOString().replace(/[:.]/g, '-');
      await copyDir(from, await removed.getDirectoryHandle(`${id}-${stamp}`, { create: true }));
      await games.removeEntry(id, { recursive: true });
    });
  }

  // --- session logs: games/<id>/logs/<start time>.jsonl ---

  private pending = new Map<string, string[]>();
  private flushTimer: ReturnType<typeof setTimeout> | null = null;

  /**
   * Adds a line to a session's log. Lines are collected for a moment and written
   * together, because every write to a folder file rewrites the file.
   * Why JSON Lines, one file per session (PRD §7.6a): adding a line cannot damage what
   * is already there, and a crash loses at most the last moment.
   */
  log(gameId: string, file: string, event: object): void {
    if (this.readOnly) return;
    const key = `${gameId}/${file}`;
    const lines = this.pending.get(key) ?? [];
    lines.push(JSON.stringify({ at: new Date().toISOString(), ...event }));
    this.pending.set(key, lines);
    this.flushTimer ??= setTimeout(() => void this.flushLogs(), 300);
  }

  flushLogs(): Promise<void> {
    if (this.flushTimer) clearTimeout(this.flushTimer);
    this.flushTimer = null;
    const batch = this.pending;
    this.pending = new Map();
    return this.inTurn(async () => {
      for (const [key, lines] of batch) {
        const [gameId, file] = key.split('/');
        try {
          const games = await this.root.getDirectoryHandle('games');
          // No "create" for the game: a log line must not bring back a removed game.
          const dir = await (await games.getDirectoryHandle(gameId)).getDirectoryHandle('logs', { create: true });
          const handle = await dir.getFileHandle(file, { create: true });
          const size = (await handle.getFile()).size;
          const w = await handle.createWritable({ keepExistingData: true });
          await w.write({ type: 'write', position: size, data: lines.join('\n') + '\n' });
          await w.close();
        } catch (e) {
          console.warn('Could not write the session log', e);
        }
      }
    });
  }

  // --- chat pictures: games/<id>/media/<file> ---

  /** Keeps a picture from the chat as a plain file next to the logs (DEV-PLAN, M4). */
  async saveMedia(gameId: string, file: string, blob: Blob): Promise<void> {
    if (this.readOnly) return;
    await this.inTurn(async () => {
      const games = await this.root.getDirectoryHandle('games');
      const dir = await (await games.getDirectoryHandle(gameId)).getDirectoryHandle('media', { create: true });
      const w = await (await dir.getFileHandle(file, { create: true })).createWritable();
      await w.write(blob);
      await w.close();
    });
  }

  async loadMedia(gameId: string, file: string): Promise<Blob | null> {
    try {
      const games = await this.root.getDirectoryHandle('games');
      const dir = await (await games.getDirectoryHandle(gameId)).getDirectoryHandle('media');
      return await (await dir.getFileHandle(file)).getFile();
    } catch {
      return null;
    }
  }

  // --- the board (N10): games/<id>/board.excalidraw ---

  /**
   * Keeps the game's board as a plain Excalidraw file, which Excalidraw itself can open.
   * Written whatever "Save full game log" says: the board is part of the game, like its
   * players, not a record of the session.
   */
  async saveBoard(gameId: string, text: string): Promise<void> {
    if (this.readOnly) return;
    await this.inTurn(async () => {
      const dir = await (await this.root.getDirectoryHandle('games')).getDirectoryHandle(gameId);
      const w = await (await dir.getFileHandle(BOARD_FILE, { create: true })).createWritable();
      await w.write(text);
      await w.close();
    });
  }

  /**
   * A saved board that could not be read is copied aside before anything else is done,
   * as board.unreadable-<time>.excalidraw next to it, so nothing the GM drew is lost.
   * Returns the name of the copy.
   */
  async setAsideBoard(gameId: string, text: string): Promise<string> {
    if (this.readOnly) throw new Error('the folder is read-only');
    const name = `board.unreadable-${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}.excalidraw`;
    await this.inTurn(async () => {
      const dir = await (await this.root.getDirectoryHandle('games')).getDirectoryHandle(gameId);
      const w = await (await dir.getFileHandle(name, { create: true })).createWritable();
      await w.write(text);
      await w.close();
    });
    return name;
  }

  /** The game's board as text, or null when it has none. */
  async loadBoard(gameId: string): Promise<string | null> {
    // In turn with the writes, so a board closed and opened again at once reads what was just saved.
    return this.inTurn(async () => {
      try {
        const dir = await (await this.root.getDirectoryHandle('games')).getDirectoryHandle(gameId);
        return await (await (await dir.getFileHandle(BOARD_FILE)).getFile()).text();
      } catch {
        return null;
      }
    });
  }

  /** The text of a session's log, or '' when there is none. */
  async readLog(gameId: string, file: string): Promise<string> {
    await this.flushLogs();
    try {
      const games = await this.root.getDirectoryHandle('games');
      const dir = await (await games.getDirectoryHandle(gameId)).getDirectoryHandle('logs');
      return await (await (await dir.getFileHandle(file)).getFile()).text();
    } catch {
      return '';
    }
  }
}
