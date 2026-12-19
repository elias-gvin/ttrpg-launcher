import { FilesHost } from './files';
import { personalDisk } from './personalDisk';

type Directory = FileSystemDirectoryHandle;
type Parent = Directory & {
  queryPermission(options: { mode: 'readwrite' }): Promise<PermissionState>;
  requestPermission(options: { mode: 'readwrite' }): Promise<PermissionState>;
};
type Choice = { mode: 'browser' } | { mode: 'folder'; parent: Parent };
type Picker = (options: { mode: 'readwrite'; id: string }) => Promise<Parent>;

async function preference(key: string[], choice?: Choice): Promise<Choice | undefined> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open('table-personal-files', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('locations');
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  return new Promise((resolve, reject) => {
    const tx = db.transaction('locations', choice ? 'readwrite' : 'readonly');
    db.close();
    const store = tx.objectStore('locations');
    const req = choice ? store.put(choice, key) : store.get(key);
    tx.oncomplete = () => resolve(choice ?? req.result);
    tx.onabort = () => reject(tx.error ?? new Error('Could not access the saved folder choice.'));
  });
}

/** Dedicated to one room and seat. No invitation secrets or player names go on disk. */
export class PersonalFiles {
  host: FilesHost | null = null;
  location = '';
  error = '';
  busy = false;
  private readonly picker = typeof window === 'undefined' ? undefined
    : (window as Window & { showDirectoryPicker?: Picker }).showDirectoryPicker?.bind(window);
  get canPick(): boolean { return !!this.picker; }
  private readonly key: string[];
  private pending: Parent | null = null;
  get needsPermission(): boolean { return this.pending !== null; }

  constructor(room: string, seat: string, private readonly changed: () => void) {
    this.key = [room, seat];
  }

  /** Never prompt or create a missing directory on a return visit. */
  restore(): Promise<void> {
    if (this.host || this.pending) return Promise.resolve();
    return this.run(async () => {
      const choice = await preference(this.key);
      if (!choice) return;
      if (choice.mode === 'folder' && await choice.parent.queryPermission({ mode: 'readwrite' }) !== 'granted') {
        this.pending = choice.parent;
        this.location = choice.parent.name;
        return;
      }
      await this.open(choice, false);
    });
  }

  choose(mode: 'browser' | 'folder' | 'reconnect'): Promise<void> {
    return this.run(async () => {
      // Invoke the picker or permission request in the original click, before any storage work.
      if (mode === 'reconnect') {
        const parent = this.pending;
        if (!parent || await parent.requestPermission({ mode: 'readwrite' }) !== 'granted') {
          throw new Error('Allow read and write access to reconnect this folder.');
        }
        await this.open({ mode: 'folder', parent }, false);
      } else if (mode === 'folder') {
        if (!this.picker) throw new Error('Folder selection is unavailable in this browser.');
        let parent: Parent;
        try {
          parent = await this.picker({ mode: 'readwrite', id: 'personal-files' });
        } catch (e) {
          if ((e as DOMException).name === 'AbortError') return;
          throw e;
        }
        await this.open({ mode, parent }, true);
      } else {
        await this.open({ mode }, true);
      }
    });
  }

  private async open(choice: Choice, create: boolean) {
    const parent = choice.mode === 'folder' ? choice.parent : await navigator.storage.getDirectory();
    // Fixed-length, case-insensitive-safe names even on a shared external drive.
    const scope = new TextEncoder().encode(JSON.stringify(this.key));
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', scope));
    const name = 'Table-' + Array.from(hash.slice(0, 12), n => n.toString(16).padStart(2, '0')).join('');
    const dir = await parent.getDirectoryHandle(name, { create });
    if (create) await preference(this.key, choice);
    this.host = new FilesHost(personalDisk(dir));
    this.location = choice.mode === 'folder' ? `${parent.name}/${dir.name}` : 'This browser';
    this.pending = null;
  }

  private async run(task: () => Promise<void>) {
    if (this.busy) return;
    this.busy = true;
    this.error = '';
    this.changed();
    try {
      await task();
    } catch (e) {
      this.error = (e as DOMException)?.name === 'NotFoundError'
        ? 'The saved folder is missing. Check the drive or choose a location.'
        : (e as Error)?.message || 'Could not open your files.';
    } finally {
      this.busy = false;
      this.changed();
    }
  }
}
