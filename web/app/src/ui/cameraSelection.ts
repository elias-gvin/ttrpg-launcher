import type { Session } from '../state/session';

export type Selection = { file: File; stored?: string };
// A conflict may give an upload a different name. Retain the actual directory
// entry for the lifetime of the selected File, without another image cache.
const stored = new WeakMap<File, string>();
export function selectionOf(file: File, name?: string): Selection {
  if (name) stored.set(file, name);
  return { file, stored: stored.get(file) };
}

// The dialog may close and reopen while a previous Apply is still writing.
const pending = new WeakMap<File, Promise<string>>();
export async function saveSelection(files: Pick<Session, 'saveLocalPicture'>, file: File): Promise<string> {
  const name = stored.get(file);
  if (name) return name;
  const writing = pending.get(file);
  if (writing) return writing;
  const write = files.saveLocalPicture(file.name, file).then(entry => {
    stored.set(file, entry.name);
    return entry.name;
  });
  pending.set(file, write);
  try { return await write; }
  finally { pending.delete(file); }
}
