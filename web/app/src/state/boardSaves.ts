import { LocalData } from './localData';
import { saveDelay } from './unsaved';

type Snapshot = () => string;

/** One writer per GM session. A pending edit survives both a component remount
 * and an earlier write completing. A reload can interrupt even an IndexedDB
 * transaction, so also try synchronous storage on the way out. */
export class BoardSaves {
  private readonly drafts: LocalData<string>;
  private readonly key: string;
  private since?: number;
  private timer?: ReturnType<typeof setTimeout>;
  private tail = Promise.resolve();
  private latest?: Snapshot;
  private writing?: Snapshot;
  error = '';
  onChange = () => {};

  constructor(scope: string, private write: (text: string) => Promise<void>) {
    this.drafts = new LocalData('board-drafts', scope);
    this.key = 'table.board.draft.' + scope;
  }

  get dirty() { return !!this.latest; }

  change(snapshot: Snapshot) {
    const notify = !this.dirty;
    this.latest = snapshot;
    const now = Date.now();
    this.since ??= now;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), saveDelay(now, this.since));
    if (notify) this.onChange();
  }

  checkpoint = () => {
    try {
      if (this.latest) localStorage.setItem(this.key, this.latest());
    } catch { /* Quota or access denied. Keep the unload warning. */ }
  };

  private clearExitCopy() {
    try { localStorage.removeItem(this.key); } catch { /* Storage disabled. */ }
  }

  async discard() {
    this.latest = undefined;
    this.error = '';
    this.onChange();
    this.clearExitCopy();
    await this.drafts.remove('latest').catch(() => {});
  }

  async recover(disk: string | null) {
    await this.tail;
    let text: string | undefined;
    try { text = localStorage.getItem(this.key) ?? undefined; } catch { /* Try IndexedDB. */ }
    text ??= this.latest?.();
    text ??= await this.drafts.get('latest').catch(() => undefined);
    if (text && text !== disk) return text;
    if (text) await this.discard();
  }

  flush = () => {
    clearTimeout(this.timer);
    this.since = undefined;
    const snapshot = this.latest;
    if (!snapshot || this.writing === snapshot) return this.tail;
    this.writing = snapshot;
    this.tail = this.tail.then(async () => {
      try {
        const text = snapshot();
        try {
          await this.drafts.put('latest', text);
          if (this.latest === snapshot) this.clearExitCopy();
        }
        catch { this.checkpoint(); }
        await this.write(text);
        if (this.latest !== snapshot) return;
        await this.discard();
      } catch (e) {
        this.error = 'Could not save the board. ' + (e instanceof Error ? e.message : String(e));
      } finally {
        if (this.writing === snapshot) this.writing = undefined;
        this.onChange();
      }
    });
    return this.tail;
  };

  async settled() { await this.tail; }
}
