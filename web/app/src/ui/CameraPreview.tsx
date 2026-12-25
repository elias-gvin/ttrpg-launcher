import { CameraPictures, pictureError, remember, type CameraFiles } from './CameraPictures';
import { selectionOf, saveSelection, type Selection } from './cameraSelection';
import { kindOf } from '../state/files';
import { prepareFilePicture } from './filePicture';
import { NothingIcon, PhotoIcon } from './icons';
export type { CameraFiles } from './CameraPictures';
import { useEffect, useMemo, useRef, useState } from 'react';
import { BACKGROUND_LABELS, BACKGROUND_OFF, processCamera, type CameraBackground } from '../rtc/cameraBackground';
import { explainMediaError, openTrack } from '../rtc/media';

interface Props {
  files?: CameraFiles;
  onSaveError?: (message: string) => void;
  track?: MediaStreamTrack;
  deviceId?: string;
  /** Undefined outside a call, null when the table camera is off. */
  liveCamera?: MediaStreamTrack | null;
  background?: CameraBackground;
  onApply?: (setting: CameraBackground) => Promise<boolean>;
  onClose: () => void;
}

/** The preview owns a private clone, even when the call camera is muted. */
export function CameraPreview({ files, onSaveError, track, deviceId, liveCamera, background = BACKGROUND_OFF, onApply, onClose }: Props) {
  const box = useRef<HTMLDialogElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [size, setSize] = useState('');
  const [problem, setProblem] = useState('');
  const [applyProblem, setApplyProblem] = useState('');
  const [mode, setMode] = useState(background.mode);
  const [selection, select] = useState<Selection | undefined>(() =>
    'image' in background && background.image ? selectionOf(background.image) : undefined);
  const image = selection?.file;
  const [ready, setReady] = useState(false);
  const [applying, setApplying] = useState(false);
  const [saving, setSaving] = useState(false);
  const [applied, setApplied] = useState(false);

  useEffect(() => { box.current!.showModal(); }, []);

  const draft = useMemo((): CameraBackground | undefined => {
    if (mode === 'image') return image ? { mode, image } : undefined;
    if (mode === 'green') return { mode, image };
    return mode === 'off' ? BACKGROUND_OFF : { mode };
  }, [mode, image]);
  // Viewing the applied setting needs only a clone of the outgoing track.
  // A changed draft or a muted camera must use a private source instead.
  const matches = draft?.mode === background.mode &&
    (!('image' in draft) || draft.image === ('image' in background ? background.image : undefined));
  const shared = matches && liveCamera ? liveCamera : undefined;

  useEffect(() => {
    const output = video.current!;
    setSize('');
    setReady(false);
    setProblem('');
    if (!draft || applying) return;
    const abort = new AbortController();
    const { signal } = abort;
    let source: MediaStreamTrack | undefined;
    let effect: Awaited<ReturnType<typeof processCamera>> | undefined;
    const fail = (message: string) => {
      if (signal.aborted) return;
      setProblem(message);
      setReady(false);
      output.srcObject = null;
      source?.stop();
    };
    async function start(choice: CameraBackground) {
      try {
        const input = shared ?? track;
        source = input?.readyState === 'live' ? input.clone() : await openTrack('video', deviceId);
        if (signal.aborted) return source.stop();
        source.enabled = true;
        source.addEventListener('ended', () => fail('The camera stopped. Close the preview and try again.'), { signal });
        if (!shared && choice.mode !== 'off') {
          effect = await processCamera(source, choice, signal, fail);
          if (signal.aborted) return effect.close();
        }
        output.srcObject = new MediaStream([effect?.track ?? source]);
        setReady(true);
      } catch (error) {
        fail(source ? (error as Error).message : explainMediaError(error, 'camera'));
      }
    }
    void start(draft);
    return () => {
      abort.abort();
      effect?.close();
      source?.stop();
      output.srcObject = null;
    };
  }, [shared, track, deviceId, draft, applying]);

  useEffect(() => {
    setApplied(false);
    setApplyProblem('');
  }, [draft]);

  const apply = async () => {
    if (!draft || !onApply) return;
    setApplying(true);
    setApplyProblem('');
    try {
      const save = files?.filesReachable && selection && !selection.stored;
      if (!await onApply(draft)) {
        setApplyProblem('The camera changed. Try applying the background again.');
        return;
      }
      setApplied(true);
      if (files && selection) {
        if (selection.stored) remember(files, selection.stored);
        else if (save) {
          setSaving(true);
          setApplying(false);
          try {
            const name = await saveSelection(files, selection.file);
            remember(files, name);
            select(selectionOf(selection.file));
          } catch (reason) {
            const message = 'Background applied, but the picture was not saved. ' + pictureError(reason);
            if (box.current?.open) setApplyProblem(message);
            else onSaveError?.(message);
          } finally { setSaving(false); }
        }
      }
    } catch (error) { setApplyProblem((error as Error).message || 'Could not apply the camera background.'); }
    finally { setApplying(false); }
  };

  const visibility = liveCamera === undefined ? 'Only you see this preview.'
    : `Camera is ${liveCamera ? 'on' : 'off'} at the table. Only you see this preview.`;
  const upload = useRef<HTMLInputElement>(null);
  const pending = useRef(0);
  const [reading, setReading] = useState(false);
  const [readError, setReadError] = useState('');
  function choose(next: Selection) {
    setReadError('');
    select(next);
    setMode(mode === 'green' ? 'green' : 'image');
  }
  async function importImage(file?: File) {
    if (!file || applying || saving || !onApply) return;
    const token = ++pending.current;
    setReading(true);
    setReadError('');
    try {
      if (kindOf(file.name) !== 'picture') throw new Error('Choose a JPG, PNG, GIF or WebP image.');
      const { name, blob } = await prepareFilePicture(file);
      if (token === pending.current) choose({ file: new File([blob], name, {type: blob.type}) });
    } catch (e) { if (token === pending.current) setReadError(pictureError(e)); }
    finally { if (token === pending.current) setReading(false); }
  }
  const busy = applying || saving || reading;
  return <dialog ref={box} className={'board-files camera-preview' + (onApply ? ' with-effects' : '')} aria-label="Camera preview"
    onClose={onClose} onCancel={e => { if (applying) e.preventDefault(); }}
    onKeyDown={e => e.stopPropagation()}
    onDragOver={e => { e.preventDefault(); e.stopPropagation(); }}
    onDrop={e => { e.preventDefault(); e.stopPropagation(); void importImage(e.dataTransfer.files[0]); }}
    onPaste={e => {
      if (e.clipboardData.files.length) { e.preventDefault(); e.stopPropagation(); void importImage(e.clipboardData.files[0]); }
    }}>
    <div className="camera-files-head">
      <h2>{onApply ? 'Backgrounds & effects' : 'Camera preview'}</h2>
      <button type="button" className="quiet" aria-label="Close preview" disabled={applying} onClick={() => box.current?.close()}>✕</button>
    </div>
    <div className="camera-layout">
      <div className="camera-view">
        <video ref={video} autoPlay muted playsInline hidden={!ready || !!problem} onResize={e => {
          const { videoWidth, videoHeight } = e.currentTarget;
          if (videoWidth) setSize(`${videoWidth} × ${videoHeight}`);
        }} />
        {problem && <div role="alert">{problem}</div>}
        <div role="status" className="small dim">
          {!problem && (saving ? 'Saving picture… ' : applied ? 'Background applied. ' : size ? `${size} · `
            : applying ? 'Applying… ' : 'Preparing preview… ')}
          {visibility}
        </div>
      </div>
      {onApply && <fieldset className="camera-effects" disabled={busy}>
        <strong>Background</strong>
        <div className="camera-tiles">
          {(['off', 'soft', 'blur'] as const).map(value =>
            <button type="button" key={value} data-effect={value} aria-pressed={mode === value}
              onClick={() => { setMode(value); select(undefined); setReadError(''); }}>
              <span className="effect-icon" aria-hidden>{value === 'off' ? <NothingIcon/> : <PhotoIcon/>}</span>
              {BACKGROUND_LABELS[value]}
            </button>)}
        </div>
        <CameraPictures files={files} selection={selection} select={choose} upload={() => upload.current?.click()} />
        <input ref={upload} hidden type="file" accept=".jpg,.jpeg,.png,.gif,.webp" onChange={e => {
          void importImage(e.target.files?.[0]); e.target.value = '';
        }}/>
        {reading && <small>Reading image…</small>}
        {readError && <small role="alert">{readError}</small>}
        {selection && <div className="camera-files-head"><small>{selection.stored || selection.file.name}</small>
          <button type="button" className="quiet" onClick={() => { select(undefined); if (mode === 'image') setMode('off'); }}>Remove</button>
        </div>}
        <small className="dim">{selection && !selection.stored
          ? files?.filesReachable ? files.sync?.flags.mine
              ? 'Apply saves the picture to My files. Peer sync can copy the file and its metadata to other participants.'
              : 'Apply saves this picture to My files.'
            : 'This picture will only be used during this call.'
          : 'Drop a picture here or paste from the clipboard.'}</small>
        <label><input type="checkbox" data-effect="green" checked={mode === 'green'}
          onChange={e => setMode(e.target.checked ? 'green' : image ? 'image' : 'off')} /> I have a green screen</label>
      </fieldset>}
    </div>
    {onApply && <div className="small dim">Backgrounds reset to Off when you rejoin. Applying an effect keeps your camera off on the next join.</div>}
    {applyProblem && <div role="alert">{applyProblem}</div>}
    <div className="camera-actions">
      <button type="button" disabled={applying} onClick={() => box.current?.close()}>{applied || !onApply ? 'Close' : 'Cancel'}</button>
      {onApply && <button className="primary" type="button" data-act="apply-camera-background" disabled={!ready || !!problem || busy || matches} onClick={() => void apply()}>
        {applying ? 'Applying…' : 'Apply to camera'}
      </button>}
    </div>
  </dialog>;
}
