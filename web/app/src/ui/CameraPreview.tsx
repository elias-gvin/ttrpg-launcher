import { useEffect, useRef, useState } from 'react';
import { BACKGROUND_LABELS, BACKGROUND_OFF, processCamera, type CameraBackground } from '../rtc/cameraBackground';
import { explainMediaError, openTrack } from '../rtc/media';

interface Props {
  track?: MediaStreamTrack;
  deviceId?: string;
  callCameraOn?: boolean;
  background?: CameraBackground;
  onApply?: (setting: CameraBackground) => Promise<boolean>;
  onClose: () => void;
}

/** The preview owns a private clone, even when the call camera is muted. */
export function CameraPreview({ track, deviceId, callCameraOn, background = BACKGROUND_OFF, onApply, onClose }: Props) {
  const box = useRef<HTMLDialogElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [size, setSize] = useState('');
  const [cameraProblem, setCameraProblem] = useState('');
  const [effectProblem, setEffectProblem] = useState('');
  const [applyProblem, setApplyProblem] = useState('');
  const [source, setSource] = useState<MediaStreamTrack>();
  const [mode, setMode] = useState(background.mode);
  const [image, setImage] = useState('image' in background ? background.image : undefined);
  const [ready, setReady] = useState(false);
  const [applying, setApplying] = useState(false);
  const [applied, setApplied] = useState(false);

  useEffect(() => {
    box.current!.showModal();
    let closed = false;
    let preview: MediaStreamTrack | undefined;
    const ended = () => setCameraProblem('The camera stopped. Close the preview and try again.');
    async function start() {
      try {
        preview = track?.readyState === 'live' ? track.clone() : await openTrack('video', deviceId);
        if (closed) return preview.stop();
        preview.enabled = true;
        preview.addEventListener('ended', ended);
        setSource(preview);
      } catch (error) {
        if (!closed) setCameraProblem(explainMediaError(error, 'camera'));
      }
    }
    void start();
    return () => {
      closed = true;
      preview?.removeEventListener('ended', ended);
      preview?.stop();
    };
  }, [track, deviceId]);

  function setting(): CameraBackground | undefined {
    if (mode === 'image') return image ? { mode, image } : undefined;
    if (mode === 'green') return { mode, image };
    return mode === 'off' ? BACKGROUND_OFF : { mode };
  }

  useEffect(() => {
    const output = video.current!;
    setSize('');
    setReady(false);
    setApplied(false);
    setEffectProblem('');
    setApplyProblem('');
    const next = setting();
    if (!source || !next) return;
    const abort = new AbortController();
    let local: Awaited<ReturnType<typeof processCamera>> | undefined;
    const show = (preview: MediaStreamTrack) => {
      output.srcObject = new MediaStream([preview]);
      setReady(true);
    };
    if (next.mode === 'off') show(source);
    else void processCamera(source, next, abort.signal, message => {
      output.srcObject = null;
      setReady(false);
      setEffectProblem(message);
    }).then(processed => {
      if (abort.signal.aborted) return processed.close();
      local = processed;
      show(processed.track);
    }).catch(error => {
      if (!abort.signal.aborted) setEffectProblem((error as Error).message);
    });
    return () => {
      abort.abort();
      local?.close();
      output.srcObject = null;
    };
  }, [source, mode, image]);

  const apply = async () => {
    const next = setting();
    if (!next || !onApply) return;
    setApplying(true);
    setApplyProblem('');
    try {
      if (await onApply(next)) setApplied(true);
      else setApplyProblem('The camera changed. Try applying the background again.');
    } catch (error) { setApplyProblem((error as Error).message || 'Could not apply the camera background.'); }
    finally { setApplying(false); }
  };

  const problem = cameraProblem || effectProblem;
  const visibility = callCameraOn === undefined ? 'Only you see this preview.'
    : `Camera is ${callCameraOn ? 'on' : 'off'} at the table. Only you see this preview.`;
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
          : !source ? 'Opening camera… ' : mode === 'image' && !image ? 'Choose a background image. ' : 'Preparing preview… ')}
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
        <div className="faint small">Camera backgrounds reset to Off when you rejoin.</div>
        {applyProblem && <div role="alert">{applyProblem}</div>}
      </>}
      <div className="set-row">
        {onApply && <button type="button" disabled={!ready || !!problem || applying || applied} onClick={() => void apply()}>
          {applying ? 'Applying…' : 'Apply to camera'}
        </button>}
        <button type="button" onClick={() => box.current?.close()}>Close</button>
      </div>
    </div>
  </dialog>;
}
