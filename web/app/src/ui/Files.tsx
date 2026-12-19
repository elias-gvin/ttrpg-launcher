// The 📁 Files panel (N11, OPEN-QUESTIONS 77): everyone's own list of files, kept on the
// GM's side in the game's folder. Players: Markdown notes (create, edit, rename, delete),
// pictures and PDFs (add, view). The GM: the same, plus .excalidraw files ("open on the
// board") and music (listed only: playing needs the helper app, which comes later); and
// every player's list, opened read only (the GM changes players' files in the folder, not here).
//
// Files at the table (the GM, 2026-12-19; DEV-PLAN "Build order after the review, and the
// plan for files"): one component in two sizes, WIDE over the middle of the table (the faces
// in a strip on top, see Stage) or at the SIDE in the right panel. His rule for all of it:
// nothing to guess. Whose files these are and whether they can be changed is said in words
// and shown by the look; what cannot be done is not shown at all (no greyed buttons); saving
// is shown with a sign and a bar, and a failure is louder than a success.

import { Fragment, useCallback, useDeferredValue, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { cleanName, errorText, extsFor, freeName, GM_FILES, kindOf, kindsFor, limitFor, limitsLine, MAX_NOTE_BYTES, MAX_PICTURE_BYTES, sameName, typeOf, type FileEntry, type FileError, type FileKind } from '../state/files';
import { sizeText } from '../state/chat';
import { caretAfter, TextHistory } from '../state/history';
import { FileProblem, type Session } from '../state/session';
import { passing, RETRY_MS, saveDelay, UnsavedNotes, type Unsaved } from '../state/unsaved';
import { MAX_FORMATTED, parseMarkdown, type Block, type Inline } from './markdown';
import { usePanelWidth } from './Panel';

export { AUTOSAVE_MS } from '../state/unsaved';

/** The two sizes of the files (the GM's choice is remembered per device, prefs.filesSize). */
export type FilesSize = 'wide' | 'side';

const ICON: Record<FileKind, string> = { note: '📝', picture: '🖼', pdf: '📄', board: '✏️', music: '🎵' };
/** The list in small groups, so what kind of thing each file is never has to be guessed. */
const GROUPS: { title: string; kinds: FileKind[] }[] = [
  { title: 'Notes', kinds: ['note'] },
  { title: 'Pictures and PDF', kinds: ['picture', 'pdf'] },
  { title: 'Boards', kinds: ['board'] },
  { title: 'Music', kinds: ['music'] },
];
/** How long a file just added says "✓ on the GM's computer" in the list. */
const ARRIVED_MS = 6000;

const words = (e: unknown, name?: string) => (e instanceof FileProblem ? errorText(e.code, e.code === 'exists' ? e.entry?.name ?? name : name) : (e as Error)?.message || String(e));
const codeOf = (e: unknown) => (e instanceof FileProblem ? e.code : undefined);
const hhmm = (t: number) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/**
 * Notes of this page's person not saved when their editor closed, for as long as the page
 * is open (review of N11: closing a note while the GM's page was away lost the text). One
 * per session, so it outlives the panel. The rail's 📁 icon reads it too (a red dot).
 */
const keepers = new WeakMap<Session, UnsavedNotes>();
export function unsavedOf(session: Session): UnsavedNotes {
  let k = keepers.get(session);
  if (!k) {
    k = new UnsavedNotes((name, text, base) => session.fileWrite(name, new Blob([text], { type: 'text/plain' }), base), codeOf);
    keepers.set(session, k);
  }
  return k;
}

/**
 * A player's own files as first listed in this sitting, and the ones opened since: a file
 * that is in neither, and that this page did not write itself (session.filesMadeHere), was
 * put there by the GM, and is marked "from the GM, new" until it is opened (the GM,
 * 2026-12-19: he drops a file to a player and the player sees it appear). In memory only.
 */
const seenFiles = new WeakMap<Session, Set<string>>();

/**
 * What the panel showed, per session, so that closing it (switching to the chat and back,
 * or the other size) does not close the open file (2026-12-19: switching from files to chat
 * and back closed the open note), and so that while the GM's page is away the list and an
 * open note can still be shown as last read. In memory only.
 */
interface Shown { person: string; opened: FileEntry | null; lists: Map<string, { files: FileEntry[]; more: number }>; texts: Map<string, string> }
const shownOf = new WeakMap<Session, Shown>();
function shownFiles(session: Session): Shown {
  let s = shownOf.get(session);
  if (!s) {
    s = { person: GM_FILES, opened: null, lists: new Map(), texts: new Map() };
    shownOf.set(session, s);
  }
  return s;
}

/** Opens the browser's file dialog for files of these extensions; [] when the person closes it. */
function chooseFiles(exts: string[]): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.accept = exts.map((e) => '.' + e).join(',');
    input.onchange = () => resolve([...(input.files ?? [])]);
    input.oncancel = () => resolve([]);
    input.click();
  });
}

/**
 * A picture over the limit is made smaller (long side 3000 px, WebP or JPEG) rather than
 * refused: a phone photo of a handout is often 4 MB. A GIF cannot be (it would lose its
 * animation). Throws with words for the person when it still does not fit.
 */
async function fitPicture(file: Blob): Promise<Blob> {
  if (file.size <= MAX_PICTURE_BYTES) return file;
  if (file.type === 'image/gif') throw new Error(`This GIF is ${sizeText(file.size)}; pictures can be up to ${sizeText(MAX_PICTURE_BYTES)}.`);
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) throw new Error('This picture could not be read.');
  try {
    const scale = Math.min(1, 3000 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const make = (type: string) => new Promise<Blob | null>((r) => canvas.toBlob(r, type, 0.85));
    const webp = await make('image/webp');
    const out = webp?.type === 'image/webp' ? webp : await make('image/jpeg');
    if (!out || out.size > MAX_PICTURE_BYTES) throw new Error(`This picture is too large, even made smaller (up to ${sizeText(MAX_PICTURE_BYTES)}).`);
    return out;
  } finally {
    bitmap.close();
  }
}

/** The extension a picture made smaller is saved with. */
const extOfType = (type: string) => (type === 'image/webp' ? 'webp' : type === 'image/jpeg' ? 'jpg' : null);

/** A file on its way into the list: being sent (or saved into the folder), or failed with the reason. */
interface Adding {
  id: number;
  name: string;
  kind: FileKind;
  blob: Blob;
  /** Share of the bytes handed to the connection (a player's page); null: not started, or not known (the GM's own page). */
  done: number | null;
  failed?: string;
}

