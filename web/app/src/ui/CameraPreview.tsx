import { useEffect, useMemo, useRef, useState } from 'react';
import { BACKGROUND_LABELS, BACKGROUND_OFF, processCamera, type CameraBackground } from '../rtc/cameraBackground';
import { explainMediaError, openTrack } from '../rtc/media';

interface Props {
  track?: MediaStreamTrack;
  deviceId?: string;
  /** Undefined outside a call, null when the table camera is off. */
  liveCamera?: MediaStreamTrack | null;
  background?: CameraBackground;
  onApply?: (setting: CameraBackground) => Promise<boolean>;
  onClose: () => void;
}

/** The preview owns a private clone, even when the call camera is muted. */
export function CameraPreview({ track, deviceId, liveCamera, background = BACKGROUND_OFF, onApply, onClose }: Props) {
  const box = useRef<HTMLDialogElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [size, setSize] = useState('');
  const [problem, setProblem] = useState('');
  const [applyProblem, setApplyProblem] = useState('');
  const [mode, setMode] = useState(background.mode);
  const [image, setImage] = useState('image' in background ? background.image : undefined);
  const [ready, setReady] = useState(false);
  const [applying, setApplying] = useState(false);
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
      if (await onApply(draft)) setApplied(true);
      else setApplyProblem('The camera changed. Try applying the background again.');
    } catch (error) { setApplyProblem((error as Error).message || 'Could not apply the camera background.'); }
    finally { setApplying(false); }
  };

  const visibility = liveCamera === undefined ? 'Only you see this preview.'
    : `Camera is ${liveCamera ? 'on' : 'off'} at the table. Only you see this preview.`;
  return <dialog ref={box} className="board-files camera-preview" aria-label="Camera preview"
    onClose={onClose} onKeyDown={e => e.stopPropagation()}>
    <div className="stack">
      <h2>Camera preview</h2>
      <video ref={video} autoPlay muted playsInline hidden={!ready || !!problem} onResize={e => {
        const { videoWidth, videoHeight } = e.currentTarget;
        if (videoWidth) setSize(`${videoWidth} × ${videoHeight}`);
      }} />
      {problem && <div role="alert">{problem}</div>}
      <div role="status">
        {!problem && (applied ? 'Background applied. ' : size ? `${size} · `
          : applying ? 'Applying… ' : mode === 'image' && !image ? 'Choose a background image. ' : 'Preparing preview… ')}
        {visibility}
      </div>
      {onApply && <>
        <label className="set-row">
          <span className="set-label grow">Camera background</span>
          <select value={mode} disabled={applying} onChange={e => setMode(e.target.value as CameraBackground['mode'])}>
            {Object.entries(BACKGROUND_LABELS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
        </label>
        {(mode === 'image' || mode === 'green') && <label className="stack">
          <span>{mode === 'green' ? 'Background image (optional)' : 'Background image'}</span>
          <input type="file" accept="image/*" disabled={applying} onChange={e => {
            const file = e.currentTarget.files?.[0];
            if (file) setImage(file);
            e.currentTarget.value = '';
          }} />
          {image && <span className="small">{image.name} <button type="button" className="set-step" disabled={applying}
            onClick={() => setImage(undefined)}>Remove image</button></span>}
        </label>}
        <div className="faint small">Backgrounds reset to Off when you rejoin. Applying an effect keeps your camera off on the next join.</div>
        {applyProblem && <div role="alert">{applyProblem}</div>}
      </>}
      <div className="set-row">
        {onApply && <button type="button" data-act="apply-camera-background" disabled={!ready || !!problem || applying || matches} onClick={() => void apply()}>
          {applying ? 'Applying…' : 'Apply to camera'}
        </button>}
        <button type="button" onClick={() => box.current?.close()}>Close</button>
      </div>
    </div>
  </dialog>;
}
