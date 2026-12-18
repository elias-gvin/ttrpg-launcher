// Notes whose editor closed before their text was saved (review of N11): the GM's page was
// away, did not answer, or the file had changed or gone in the game's folder. The text is
// kept here for as long as the page is open, tried again every RETRY_MS while there is hope,
// and handed back to the editor when the note is opened again. The browser asks before the
// page is left while anything is kept here.

import type { FileEntry, FileError } from './files';

/** A save that failed because the GM's page was away is tried again after this long. */
export const RETRY_MS = 5000;

export interface Unsaved {
  text: string;
  /** When the writer last read or saved the file (FileEntry.at); absent for a note never saved. */
  base?: number;
  /** Set when trying again cannot help (the file changed or went in the folder, a name clash…): the editor asks. */
  stuck?: FileError;
}

/** A failure worth trying again later: the GM's page away, slow or busy. */
export const passing = (code: FileError | undefined) => code === 'away' || code === 'timeout' || code === 'failed' || code === 'busy';

type Write = (name: string, text: string, base?: number) => Promise<FileEntry>;
type Problem = (e: unknown) => FileError | undefined;

export class UnsavedNotes {
  /** By file name (one person's own files). */
  readonly notes = new Map<string, Unsaved>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private running: Promise<void> | null = null;
  private readonly listeners = new Set<() => void>();
  private readonly warn = (e: BeforeUnloadEvent) => {
    if (this.notes.size) e.preventDefault();
  };
  private listening = false;

  constructor(private readonly write: Write, private readonly problem: Problem, private readonly retryMs = RETRY_MS) {}

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** An editor closed with this text not saved: keep it, and try now unless it is stuck. */
  keep(name: string, u: Unsaved): void {
    this.notes.set(name, { ...u });
    this.changed();
    if (!u.stuck) this.soon(0);
  }

  /** Waits for a round of saves under way, so a read after it sees the file as saved. */
  async settle(): Promise<void> {
    await this.running;
  }

  /** The editor opens the note again: it takes the text over (and the tries stop). */
  take(name: string): Unsaved | undefined {
    const u = this.notes.get(name);
    if (u) {
      this.notes.delete(name);
      this.changed();
    }
    return u;
  }

  private soon(ms: number): void {
    if (this.timer || this.running) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.running = this.tryAll().finally(() => {
        this.running = null;
        if ([...this.notes.values()].some((u) => !u.stuck)) this.soon(this.retryMs);
      });
    }, ms);
  }

  private async tryAll(): Promise<void> {
    for (const [name, u] of [...this.notes]) {
      if (u.stuck) continue;
      try {
        await this.write(name, u.text, u.base);
        if (this.notes.get(name) === u) this.notes.delete(name);
      } catch (e) {
        const code = this.problem(e);
        if (this.notes.get(name) !== u) continue;
        // Nothing to hope for: kept until the note is opened again (the editor asks) or the page closes.
        if (!passing(code)) u.stuck = code ?? 'failed';
      }
    }
    this.changed();
  }

  private changed(): void {
    const want = this.notes.size > 0;
    if (want !== this.listening && typeof window !== 'undefined') {
      if (want) window.addEventListener('beforeunload', this.warn);
      else window.removeEventListener('beforeunload', this.warn);
      this.listening = want;
    }
    for (const fn of this.listeners) fn();
  }
}