export function Files({ session, size, onSize, onClose }: {
  session: Session;
  size: FilesSize;
  /** Switch between the wide and the side size; absent on a phone, which has the side panel only. */
  onSize?: (s: FilesSize) => void;
  /** Close the files (the wide size has no rail icon beside it to read as "close"). */
  onClose?: () => void;
}) {
  // Re-render on the session's changes (whether the GM's page is here).
  const [, bump] = useState(0);
  useEffect(() => session.subscribe(() => bump((x) => x + 1)), [session]);
  const unsaved = unsavedOf(session);
  useEffect(() => unsaved.subscribe(() => bump((x) => x + 1)), [unsaved]);
  const { width, handle } = usePanelWidth('files-resize');
  const wide = size === 'wide';
  const isGm = session.isGm;
  /** Whose files are shown: on the GM's page "gm" (Mine) or a player's ID; elsewhere always this page's own. */
  const memory = shownFiles(session);
  const [person, setPerson] = useState(() => memory.person);
  const own = !isGm || person === GM_FILES;
  const who = isGm && person !== GM_FILES ? person : undefined;
  const ownerName = who ? session.filePeople().find((p) => p.id === who)?.name ?? 'This player' : '';
  const [files, setFiles] = useState<FileEntry[] | null>(() => memory.lists.get(memory.person)?.files ?? null);
  /** Files in the folder past the most a list carries (review of N11). */
  const [more, setMore] = useState(() => memory.lists.get(memory.person)?.more ?? 0);
  const [note, setNote] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [opened, setOpened] = useState<FileEntry | null>(() => memory.opened);
  const [naming, setNaming] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [boarding, setBoarding] = useState<string | null>(null);
  const [dropping, setDropping] = useState(false);
  const [adding, setAdding] = useState<Adding[]>([]);
  const [arrived, setArrived] = useState<ReadonlySet<string>>(() => new Set());
  /** Leaving the open note now would leave text not saved for a reason only the person can settle: what to do if they leave anyway. */
  const [asking, setAsking] = useState<{ why: FileError; name: string; then: () => void } | null>(null);
  /** The open note's editor says here whether leaving it now would leave its text unsaved, and why. */
  const leaving = useRef<() => FileError | null>(() => null);
  const reachable = session.filesReachable;
  const asked = useRef(0);
  const addSeq = useRef(0);
  /** What was last typed in a rename box, shown again after a clash. */
  const renameTyped = useRef<string | null>(null);
  const seen = seenFiles.get(session);

  const refresh = useCallback(async () => {
    const n = ++asked.current;
    try {
      const { files: list, more: past } = await session.fileListing(who);
      if (n === asked.current) {
        // A player's list as first read in this sitting: nothing in it is "new from the GM".
        if (!isGm && !seenFiles.has(session)) seenFiles.set(session, new Set(list.map((f) => f.name)));
        setFiles(list);
        setMore(past);
        setNote(undefined);
        memory.lists.set(who ?? GM_FILES, { files: list, more: past });
      }
    } catch (e) {
      if (n === asked.current) setNote(words(e));
    }
  }, [session, who, isGm]);

  // The list when the panel opens, when another person's list is chosen, and when the GM's page comes back.
  const shownPerson = useRef(person);
  useEffect(() => {
    // Not when the panel opens again: then the list and the open file are as they were.
    if (shownPerson.current === person) return;
    shownPerson.current = person;
    setFiles(memory.lists.get(person)?.files ?? null);
    setMore(memory.lists.get(person)?.more ?? 0);
    setOpened(null);
  }, [person, memory]);
  useEffect(() => {
    memory.person = person;
    memory.opened = opened;
  }, [memory, person, opened]);
  useEffect(() => {
    if (reachable) void refresh();
  }, [refresh, reachable]);

  const names = files?.map((f) => f.name) ?? [];
  const isNew = (name: string) => !isGm && !!seen && !seen.has(name) && !session.filesMadeHere.has(name);

  /** Leave the open note (to close it or open another), asking first when its text would stay unsaved. */
  const leave = (then: () => void) => {
    const why = opened ? leaving.current() : null;
    if (why && opened) setAsking({ why, name: opened.name, then });
    else then();
  };
  const open = (f: FileEntry) => {
    if (opened?.name === f.name) return;
    leave(() => {
      seenFiles.get(session)?.add(f.name);
      setOpened(f);
    });
  };

  const run = async (job: () => Promise<unknown>, name?: string) => {
    setBusy(true);
    setNote(undefined);
    try {
      await job();
      await refresh();
      return true;
    } catch (e) {
      setNote(words(e, name));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const createNote = async (typed: string) => {
    const stem = typed.trim().replace(/\.md$/i, '') || 'Note';
    const name = cleanName(`${stem}.md`);
    if (kindOf(name) !== 'note') return setNote(errorText('name'));
    const taken = names.find((n) => sameName(n, name));
    // The name box stays open with the name in it, to change it.
    if (taken) return setNote(errorText('exists', taken));
    let entry: FileEntry | undefined;
    if (await run(async () => { entry = await session.fileWrite(name, new Blob([], { type: 'text/plain' })); }, name) && entry) {
      setNaming(null);
      open(entry);
    }
  };

  const patch = (id: number, change: Partial<Adding>) => setAdding((a) => a.map((x) => (x.id === id ? { ...x, ...change } : x)));

  /** Sends one file being added; it stays in "being added" until the GM's page has it, or says why not. */
  const upload = async (row: Adding) => {
    patch(row.id, { failed: undefined, done: null });
    try {
      await session.fileWrite(row.name, row.blob, undefined, undefined, isGm ? undefined : (d) => patch(row.id, { done: d }));
    } catch (e) {
      patch(row.id, { failed: words(e, row.name) });
      return;
    }
    // In the list first, then out of "being added", so the file never seems to vanish.
    await refresh();
    setAdding((a) => a.filter((x) => x.id !== row.id));
    setArrived((s) => new Set(s).add(row.name));
    setTimeout(() => setArrived((s) => {
      const next = new Set(s);
      next.delete(row.name);
      return next;
    }), ARRIVED_MS);
  };

  const add = async (list: File[]) => {
    const taken = [...names, ...adding.map((a) => a.name)];
    const rows: Adding[] = [];
    const said: string[] = [];
    for (const file of list) {
      const raw = cleanName(file.name || 'picture.png');
      const kind = kindOf(raw);
      if (!kind || !kindsFor(isGm).includes(kind)) {
        said.push(`“${raw}”: ${isGm ? 'notes (.md), pictures, PDFs, boards (.excalidraw) and music can be kept here.' : 'notes (.md), pictures (PNG, JPEG, WebP, GIF) and PDFs can be kept here.'}`);
        continue;
      }
      let blob: Blob = file;
      let name = raw;
      try {
        if (kind === 'picture') {
          blob = await fitPicture(file);
          const ext = blob === file ? null : extOfType(blob.type);
          if (ext) name = cleanName(raw.replace(/\.[^.]+$/, '') + '.' + ext);
        } else if (kind === 'note' && file.size > MAX_NOTE_BYTES) throw new Error(errorText('big', raw));
        else if (file.size > limitFor(kind, isGm)) throw new Error(`“${raw}” is ${sizeText(file.size)}; ${kind === 'pdf' ? 'PDFs' : 'files like this'} can be up to ${sizeText(limitFor(kind, isGm))}${isGm ? '' : " to travel to the GM's computer"}.`);
      } catch (e) {
        said.push((e as Error).message);
        continue;
      }
      const ext = /\.([^.]+)$/.exec(name)![1];
      name = freeName(name.slice(0, -ext.length - 1), ext, taken);
      taken.push(name);
      rows.push({ id: ++addSeq.current, name, kind, blob, done: null });
    }
    setNote(said.length ? said.join(' ') : undefined);
    if (!rows.length) return;
    // Every file shows at once in "being added"; they go one after the other.
    setAdding((a) => [...a, ...rows]);
    for (const row of rows) await upload(row);
  };

  const rename = async (from: string, typed: string) => {
    const ext = /\.([^.]+)$/.exec(from)![1];
    const stem = typed.trim().replace(new RegExp(`\\.${ext}$`, 'i'), '');
    const to = cleanName(`${stem}.${ext}`);
    setRenaming(null);
    renameTyped.current = typed;
    if (!stem || to === from) return;
    // A clash keeps the rename box open with what was typed, to choose another name.
    if (!(await run(() => session.fileRename(from, to), to))) setRenaming(from);
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDropping(false);
    if (!own || !reachable) return;
    void add([...e.dataTransfer.files]);
  };

  /** What may be added and how large, made from the real limits (the GM, 2026-12-19: the cap must be obvious before picking a file). */
  const limits = limitsLine(isGm);
  /** The same words, each part kept on one line ("200 kB" never split from its number). */
  const limitsShown = limits.split(' · ').map((part, i) => <Fragment key={i}>{i > 0 && ' · '}<span className="nowrap">{part}</span></Fragment>);
  const limitsTitle = `${limits}. A bigger picture is made smaller to fit; a GIF cannot be.`;
  const going = (a: Adding) => (a.failed
    ? <span className="files-sub bad-text">⚠ Not added: {a.failed}</span>
    : isGm
      ? <span className="files-sub">⬆ Saving into the game's folder…</span>
      : a.done === null
        ? <span className="files-sub">⬆ Waiting to go to the GM's computer…</span>
        : a.done < 1
          ? <span className="files-sub">⬆ Going to the GM's computer · {Math.round(a.done * 100)}%</span>
          : <span className="files-sub">⬆ Sent · the GM's computer is saving it…</span>);

  const row = (f: FileEntry) => {
    const kind = kindOf(f.name)!;
    if (renaming === f.name) {
      return (
        <form key={f.name} className="files-name" onSubmit={(e) => { e.preventDefault(); void rename(f.name, (e.currentTarget.elements.namedItem('n') as HTMLInputElement).value); }}>
          <input autoFocus name="n" data-files-rename defaultValue={renameTyped.current ?? f.name.replace(/\.[^.]+$/, '')} maxLength={90} onKeyDown={(e) => { if (e.key === 'Escape') setRenaming(null); }} />
          <span className="dim small">.{/\.([^.]+)$/.exec(f.name)![1]}</span>
          <button className="primary" data-act="file-rename-ok">Rename</button>
        </form>
      );
    }
    const kept = own && unsaved.notes.has(f.name);
    const bad = own && unsaved.troubled(f.name);
    const sub = kind === 'board' ? (isGm ? 'open on the board' : sizeText(f.bytes)) : kind === 'music' ? 'plays in your own player' : sizeText(f.bytes);
    return (
      <Fragment key={f.name}>
        <div className={'files-row' + (opened?.name === f.name ? ' on' : '') + (bad ? ' bad' : '')} data-file={f.name} data-kind={kind}>
          <button
            className="files-open"
            data-act="file-open"
            title={kind === 'board' ? 'Open on the board' : kind === 'music' ? 'Music' : 'Open'}
            onClick={() => {
              if (kind === 'board') setBoarding(boarding === f.name ? null : f.name);
              else open(f);
            }}
          >
            <span className="files-icon">{ICON[kind]}</span>
            <span className="files-what">
              <span className="files-fname">{f.name}</span>
              {/* The arrived mark under the name, so the name keeps its room (it was cut to "Map of t…"). */}
              <span className="files-sub">{sub}{arrived.has(f.name) && <span className="files-arrived" data-file-arrived> · ✓ {isGm ? "in the game's folder" : "on the GM's computer"}</span>}</span>
            </span>
            {bad
              ? <span className="files-mark bad" data-file-unsaved="failed" title="Saving this note failed. Your text is kept on this page and is sent by itself.">⚠ Not saved</span>
              : kept && <span className="files-mark" data-file-unsaved="sending" title="Your last changes are kept on this page and are being saved">Saving…</span>}
            {own && isNew(f.name) && <span className="files-mark new" data-file-new title="The GM put this file here. It stops being new when you open it.">From the GM · new</span>}
          </button>
          {own && reachable && (
            <>
              <button className="files-act" data-act="file-rename" title="Rename" aria-label={`Rename ${f.name}`} onClick={() => { renameTyped.current = null; setRenaming(f.name); }}>✎</button>
              <button className="files-act" data-act="file-delete" title="Delete" aria-label={`Delete ${f.name}`} onClick={() => setDeleting(deleting === f.name ? null : f.name)}>🗑</button>
            </>
          )}
        </div>
        {deleting === f.name && (
          <div className="files-confirm" data-files-confirm="delete">
            Delete “{f.name}”?{' '}
            <button className="quiet bad" data-act="file-delete-ok" onClick={() => { setDeleting(null); if (opened?.name === f.name) setOpened(null); void run(() => session.fileDelete(f.name), f.name); }}>Delete</button>{' '}
            <button className="quiet" onClick={() => setDeleting(null)}>Keep</button>
            {isGm && <div className="small dim">It is moved to “removed-files” in the game's folder.</div>}
          </div>
        )}
        {boarding === f.name && (
          <div className="files-confirm" data-files-confirm="board">
            Open “{f.name}” on the board? It replaces what is on the board now; this file stays as it is.{' '}
            <button className="quiet" data-act="file-board-ok" onClick={() => { setBoarding(null); void run(() => session.openOnBoard(f.name), f.name); }}>Open on the board</button>{' '}
            <button className="quiet" onClick={() => setBoarding(null)}>Cancel</button>
          </div>
        )}
      </Fragment>
    );
  };

  /** The list: who owns it, what can be done with it, then the files in groups. In the side size it gives way to an open file. */
  const listPart = (wide || !opened) && (
    <div className="files-col">
      {own ? (
        <div className="files-own" data-files-own>
          <b>✎ Your files · you can edit</b>
          <span>{isGm ? "Kept in this game's folder." : "Kept on the GM's computer. The GM can read them, nobody else."}</span>
        </div>
      ) : (
        <div className="files-ro" data-files-readonly>
          <b>🔒 {ownerName}'s files · read only</b>
          <span>You can open and read them. Only {ownerName} can change them.</span>
          <span className="small dim">To change them yourself, use the game's folder: files/{person}/.</span>
        </div>
      )}
      {own && (
        <div className="files-tools">
          <button className="quiet" data-act="file-new-note" disabled={!reachable || busy} title="Make a new note (a character sheet is a note too)" onClick={() => setNaming(naming === null ? '' : null)}>＋ Note</button>
          <button className="quiet" data-act="file-add" disabled={!reachable || busy} title={(isGm ? 'Add notes, pictures, PDFs, boards or music from this computer. ' : 'Add pictures, PDFs or .md notes from this computer. ') + limitsTitle} onClick={() => void chooseFiles(extsFor(isGm)).then(add)}>＋ Add files…</button>
          <span className="grow" />
          <button className="quiet" data-act="files-refresh" title="Read the list again" aria-label="Read the list again" disabled={!reachable} onClick={() => void refresh()}>↻</button>
        </div>
      )}
      {own && <div className="files-limits small dim" data-files-limits title={limitsTitle}>{limitsShown}</div>}
      {!own && (
        <div className="files-tools">
          <span className="grow" />
          <button className="quiet" data-act="files-refresh" title="Read the list again" aria-label="Read the list again" disabled={!reachable} onClick={() => void refresh()}>↻</button>
        </div>
      )}
      {naming !== null && (
        <form className="files-name" onSubmit={(e) => { e.preventDefault(); void createNote(naming); }}>
          <input autoFocus data-files-newname placeholder="Name of the note" value={naming} maxLength={90} onChange={(e) => setNaming(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') setNaming(null); }} />
          <span className="dim small">.md</span>
          <button className="primary" data-act="file-create" disabled={busy}>Create</button>
        </form>
      )}
      <div className="files-list" data-files-list={files?.length ?? (reachable ? 'loading' : 'paused')}>
        {own && adding.length > 0 && (
          <>
            <div className="files-group">Being added</div>
            {adding.map((a) => (
              <div key={a.id} className={'files-adding' + (a.failed ? ' bad' : '')} data-file-adding={a.name} data-state={a.failed ? 'failed' : a.done === null ? 'waiting' : 'going'}>
                <span className="files-icon">{ICON[a.kind]}</span>
                <span className="files-what">
                  <span className="files-fname">{a.name}</span>
                  {going(a)}
                  {!a.failed && <span className={'files-bar' + (a.done === null || a.done >= 1 ? ' busy' : '')} role="progressbar" aria-label={`${a.name} being added`} {...(a.done !== null && a.done < 1 ? { 'aria-valuenow': Math.round(a.done * 100), 'aria-valuemin': 0, 'aria-valuemax': 100 } : {})}><i style={a.done !== null && a.done < 1 ? { width: `${Math.round(a.done * 100)}%` } : undefined} /></span>}
                </span>
                {a.failed && (
                  <span className="files-adding-acts">
                    <button className="quiet" data-act="file-add-retry" disabled={!reachable} onClick={() => void upload(a)}>Try again</button>
                    <button className="quiet" data-act="file-add-remove" onClick={() => setAdding((x) => x.filter((y) => y.id !== a.id))}>Remove</button>
                  </span>
                )}
              </div>
            ))}
          </>
        )}
        {files === null && reachable && !note && <div className="empty-line chat-empty">Loading…</div>}
        {files === null && !reachable && <div className="empty-line chat-empty" data-files-paused>Paused until the GM is back.<br />The list comes back by itself.</div>}
        {files?.length === 0 && (
          <div className="empty-line chat-empty">
            {own ? <>No files yet.<br />Make a note (a character sheet is a note too) or add a picture or a PDF.</> : 'No files in this list.'}
          </div>
        )}
        {files && GROUPS.map((g) => {
          const these = files.filter((f) => g.kinds.includes(kindOf(f.name)!));
          if (!these.length) return null;
          return (
            <Fragment key={g.title}>
              <div className="files-group">{g.title}</div>
              {these.map(row)}
            </Fragment>
          );
        })}
        {/* After the rows it speaks about, not before them (2026-12-19). */}
        {more > 0 && <div className="empty-line files-more" data-files-more>…and {more} more in the game's folder.</div>}
      </div>
      {own && reachable && <div className="files-dropzone small" data-files-dropzone title={limitsTitle}>Drop files here · {limitsShown}</div>}
    </div>
  );

  const openPart = opened ? (
    <Opened
      key={`${person}/${opened.name}`}
      session={session}
      entry={opened}
      who={who}
      ownerName={ownerName}
      readOnly={!own}
      wide={wide}
      leaving={leaving}
      onWide={onSize && !wide ? () => onSize('wide') : undefined}
      onBack={() => leave(() => { setOpened(null); void refresh(); })}
      onMoved={(e) => { setOpened(e); void refresh(); }}
      onDropped={() => { setOpened(null); void refresh(); }}
    />
  ) : wide ? (
    <div className={'files-open-view files-none' + (own ? '' : ' readonly')}>
      <div className="empty-line chat-empty">{files?.length ? 'Choose a file on the left to open it.' : own ? 'Your files open here.' : `${ownerName}'s files open here, to read.`}</div>
    </div>
  ) : null;

  return (
    <aside
      className={(wide ? 'files-panel files-wide' : 'chat files-panel') + (own ? '' : ' readonly')}
      data-files={person}
      data-files-size={size}
      data-dropping={dropping ? '1' : undefined}
      style={wide ? undefined : { width }}
      onDragOver={(e) => { if (own && e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDropping(true); } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropping(false); }}
      onDrop={onDrop}
    >
      {!wide && handle}
      {dropping && <div className="chat-drop">📎 Drop to add to your files<span className="small" data-files-drop-limits>{limitsShown}</span></div>}
      <div className="chat-head files-head">
        <b>📁 Files</b>
        <span className="faint small files-where">{isGm ? "in this game's folder" : "kept on the GM's computer"}</span>
        <span className="grow" />
        {onSize && (wide
          ? <button className="quiet files-size" data-act="files-size" data-size="side" title="Move the files into the side panel; the table comes back to the middle" onClick={() => onSize('side')}>⤡ To the side</button>
          : <button className="quiet files-size" data-act="files-size" data-size="wide" title="Show the files over the middle of the table; the faces go to a strip on top" onClick={() => onSize('wide')}>⤢ Open wide</button>)}
        {wide && onClose && <button className="quiet" data-act="files-close" title="Close the files" aria-label="Close the files" onClick={onClose}>✕</button>}
      </div>
      {isGm && (
        <div className="files-people" role="tablist">
          {session.filePeople().map((p) => (
            <button key={p.id} role="tab" className={'files-person' + (p.id === person ? ' on' : '')} aria-selected={p.id === person} data-files-person={p.id} title={p.id === GM_FILES ? 'Your own files: you can change them' : `${p.name}'s files: you can read them, not change them`} onClick={() => setPerson(p.id)}>
              {p.id === GM_FILES ? '✎ Mine' : `🔒 ${p.name}`}
            </button>
          ))}
        </div>
      )}
      {!reachable && (
        <div className="files-alarm" role="alert" data-files-away>
          <b>⏸ Files are paused until the GM is back.</b>
          <span>Your files are kept on the GM's computer, so until the GM's page is back they cannot be opened, added or changed{files ? '; the list shows them as last read' : ''}. A note you were writing stays on this page and is sent by itself. Everything comes back by itself, no reload needed.</span>
        </div>
      )}
      {note && <div className="chat-note files-note" data-files-note>{note}</div>}
      {asking && (
        <div className="files-confirm" data-files-confirm="leave">
          Your changes to “{asking.name}” are not saved: {asking.why === 'changed' ? "the file was changed in the game's folder." : asking.why === 'missing' ? "the file was renamed or deleted in the game's folder." : errorText(asking.why, asking.name)}{' '}
          <button className="quiet" data-act="file-leave-stay" onClick={() => setAsking(null)}>Stay</button>{' '}
          <button className="quiet" data-act="file-leave-ok" onClick={() => { const then = asking.then; setAsking(null); then(); }}>Leave</button>
          <div className="small dim">If you leave, your text is kept on this page until you open the note again or close the page.</div>
        </div>
      )}
      <div className="files-body">
        {listPart}
        {openPart}
      </div>
    </aside>
  );
}

/** One file opened: a note (editor or reading view), a picture, a PDF, or music (a line about it). */
function Opened({ session, entry, who, ownerName, readOnly, wide, leaving, onWide, onBack, onMoved, onDropped }: {
  session: Session; entry: FileEntry; who?: string; ownerName: string; readOnly: boolean; wide: boolean;
  leaving: { current: () => FileError | null };
  /** Open the files wide (offered in the side size where a file is hard to read in a column: a PDF). */
  onWide?: () => void;
  onBack: () => void; onMoved: (e: FileEntry) => void; onDropped: () => void;
}) {
  const kind = kindOf(entry.name)!;
  const [state, setState] = useState<{ text?: string; url?: string; at: number; kept?: Unsaved } | null>(null);
  const [problem, setProblem] = useState<string>();
  const [big, setBig] = useState(false);
  const [n, reload] = useState(0);
  const unsaved = unsavedOf(session);
  // Bump when the GM's page is back after a read failed because it was away: read again, as on first opening.
  const [again, readAgain] = useState(0);
  const awayFail = useRef(false);
  /** The note could not be read because the GM's page is away: shown as last seen here, read only. */
  const [paused, setPaused] = useState<string | null>(null);
  const textKey = `${who ?? ''}/${entry.name}`;
  const reachable = session.filesReachable;
  useEffect(() => {
    if (awayFail.current && reachable) readAgain((x) => x + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reachable]);

  useEffect(() => {
    if (kind === 'music' || kind === 'board') return;
    let alive = true;
    let url: string | undefined;
    setProblem(undefined);
    setPaused(null);
    awayFail.current = false;
    // Read again ("Load theirs", ↻): nothing is shown until the new copy is here, so an editor never starts from the old text.
    setState(null);
    const own = !readOnly && kind === 'note';
    // Text kept from when this note was last closed unsaved: wait for a save of it under way, then take it over.
    void (own ? unsaved.settle() : Promise.resolve()).then(() => session.fileRead(entry.name, who)).then(async ({ blob, entry: e }) => {
      if (!alive) return;
      if (kind === 'note') {
        const text = await blob.text();
        shownFiles(session).texts.set(textKey, text);
        setState({ text, at: e.at, ...(own && n === 0 ? { kept: unsaved.take(entry.name) } : {}) });
      }
      else {
        // Shown only as a picture or a PDF of a type the app allows (never SVG, never HTML), from its own bytes.
        url = URL.createObjectURL(new Blob([blob], { type: typeOf(entry.name) }));
        setState({ url, at: e.at });
      }
    }, (e) => {
      if (!alive) return;
      // The file went from the folder while text for it was kept here: the editor starts from that text and asks.
      const kept = own && n === 0 && codeOf(e) === 'missing' ? unsaved.take(entry.name) : undefined;
      if (kept) return setState({ text: '', at: 0, kept: { ...kept, stuck: 'missing' } });
      // The GM's page is away (2026-12-19): read again by itself when it is back, and meanwhile
      // a note stays in view as last seen here, read only.
      const away = codeOf(e) === 'away';
      awayFail.current = away;
      const last = away && kind === 'note' ? (own ? unsaved.notes.get(entry.name)?.text : undefined) ?? shownFiles(session).texts.get(textKey) : undefined;
      if (last !== undefined) setPaused(last);
      else setProblem(words(e, entry.name));
    });
    return () => {
      alive = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [session, entry.name, who, kind, n, readOnly, unsaved, again]);

  const what = readOnly
    ? `shows what ${ownerName} last saved · ↻ reads it again`
    : kind === 'note' ? (wide ? 'typed on the left, shown formatted on the right' : 'saved by itself as you write')
    : kind === 'pdf' ? 'a PDF can be read here, not changed'
    : kind === 'picture' ? 'click it to see it large'
    : '';
  const back = <button className="quiet files-back" data-act="file-back" title={wide ? 'Close this file' : 'Back to the list'} aria-label={wide ? 'Close this file' : 'Back to the list'} onClick={onBack}>{wide ? '✕' : '← Files'}</button>;

  return (
    <div className={'files-open-view' + (readOnly ? ' readonly' : '')} data-file-open={entry.name} data-kind={kind} data-readonly={readOnly ? '1' : undefined}>
      <div className="files-open-head">
        {!wide && back}
        {readOnly
          ? <span className="files-badge ro" data-file-badge="readonly" title={`Only ${ownerName} can change this file`}>🔒 READ ONLY</span>
          : <span className="files-badge own" data-file-badge="yours" title="Your file">✎ YOURS</span>}
        <span className="files-fname" title={entry.name}>{readOnly ? `${ownerName} · ` : ''}{entry.name}</span>
        {wide && what && <span className="faint small files-what-line">{what}</span>}
        <span className="grow" />
        {readOnly && kind !== 'music' && <button className="quiet" data-act="file-reload" title="Read it again" aria-label="Read it again" onClick={() => reload((x) => x + 1)}>↻</button>}
        {wide && back}
      </div>
      {problem && <div className="chat-note files-note" data-files-note>{problem}</div>}
      {paused !== null && (
        <>
          <div className="chat-note files-note" data-file-paused>⏸ Paused until the GM is back: shown as you last saw it, read only. It opens for writing again by itself.</div>
          <ReadNote text={paused} />
        </>
      )}
      {kind === 'music' && (
        <div className="files-music small" data-files-music>
          🎵 Playing music from the table needs the helper app, which comes later. Until then, play it in your own player: the file is in the game's folder, in files/{who ?? GM_FILES}/.
        </div>
      )}
      {kind === 'picture' && state?.url && (
        <>
          <button className="files-picture" data-act="file-picture" title="Open large" onClick={() => setBig(true)}><img src={state.url} alt={entry.name} data-file-img /></button>
          {big && <BigPicture url={state.url} name={entry.name} onClose={() => setBig(false)} />}
        </>
      )}
      {kind === 'pdf' && state?.url && (
        <div className="files-pdf" data-file-pdf>
          {onWide && <button className="files-pdf-wide" data-act="file-pdf-wide" title="A PDF is hard to read in a narrow column" onClick={onWide}>⤢ Open wide to read it</button>}
          {/* The browser's own PDF viewer (the GM, 2026-12-19: "inside the file view"); the bytes are typed as a PDF, never as a page. */}
          <iframe src={state.url} title={entry.name} />
          <div className="small dim files-pdf-alt">Not showing? <a href={state.url} target="_blank" rel="noopener noreferrer" data-act="file-pdf-tab">Open it in a new tab</a>.</div>
        </div>
      )}
      {kind === 'note' && state && state.text !== undefined && (
        readOnly
          ? <ReadNote text={state.text} />
          : <NoteEditor key={n} session={session} name={entry.name} text={state.text} at={state.at} kept={state.kept} wide={wide} leaving={leaving} onReload={() => reload((x) => x + 1)} onMoved={onMoved} onDrop={onDropped} />
      )}
    </div>
  );
}

function BigPicture({ url, name, onClose }: { url: string; name: string; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="overlay lightbox" data-lightbox="file" onClick={onClose}>
      <img src={url} alt={name} />
      <div className="lightbox-bar" onClick={(e) => e.stopPropagation()}>
        <span>{name}</span>
        <button className="quiet" data-act="lightbox-close" onClick={onClose}>Close ✕</button>
      </div>
    </div>
  );
}

/**
 * A note someone else keeps (the GM looking at a player's): formatted, or its text. Never
 * an editing box, not even a read-only one: a box with a cursor looks as if it could be typed into.
 */
function ReadNote({ text }: { text: string }) {
  const [source, setSource] = useState(false);
  return (
    <>
      <div className="files-tools">
        <button className={'quiet' + (source ? '' : ' on')} data-act="file-preview" aria-pressed={!source} onClick={() => setSource(!source)}>{source ? 'Show formatted' : 'Show text'}</button>
      </div>
      {source ? <pre className="files-source" data-file-text>{text}</pre> : <Markdown text={text} />}
    </>
  );
}

export type SaveState = 'saved' | 'dirty' | 'saving' | 'error' | 'conflict';

/**
 * The one saving sign (the GM, 2026-12-19: "saving should be obvious. Some icon with progress
 * bar should appear. AND FAILURES SHOULD BE EVEN MORE OBVIOUS"): the same words, icon and bar
 * wherever something is saved. Saving: a moving bar (or the share sent, when known). Saved:
 * the time, a full quiet bar. Typed, not sent yet: neutral. Not saved: red, in capitals, with
 * the seconds to the next try. `data-file-save` carries the state for automated checks.
 */
export function SaveSign({ state, savedAt, retryAt, progress }: { state: SaveState; savedAt?: number; retryAt?: number; progress?: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (state !== 'error' || retryAt === undefined) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [state, retryAt]);
  const secs = retryAt !== undefined ? Math.max(0, Math.ceil((retryAt - now) / 1000)) : null;
  const words = state === 'saving' ? <>⟳ Saving…</>
    : state === 'saved' ? <>✓ Saved{savedAt ? ` · ${hhmm(savedAt)}` : ''}</>
    : state === 'dirty' ? <>● Not saved yet</>
    : state === 'conflict' ? <>⚠ NOT SAVED · your choice below</>
    : <>⚠ NOT SAVED{secs !== null ? (secs > 0 ? ` · trying again in ${secs} s` : ' · trying again…') : ''}</>;
  const known = state === 'saving' && progress !== undefined;
  return (
    <span className={'save-sign ' + state} data-file-save={state} role="status" aria-live="polite" title={state === 'dirty' ? 'Saved by itself a moment after you stop typing' : undefined}>
      <span className="save-words">{words}</span>
      <span className={'save-bar' + (state === 'saving' && !known ? ' busy' : '')}><i style={known ? { width: `${Math.round(progress! * 100)}%` } : undefined} /></span>
    </span>
  );
}

/**
 * A note being edited. Saved AUTOSAVE_MS after the last key and at least every
 * MAX_UNSAVED_MS while typing goes on (saveDelay), when the note or the panel closes or
 * another file is opened, and when the page is hidden or left (the GM, 2026-12-19: "reduce
 * situations when changes are not saved"); the browser asks before the page goes while a
 * change is not saved. Last write wins, except that a note changed on the GM's side since it
 * was read here is not written over without asking: "Keep mine" writes over it, "Load
 * theirs" reads it again. The same for a note renamed or deleted in the folder ("Keep mine"
 * makes it again). Text not saved when the editor closes goes to the page's UnsavedNotes,
 * which keeps trying (review of N11), and comes back here when the note is opened again.
 * Undo and redo are this editor's own (state/history.ts), as buttons and as Ctrl+Z, Ctrl+Shift+Z, Ctrl+Y.
 */
function NoteEditor({ session, name, text: fileText, at, kept, wide, leaving, onReload, onMoved, onDrop }: {
  session: Session; name: string; text: string; at: number; kept?: Unsaved; wide: boolean;
  leaving: { current: () => FileError | null };
  onReload: () => void; onMoved: (e: FileEntry) => void; onDrop: () => void;
}) {
  const first = kept?.text ?? fileText;
  const [text, setText] = useState(first);
  const shown = useDeferredValue(text);
  const [preview, setPreview] = useState(false);
  const stuck = kept?.stuck === 'changed' || kept?.stuck === 'missing' || kept?.stuck === 'exists' ? kept.stuck : null;
  const [save, setSave] = useState<SaveState>(stuck ? 'conflict' : first === fileText ? 'saved' : 'dirty');
  const [savedAt, setSavedAt] = useState<number | undefined>(at > 0 && first === fileText ? at : undefined);
  const [retryAt, setRetryAt] = useState<number>();
  /** Why a save waits for the person: changed / missing in the folder, or a name clash in letter case. */
  const [why, setWhy] = useState<'changed' | 'missing' | 'exists'>(stuck ?? 'changed');
  const [problem, setProblem] = useState<string | undefined>(kept?.stuck && !stuck ? errorText(kept.stuck, name) : undefined);
  const [saveAs, setSaveAs] = useState('');
  const [copied, setCopied] = useState<'yes' | 'no' | null>(null);
  const [history] = useState(() => new TextHistory(first));
  const box = useRef<HTMLTextAreaElement>(null);
  /** Where the caret goes after an undo or redo, set on the next render. */
  const caret = useRef<number | null>(null);
  const live = useRef({
    text: first, saved: fileText, base: kept ? kept.base : at as number | undefined, busy: false, again: false,
    conflict: stuck as 'changed' | 'missing' | 'exists' | null, timer: null as ReturnType<typeof setTimeout> | null, gone: false,
    /** When the first change not sent yet was made (for MAX_UNSAVED_MS); null when everything typed has been sent. */
    dirtySince: null as number | null,
    /** The last try to save failed: the note stays marked in red until a save goes through. */
    failed: false,
  });
  const unsaved = unsavedOf(session);

  /** The editor closed: text not saved goes to UnsavedNotes, which keeps it for the page and tries again. */
  const handOver = useCallback(() => {
    const l = live.current;
    if (l.timer) clearTimeout(l.timer);
    l.timer = null;
    unsaved.failing(name, false);
    // What the note says now, to show if the panel opens again while the GM's page is away.
    shownFiles(session).texts.set(`/${name}`, l.text);
    if (l.text !== l.saved) unsaved.keep(name, { text: l.text, ...(l.base !== undefined ? { base: l.base } : {}), ...(l.conflict ? { stuck: l.conflict } : {}), ...(l.failed ? { failed: true as const } : {}) });
  }, [unsaved, name, session]);

  /** A save failed: red everywhere (the sign, the list, the 📁 icon) until one goes through. */
  const failed = useCallback((yes: boolean) => {
    live.current.failed = yes;
    unsaved.failing(name, yes);
  }, [unsaved, name]);

  const write = useCallback(async (force = false) => {
    const l = live.current;
    if (l.timer) clearTimeout(l.timer);
    l.timer = null;
    if (l.busy) {
      l.again = true;
      return;
    }
    if (l.text === l.saved && !force) return;
    if (l.conflict && !force) return;
    const blob = new Blob([l.text], { type: 'text/plain' });
    if (blob.size > MAX_NOTE_BYTES) {
      if (!l.gone) {
        setSave('error');
        setRetryAt(undefined);
        setProblem(`This note is ${sizeText(blob.size)}; notes can be up to ${sizeText(MAX_NOTE_BYTES)}. It is not saved until it is shorter.`);
        failed(true);
      }
      return;
    }
    const sending = l.text;
    l.busy = true;
    l.dirtySince = null;
    if (!l.gone) setSave('saving');
    try {
      const entry = await session.fileWrite(name, blob, l.base, force || undefined);
      l.base = entry.at;
      l.saved = sending;
      l.conflict = null;
      if (!l.gone) {
        failed(false);
        setProblem(undefined);
        setRetryAt(undefined);
        setSavedAt(Date.now());
        setSave(l.text === l.saved ? 'saved' : 'dirty');
      }
    } catch (e) {
      const code = codeOf(e);
      if (code === 'changed' || code === 'missing' || code === 'exists') {
        l.conflict = code;
        if (!l.gone) {
          failed(true);
          setWhy(code);
          setSave('conflict');
          setRetryAt(undefined);
          setProblem(undefined);
        }
      } else {
        const again = passing(code);
        if (!l.gone) {
          failed(true);
          setSave('error');
          const reason = code === 'away' ? 'The GM cannot be reached.' : code === 'timeout' ? "The GM's page did not answer." : code === 'busy' ? "The GM's page is busy." : words(e, name);
          setProblem(`${reason}${again ? ' Your text is safe on this page and will be sent by itself.' : ''}`);
          setRetryAt(again ? Date.now() + RETRY_MS : undefined);
        }
        if (again && !l.gone) l.timer = setTimeout(() => void write(), RETRY_MS);
      }
    } finally {
      l.busy = false;
      if (l.gone) handOver();
      else if (l.again) {
        l.again = false;
        if (l.text !== l.saved && !l.conflict) void write();
      }
    }
  }, [session, name, handOver, failed]);

  /** The text is now `v` (typed, or a step of undo/redo): shown, and saved by the rhythm above. */
  const apply = (v: string) => {
    const l = live.current;
    l.text = v;
    setText(v);
    if (l.conflict) return;
    // After a failure the next try is already timed (RETRY_MS); typing does not hurry it.
    if (save === 'error' && l.timer) return;
    setSave(v === l.saved ? 'saved' : 'dirty');
    if (l.timer) clearTimeout(l.timer);
    l.timer = null;
    if (v === l.saved) {
      // Undone back to what is saved: nothing is waiting any more.
      l.dirtySince = null;
      setProblem(undefined);
      if (l.failed) failed(false);
      return;
    }
    const now = Date.now();
    l.dirtySince ??= now;
    l.timer = setTimeout(() => void write(), saveDelay(now, l.dirtySince));
  };

  const change = (v: string) => {
    history.record(v, Date.now());
    apply(v);
  };

  const step = (back: boolean) => {
    const before = live.current.text;
    const v = back ? history.undo() : history.redo();
    if (v === null) return;
    caret.current = caretAfter(before, v);
    apply(v);
  };

  // After an undo or redo the caret goes where the text changed, not to the end.
  useLayoutEffect(() => {
    const c = caret.current;
    caret.current = null;
    if (c !== null && box.current && document.activeElement === box.current) box.current.setSelectionRange(c, c);
  }, [text]);

  const onKey = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === 'z' && !e.shiftKey) {
      e.preventDefault();
      step(true);
    } else if ((k === 'z' && e.shiftKey) || k === 'y') {
      e.preventDefault();
      step(false);
    }
  };

  /** Save under another name (a clash in letter case with another file): the new file is opened. */
  const writeAs = async (typed: string) => {
    const l = live.current;
    const to = cleanName(`${typed.trim().replace(/\.md$/i, '')}.md`);
    if (kindOf(to) !== 'note') return setProblem(errorText('name'));
    try {
      const entry = await session.fileWrite(to, new Blob([l.text], { type: 'text/plain' }));
      l.saved = l.text;
      l.conflict = null;
      failed(false);
      onMoved(entry);
    } catch (e) {
      setProblem(words(e, to));
    }
  };

  const copy = () => {
    navigator.clipboard.writeText(live.current.text).then(() => setCopied('yes'), () => {
      // No clipboard (an older browser, or not allowed): select the text, to copy by hand.
      setCopied('no');
      setPreview(false);
      box.current?.select();
    });
    setTimeout(() => setCopied(null), 4000);
  };

  // Leaving with the text not saved for a reason only the person can settle: Files asks first.
  useEffect(() => {
    leaving.current = () => {
      const l = live.current;
      return l.text !== l.saved && l.conflict ? l.conflict : null;
    };
    return () => { leaving.current = () => null; };
  }, [leaving]);

  // Text brought back that is not saved yet (kept while the GM's page was away): try it now.
  useEffect(() => {
    if (first !== fileText && !stuck) void write();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // The page hidden (another tab, the phone locked) or being left: save now, as a last chance.
  useEffect(() => {
    const now = () => {
      const l = live.current;
      if (l.text !== l.saved && !l.conflict && !l.busy) void write();
    };
    const hidden = () => { if (document.visibilityState === 'hidden') now(); };
    document.addEventListener('visibilitychange', hidden);
    window.addEventListener('pagehide', now);
    return () => {
      document.removeEventListener('visibilitychange', hidden);
      window.removeEventListener('pagehide', now);
    };
  }, [write]);

  // Closing the note or the panel saves what is waiting; leaving the page with a change not saved asks first.
  useEffect(() => {
    const l = live.current;
    const warn = (e: BeforeUnloadEvent) => {
      if (l.text !== l.saved) e.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => {
      window.removeEventListener('beforeunload', warn);
      l.gone = true;
      // A save under way hands over when it ends (it may still succeed).
      if (!l.busy) handOver();
    };
  }, [handOver]);

  /** Drops this editor's changes: nothing is handed over when it closes. */
  const drop = () => {
    const l = live.current;
    l.saved = l.text;
    l.conflict = null;
    failed(false);
  };

  const area = (
    <textarea
      ref={box}
      className="files-text"
      data-file-text
      value={text}
      spellCheck
      aria-label={`Text of ${name}`}
      onChange={(e) => change(e.target.value)}
      onKeyDown={onKey}
      placeholder={'# Title\n\nWrite in Markdown: **bold**, *italic*, - lists, [links](https://…)'}
    />
  );
  return (
    <>
      <div className="files-tools files-edit-tools">
        {!wide && <button className={'quiet' + (preview ? ' on' : '')} data-act="file-preview" aria-pressed={preview} onClick={() => setPreview(!preview)}>{preview ? '✎ Edit' : '👁 Read'}</button>}
        <button className="files-step" data-act="file-undo" title="Undo (Ctrl+Z)" aria-label="Undo" disabled={!history.canUndo} onClick={() => step(true)}>↶</button>
        <button className="files-step" data-act="file-redo" title="Redo (Ctrl+Shift+Z)" aria-label="Redo" disabled={!history.canRedo} onClick={() => step(false)}>↷</button>
        <span className="grow" />
        <SaveSign state={save} savedAt={savedAt} retryAt={retryAt} />
      </div>
      {save === 'error' && (
        <div className="files-alarm" role="alert" data-files-note data-files-failed>
          <span className="files-alarm-words"><b>⚠ {name} is NOT saved.</b> {problem}</span>
          <span className="files-alarm-acts">
            <button className="files-alarm-main" data-act="file-save-now" title="Try to save it now" onClick={() => void write()}>Try now</button>
            <button data-act="file-copy-text" title="Copy the whole text, to keep it somewhere else" onClick={copy}>{copied === 'yes' ? 'Copied ✓' : 'Copy my text'}</button>
          </span>
          {copied === 'no' && <span className="small">Could not copy by itself: the text is selected, press Ctrl+C.</span>}
        </div>
      )}
      {save === 'conflict' && why === 'changed' && (
        <div className="chat-notice small" data-files-conflict="changed">
          {errorText('changed', name)}{' '}
          <button className="quiet" data-act="file-overwrite" onClick={() => void write(true)}>Keep mine</button>{' '}
          <button className="quiet" data-act="file-load-theirs" onClick={() => { drop(); onReload(); }}>Load theirs</button>
          <div className="dim">“Keep mine” writes your text over it. “Load theirs” drops your changes since the last save.</div>
        </div>
      )}
      {save === 'conflict' && why === 'missing' && (
        <div className="chat-notice small" data-files-conflict="missing">
          “{name}” was renamed or deleted in the game's folder since you opened it.{' '}
          <button className="quiet" data-act="file-overwrite" onClick={() => void write(true)}>Keep mine</button>{' '}
          <button className="quiet" data-act="file-drop-mine" onClick={() => { drop(); onDrop(); }}>Drop mine</button>
          <div className="dim">“Keep mine” saves your text as “{name}” again. “Drop mine” closes the note without saving.</div>
        </div>
      )}
      {save === 'conflict' && why === 'exists' && (
        <form className="chat-notice small" data-files-conflict="exists" onSubmit={(e) => { e.preventDefault(); void writeAs(saveAs); }}>
          Another file has the name “{name}” in other capital letters, so this note cannot be saved under it. Save it as:{' '}
          <input data-files-saveas value={saveAs} maxLength={90} placeholder="Another name" onChange={(e) => setSaveAs(e.target.value)} />
          <span className="dim">.md</span>{' '}
          <button className="quiet" data-act="file-save-as" disabled={!saveAs.trim()}>Save</button>
        </form>
      )}
      {problem && save !== 'error' && <div className="chat-note files-note" data-files-note>{problem}</div>}
      {wide
        ? <div className="files-split">{area}<Markdown text={shown} /></div>
        : preview ? <Markdown text={text} /> : area}
    </>
  );
}

/**
 * A note drawn from its Markdown as React elements: no HTML is ever made from the text. A
 * note over MAX_FORMATTED characters is shown as plain text unless asked for (review of
 * N11): reading is bounded, but a huge note from someone else need not cost the GM's page.
 */
export function Markdown({ text }: { text: string }) {
  const [anyway, setAnyway] = useState(false);
  if (text.length > MAX_FORMATTED && !anyway) {
    return (
      <div className="files-md" data-file-md="plain">
        <div className="chat-notice small">This note is long, so it is shown as plain text. <button className="quiet" data-act="file-format" onClick={() => setAnyway(true)}>Show formatted</button></div>
        <pre className="files-plain">{text}</pre>
      </div>
    );
  }
  return <div className="files-md" data-file-md>{parseMarkdown(text).map((b, i) => <MdBlock key={i} b={b} />)}</div>;
}

function MdBlock({ b }: { b: Block }): ReactNode {
  switch (b.t) {
    case 'h': {
      const H = `h${b.level}` as 'h1';
      return <H><MdInline kids={b.kids} /></H>;
    }
    case 'p': return <p><MdInline kids={b.kids} /></p>;
    case 'hr': return <hr />;
    case 'code': return <pre><code>{b.text}</code></pre>;
    case 'quote': return <blockquote>{b.blocks.map((x, i) => <MdBlock key={i} b={x} />)}</blockquote>;
    case 'list': {
      const items = b.items.map((it, i) => (
        <li key={i} className={it.check !== undefined ? 'task' : undefined}>
          {it.check !== undefined && <input type="checkbox" checked={it.check} readOnly disabled />}<MdInline kids={it.kids} />
        </li>
      ));
      return b.ordered ? <ol start={b.start}>{items}</ol> : <ul>{items}</ul>;
    }
  }
}

function MdInline({ kids }: { kids: Inline[] }): ReactNode {
  return kids.map((k, i) => {
    switch (k.t) {
      case 'text': return <Fragment key={i}>{lines(k.text)}</Fragment>;
      case 'code': return <code key={i}>{k.text}</code>;
      case 'strong': return <strong key={i}><MdInline kids={k.kids} /></strong>;
      case 'em': return <em key={i}><MdInline kids={k.kids} /></em>;
      case 'del': return <del key={i}><MdInline kids={k.kids} /></del>;
      case 'link': return (
        <Fragment key={i}>
          <a href={k.href} target="_blank" rel="noopener noreferrer nofollow"><MdInline kids={k.kids} /></a>
          {/* The text names one address, the link leads to another: say where it really goes. */}
          {k.host && <span className="files-host" data-link-host title="Where this link really leads"> ({k.host})</span>}
        </Fragment>
      );
    }
  });
}

/** Line breaks inside a paragraph stay line breaks, as people expect in notes. */
function lines(text: string): ReactNode {
  const parts = text.split('\n');
  return parts.map((p, i) => <Fragment key={i}>{i > 0 && <br />}{p}</Fragment>);
}
