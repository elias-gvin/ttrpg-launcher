import { kindOf, MAX_NOTE_BYTES, validName } from './files';

const KEEP = 5;
const INTERVAL = 5 * 60_000;
// Only snapshots named by this app participate in rotation.
const SNAPSHOT = /^snapshot-(\d{13})-[0-9a-f-]{36}\.md$/;

export interface NoteVersion {
  id: string;
  at: number;
}

/** Bounded history in a reserved subdirectory of the active local folder.
 * No document text, folder handles or history IDs go over the wire. */
export class NoteVersions {
  constructor(private root: FileSystemDirectoryHandle, private name: string) {
    if (!validName(name) || kindOf(name) !== 'note') throw new Error('Invalid note name.');
  }

  private async folder(create: boolean) {
    const dir = await this.root.getDirectoryHandle('note-history', { create });
    return dir.getDirectoryHandle(this.name, { create });
  }

  async list(): Promise<NoteVersion[]> {
    const rows: NoteVersion[] = [];
    let folder;
    try {
      folder = await this.folder(false);
    } catch (e) {
      if ((e as DOMException).name === 'NotFoundError') return [];
      throw e;
    }
    for await (const [id, file] of folder as unknown as AsyncIterable<[string, FileSystemHandle]>) {
      const match = SNAPSHOT.exec(id);
      if (file.kind === 'file' && match) rows.push({ id, at: Number(match[1]) });
    }
    return rows.sort((a, b) => b.at - a.at);
  }

  async read(id: string): Promise<Blob> {
    if (!SNAPSHOT.test(id)) throw new Error('Invalid version.');
    return (await (await this.folder(false)).getFileHandle(id)).getFile();
  }

  async keep(original: Blob, force: boolean, now = Date.now()): Promise<void> {
    if (!original.size || original.size > MAX_NOTE_BYTES) return;
    const versions = await this.list();
    if (!force && versions.length && now - versions[0].at < INTERVAL) return;
    const folder = await this.folder(true);
    const id = `snapshot-${now}-${crypto.randomUUID()}.md`;
    const handle = await folder.getFileHandle(id, { create: true });
    const output = await handle.createWritable();
    try {
      await output.write(original);
      await output.close();
    } catch (e) {
      await output.abort().catch(() => undefined);
      await folder.removeEntry(id).catch(() => undefined);
      throw e;
    }
    for (const old of versions.slice(KEEP - 1)) await folder.removeEntry(old.id);
  }
}
