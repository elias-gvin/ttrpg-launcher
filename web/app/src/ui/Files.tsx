// The 📁 Files panel (N11, OPEN-QUESTIONS 77): everyone's own list of files, kept on the
// GM's side in the game's folder. Players: Markdown notes (create, edit, rename, delete) and
// pictures (add, view). The GM: the same, plus .excalidraw files ("open on the board") and
// music (listed only: playing needs the helper app, which comes later); and every player's
// list, opened read only (the GM changes players' files in the folder, not here).

import { Fragment, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { cleanName, errorText, extsFor, freeName, GM_FILES, kindOf, kindsFor, MAX_NOTE_BYTES, MAX_PICTURE_BYTES, sameName, typeOf, type FileEntry, type FileError, type FileKind } from '../state/files';
import { sizeText } from '../state/chat';
import { FileProblem, type Session } from '../state/session';
import { passing, RETRY_MS, UnsavedNotes, type Unsaved } from '../state/unsaved';
import { MAX_FORMATTED, parseMarkdown, type Block, type Inline } from './markdown';
import { usePanelWidth } from './Panel';

/** Autosave this long after the last key (N11). */
export const AUTOSAVE_MS = 1000;

const ICON: Record<FileKind, string> = { note: '📝', picture: '🖼', board: '✏️', music: '🎵' };

const words = (e: unknown, name?: string) => (e instanceof FileProblem ? errorText(e.code, e.code === 'exists' ? e.entry?.name ?? name : name) : (e as Error)?.message || String(e));
const codeOf = (e: unknown) => (e instanceof FileProblem ? e.code : undefined);

/**
 * Notes of this page's person not saved when their editor closed, for as long as the page
 * is open (review of N11: closing a note while the GM's page was away lost the text). One
 * per session, so it outlives the panel.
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
  if (file.type === 'image/gif') throw new Error(`This GIF is ${sizeText(file.size)}; pictures can be up to 3.2 MB.`);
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
    if (!out || out.size > MAX_PICTURE_BYTES) throw new Error('This picture is too large, even made smaller (up to 3.2 MB).');
    return out;
  } finally {
    bitmap.close();
  }
}

/** The extension a picture made smaller is saved with. */
const extOfType = (type: string) => (type === 'image/webp' ? 'webp' : type === 'image/jpeg' ? 'jpg' : null);

export function Files({ session }: { session: Session }) {
  // Re-render on the session's changes (whether the GM's page is here).
  const [, bump] = useState(0);
  useEffect(() => session.subscribe(() => bump((x) => x + 1)), [session]);
  const unsaved = unsavedOf(session);
  useEffect(() => unsaved.subscribe(() => bump((x) => x + 1)), [unsaved]);
  const { width, handle } = usePanelWidth('files-resize');
  const isGm = session.isGm;
  /** Whose files are shown: on the GM's page "gm" (Mine) or a player's ID; elsewhere always this page's own. */
  const [person, setPerson] = useState(GM_FILES);
  const own = !isGm || person === GM_FILES;
  const who = isGm && person !== GM_FILES ? person : undefined;
  const [files, setFiles] = useState<FileEntry[] | null>(null);
  /** Files in the folder past the most a list carries (review of N11). */
  const [more, setMore] = useState(0);
  const [note, setNote] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [opened, setOpened] = useState<FileEntry | null>(null);
  const [naming, setNaming] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [boarding, setBoarding] = useState<string | null>(null);
  const [dropping, setDropping] = useState(false);
  const reachable = session.filesReachable;
  const asked = useRef(0);
  /** What was last typed in a rename box, shown again after a clash. */
  const renameTyped = useRef<string | null>(null);

  const refresh = useCallback(async () => {
    const n = ++asked.current;
    try {
      const { files: list, more: past } = await session.fileListing(who);
      if (n === asked.current) {
        setFiles(list);
        setMore(past);
        setNote(undefined);
      }
    } catch (e) {
      if (n === asked.current) setNote(words(e));
    }
  }, [session, who]);

  // The list when the panel opens, when another person's list is chosen, and when the GM's page comes back.
  useEffect(() => {
    setFiles(null);
    setOpened(null);
  }, [person]);
  useEffect(() => {
    if (reachable) void refresh();
  }, [refresh, reachable]);

  const names = files?.map((f) => f.name) ?? [];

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
      setOpened(entry);
    }
  };

  const add = async (list: File[]) => {
    for (const file of list) {
      const raw = cleanName(file.name || 'picture.png');
      const kind = kindOf(raw);
      if (!kind || !kindsFor(isGm).includes(kind)) {
        setNote(`“${raw}”: ${isGm ? 'notes (.md), pictures, boards (.excalidraw) and music can be kept here.' : 'notes (.md) and pictures (PNG, JPEG, WebP, GIF) can be kept here.'}`);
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
      } catch (e) {
        setNote((e as Error).message);
        continue;
      }
      const ext = /\.([^.]+)$/.exec(name)![1];
      name = freeName(name.slice(0, -ext.length - 1), ext, names);
      names.push(name);
      await run(() => session.fileWrite(name, blob), name);
    }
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

  let body: ReactNode;
  if (opened) {
    body = <Opened key={`${person}/${opened.name}`} session={session} entry={opened} who={who} readOnly={!own} onBack={() => { setOpened(null); void refresh(); }} onMoved={(e) => { setOpened(e); void refresh(); }} />;
  } else {
    body = (
      <>
        {own && (
          <div className="files-tools">
            <button className="quiet" data-act="file-new-note" disabled={!reachable || busy} onClick={() => setNaming(naming === null ? '' : null)}>＋ Note</button>
            <button className="quiet" data-act="file-add" disabled={!reachable || busy} title={isGm ? 'Add notes, pictures, boards or music from this computer' : 'Add pictures (or .md notes) from this computer'} onClick={() => void chooseFiles(extsFor(isGm)).then(add)}>{isGm ? '＋ Add files…' : '＋ Add picture…'}</button>
            <span className="grow" />
            <button className="quiet" data-act="files-refresh" title="Read the list again" disabled={!reachable} onClick={() => void refresh()}>↻</button>
          </div>
        )}
        {naming !== null && (
          <form className="files-name" onSubmit={(e) => { e.preventDefault(); void createNote(naming); }}>
            <input autoFocus data-files-newname placeholder="Name of the note" value={naming} maxLength={90} onChange={(e) => setNaming(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') setNaming(null); }} />
            <span className="dim small">.md</span>
            <button className="primary" data-act="file-create" disabled={busy}>Create</button>
          </form>
        )}
        <div className="files-list" data-files-list={files?.length ?? 'loading'}>
          {files === null && reachable && !note && <div className="chat-empty">Loading…</div>}
          {more > 0 && <div className="chat-empty small" data-files-more>…and {more} more in the game's folder.</div>}
          {files?.length === 0 && (
            <div className="chat-empty">
              {own ? <>No files yet.<br />Make a note (a character sheet is a note too) or add a picture.</> : 'No files in this list.'}
            </div>
          )}
          {files?.map((f) => {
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
            return (
              <Fragment key={f.name}>
                <div className="files-row" data-file={f.name} data-kind={kind}>
                  <button
                    className="files-open"
                    data-act="file-open"
                    title={kind === 'board' ? 'Open on the board' : kind === 'music' ? 'Music' : 'Open'}
                    onClick={() => {
                      if (kind === 'board') setBoarding(boarding === f.name ? null : f.name);
                      else setOpened(f);
                    }}
                  >
                    <span className="files-icon">{ICON[kind]}</span>
                    <span className="files-fname">{f.name}</span>
                    {own && unsaved.notes.has(f.name) && <span className="files-unsaved small" data-file-unsaved title="Your last changes are kept on this page and not saved yet">Not saved</span>}
                    <span className="faint small">{sizeText(f.bytes)}</span>
                  </button>
                  {own && reachable && (
                    <>
                      <button className="files-act" data-act="file-rename" title="Rename" onClick={() => { renameTyped.current = null; setRenaming(f.name); }}>✎</button>
                      <button className="files-act" data-act="file-delete" title="Delete" onClick={() => setDeleting(deleting === f.name ? null : f.name)}>🗑</button>
                    </>
                  )}
                </div>
                {deleting === f.name && (
                  <div className="files-confirm" data-files-confirm="delete">
                    Delete “{f.name}”?{' '}
                    <button className="quiet bad" data-act="file-delete-ok" onClick={() => { setDeleting(null); void run(() => session.fileDelete(f.name), f.name); }}>Delete</button>{' '}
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
          })}
        </div>
      </>
    );
  }

  return (
    <aside
      className="chat files-panel"
      data-files={person}
      data-dropping={dropping ? '1' : undefined}
      style={{ width }}
      onDragOver={(e) => { if (own && e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDropping(true); } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropping(false); }}
      onDrop={onDrop}
    >
      {handle}
      {dropping && <div className="chat-drop">📎 Drop to add to your files<span className="small">{isGm ? 'Notes, pictures, boards, music' : 'Pictures and .md notes'}</span></div>}
      <div className="chat-head"><b>📁 Files</b></div>
      {isGm && (
        <div className="files-people" role="tablist">
          {session.filePeople().map((p) => (
            <button key={p.id} role="tab" className={'files-person' + (p.id === person ? ' on' : '')} aria-selected={p.id === person} data-files-person={p.id} onClick={() => setPerson(p.id)}>{p.name}</button>
          ))}
        </div>
      )}
      {!isGm && <div className="chat-notice small files-where">Your files are kept on the GM's computer, with the game. The GM can read them.</div>}
      {isGm && !own && <div className="chat-notice small" data-files-readonly>Read only. To change a player's files, use the game's folder: files/{person}/.</div>}
      {!reachable && <div className="chat-note files-note" data-files-away>{errorText('away')}</div>}
      {note && <div className="chat-note files-note" data-files-note>{note}</div>}
      {body}
    </aside>
  );
}

/** One file opened in the panel: a note (editor or preview), a picture, or music (a line about it). */
function Opened({ session, entry, who, readOnly, onBack, onMoved }: { session: Session; entry: FileEntry; who?: string; readOnly: boolean; onBack: () => void; onMoved: (e: FileEntry) => void }) {
  const kind = kindOf(entry.name)!;
  const [state, setState] = useState<{ text?: string; url?: string; at: number; kept?: Unsaved } | null>(null);
  const [problem, setProblem] = useState<string>();
  const [big, setBig] = useState(false);
  const [n, reload] = useState(0);
  /** The editor says here whether leaving now would leave its text unsaved, and why. */
  const leaving = useRef<() => FileError | null>(() => null);
  const [asking, setAsking] = useState<FileError | null>(null);
  const unsaved = unsavedOf(session);

  useEffect(() => {
    if (kind === 'music' || kind === 'board') return;
    let alive = true;
    let url: string | undefined;
    setProblem(undefined);
    // Read again ("Load theirs", ↻): nothing is shown until the new copy is here, so an editor never starts from the old text.
    setState(null);
    const own = !readOnly && kind === 'note';
    // Text kept from when this note was last closed unsaved: wait for a save of it under way, then take it over.
    void (own ? unsaved.settle() : Promise.resolve()).then(() => session.fileRead(entry.name, who)).then(async ({ blob, entry: e }) => {
      if (!alive) return;
      if (kind === 'note') setState({ text: await blob.text(), at: e.at, ...(own && n === 0 ? { kept: unsaved.take(entry.name) } : {}) });
      else {
        // Shown only as a picture of a type the app allows (never SVG), from its own bytes.
        url = URL.createObjectURL(new Blob([blob], { type: typeOf(entry.name) }));
        setState({ url, at: e.at });
      }
    }, (e) => {
      if (!alive) return;
      // The file went from the folder while text for it was kept here: the editor starts from that text and asks.
      const kept = own && n === 0 && codeOf(e) === 'missing' ? unsaved.take(entry.name) : undefined;
      if (kept) setState({ text: '', at: 0, kept: { ...kept, stuck: 'missing' } });
      else setProblem(words(e, entry.name));
    });
    return () => {
      alive = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [session, entry.name, who, kind, n, readOnly, unsaved]);

  const back = () => {
    const why = leaving.current();
    if (why) setAsking(why);
    else onBack();
  };

  return (
    <div className="files-open-view" data-file-open={entry.name} data-kind={kind}>
      <div className="files-tools">
        <button className="quiet" data-act="file-back" onClick={back}>← Files</button>
        <span className="files-fname" title={entry.name}>{entry.name}</span>
        <span className="grow" />
        {readOnly && kind !== 'music' && <button className="quiet" data-act="file-reload" title="Read it again" onClick={() => reload((x) => x + 1)}>↻</button>}
      </div>
      {asking && (
        <div className="files-confirm" data-files-confirm="leave">
          Your changes to “{entry.name}” are not saved: {asking === 'changed' ? "the file was changed in the game's folder." : asking === 'missing' ? "the file was renamed or deleted in the game's folder." : errorText(asking, entry.name)}{' '}
          <button className="quiet" data-act="file-leave-stay" onClick={() => setAsking(null)}>Stay</button>{' '}
          <button className="quiet" data-act="file-leave-ok" onClick={() => { setAsking(null); onBack(); }}>Leave</button>
          <div className="small dim">If you leave, your text is kept on this page until you open the note again or close the page.</div>
        </div>
      )}
      {problem && <div className="chat-note files-note" data-files-note>{problem}</div>}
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
      {kind === 'note' && state && state.text !== undefined && (
        readOnly
          ? <ReadNote text={state.text} />
          : <NoteEditor key={n} session={session} name={entry.name} text={state.text} at={state.at} kept={state.kept} leaving={leaving} onReload={() => reload((x) => x + 1)} onMoved={onMoved} onDrop={onBack} />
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

/** A note someone else keeps (the GM looking at a player's): the preview, or its text. */
function ReadNote({ text }: { text: string }) {
  const [source, setSource] = useState(false);
  return (
    <>
      <div className="files-tools">
        <button className={'quiet' + (source ? '' : ' on')} data-act="file-preview" aria-pressed={!source} onClick={() => setSource(!source)}>{source ? 'Show formatted' : 'Show text'}</button>
      </div>
      {source ? <textarea className="files-text" data-file-text readOnly value={text} /> : <Markdown text={text} />}
    </>
  );
}

type SaveState = 'saved' | 'dirty' | 'saving' | 'error' | 'conflict';

/**
 * A note being edited. Saved AUTOSAVE_MS after the last key, when the note or the panel
 * closes, and before the page goes (the browser asks while a change is not saved). Last
 * write wins, except that a note changed on the GM's side since it was read here is not
 * written over without asking: "Keep mine" writes over it, "Load theirs" reads it again.
 * The same for a note renamed or deleted in the folder ("Keep mine" makes it again). Text
 * not saved when the editor closes goes to the page's UnsavedNotes, which keeps trying
 * (review of N11), and comes back here when the note is opened again.
 */
function NoteEditor({ session, name, text: fileText, at, kept, leaving, onReload, onMoved, onDrop }: {
  session: Session; name: string; text: string; at: number; kept?: Unsaved;
  leaving: { current: () => FileError | null };
  onReload: () => void; onMoved: (e: FileEntry) => void; onDrop: () => void;
}) {
  const first = kept?.text ?? fileText;
  const [text, setText] = useState(first);
  const [preview, setPreview] = useState(false);
  const stuck = kept?.stuck === 'changed' || kept?.stuck === 'missing' || kept?.stuck === 'exists' ? kept.stuck : null;
  const [save, setSave] = useState<SaveState>(stuck ? 'conflict' : first === fileText ? 'saved' : 'dirty');
  /** Why a save waits for the person: changed / missing in the folder, or a name clash in letter case. */
  const [why, setWhy] = useState<'changed' | 'missing' | 'exists'>(stuck ?? 'changed');
  const [problem, setProblem] = useState<string | undefined>(kept?.stuck && !stuck ? errorText(kept.stuck, name) : undefined);
  const [saveAs, setSaveAs] = useState('');
  const live = useRef({
    text: first, saved: fileText, base: kept ? kept.base : at as number | undefined, busy: false, again: false,
    conflict: stuck as 'changed' | 'missing' | 'exists' | null, timer: null as ReturnType<typeof setTimeout> | null, gone: false,
  });
  const unsaved = unsavedOf(session);

  /** The editor closed: text not saved goes to UnsavedNotes, which keeps it for the page and tries again. */
  const handOver = useCallback(() => {
    const l = live.current;
    if (l.timer) clearTimeout(l.timer);
    l.timer = null;
    if (l.text !== l.saved) unsaved.keep(name, { text: l.text, ...(l.base !== undefined ? { base: l.base } : {}), ...(l.conflict ? { stuck: l.conflict } : {}) });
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
        setProblem(`This note is ${sizeText(blob.size)}; notes can be up to 200 kB. It is not saved until it is shorter.`);
      }
      return;
    }
    const sending = l.text;
    l.busy = true;
    if (!l.gone) setSave('saving');
    try {
      const entry = await session.fileWrite(name, blob, l.base, force || undefined);
      l.base = entry.at;
      l.saved = sending;
      l.conflict = null;
      if (!l.gone) {
        setProblem(undefined);
        setSave(l.text === l.saved ? 'saved' : 'dirty');
      }
    } catch (e) {
      const code = codeOf(e);
      if (code === 'changed' || code === 'missing' || code === 'exists') {
        l.conflict = code;
        if (!l.gone) {
          setWhy(code);
          setSave('conflict');
          setProblem(undefined);
        }
      } else {
        if (!l.gone) {
          setSave('error');
          setProblem(`Not saved: ${words(e, name)}${passing(code) ? ' Your text stays here and is saved when it can be.' : ''}`);
        }
        if (passing(code) && !l.gone) l.timer = setTimeout(() => void write(), RETRY_MS);
      }
    } finally {
      l.busy = false;
      if (l.gone) handOver();
      else if (l.again) {
        l.again = false;
        if (l.text !== l.saved && !l.conflict) void write();
      }
    }
  }, [session, name, handOver]);

  const change = (v: string) => {
    const l = live.current;
    l.text = v;
    setText(v);
    if (l.conflict) return;
    setSave('dirty');
    if (l.timer) clearTimeout(l.timer);
    l.timer = setTimeout(() => void write(), AUTOSAVE_MS);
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
      onMoved(entry);
    } catch (e) {
      setProblem(words(e, to));
    }
  };

  // Leaving with the text not saved for a reason only the person can settle: Opened asks first.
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
  };

  const label: Record<SaveState, string> = { saved: 'Saved', dirty: 'Not saved yet', saving: 'Saving…', error: 'Not saved', conflict: 'Not saved' };
  return (
    <>
      <div className="files-tools">
        <button className={'quiet' + (preview ? ' on' : '')} data-act="file-preview" aria-pressed={preview} onClick={() => setPreview(!preview)}>{preview ? '✎ Edit' : '👁 Preview'}</button>
        <span className="grow" />
        <span className={'small files-save ' + save} data-file-save={save}>{label[save]}</span>
      </div>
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
      {problem && <div className="chat-note files-note" data-files-note>{problem}</div>}
      {preview
        ? <Markdown text={text} />
        : <textarea className="files-text" data-file-text value={text} spellCheck onChange={(e) => change(e.target.value)} placeholder={'# Title\n\nWrite in Markdown: **bold**, *italic*, - lists, [links](https://…)'} />}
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
