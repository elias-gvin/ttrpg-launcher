import { useEffect, useRef, useState } from 'react';
import { explainMediaError, openTrack } from '../rtc/media';

/** Snapshot the source on click. Granting permission can change the device list. */
export function CameraPreview({ track, deviceId, onClose }: {
  track?: MediaStreamTrack;
  deviceId?: string;
  onClose: () => void;
}) {
  const box = useRef<HTMLDialogElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [size, setSize] = useState('');
  const [problem, setProblem] = useState('');

  useEffect(() => {
    box.current!.showModal();
    const output = video.current!;
    let closed = false;
    let preview: MediaStreamTrack | undefined;
    const ended = () => setProblem('The camera stopped. Close the preview and try again.');
    async function start() {
      try {
        // A disabled call track must stay disabled. Only the local clone can be enabled here.
        preview = track?.readyState === 'live' ? track.clone() : await openTrack('video', deviceId);
        if (closed) return preview.stop(); // Permission arrived after dismissal.
        preview.enabled = true;
        preview.addEventListener('ended', ended);
        output.srcObject = new MediaStream([preview]);
      } catch (error) {
        if (!closed) setProblem(explainMediaError(error, 'camera'));
      }
    }
    void start();
    return () => {
      closed = true;
      preview?.removeEventListener('ended', ended);
      preview?.stop();
      output.srcObject = null;
    };
  }, [track, deviceId]);

  const visibility = track?.readyState === 'live' && track.enabled
    ? 'Camera is on at the table.'
    : 'Only you see this preview.';
  return <dialog ref={box} className="board-files camera-preview" aria-label="Camera preview"
    onClose={onClose} onKeyDown={e => e.stopPropagation()}>
    <div className="stack">
      <h2>Camera preview</h2>
      <video ref={video} autoPlay muted playsInline hidden={!!problem} onResize={e => {
        const { videoWidth, videoHeight } = e.currentTarget;
        if (videoWidth) setSize(`${videoWidth} × ${videoHeight}`);
      }} />
      {problem ? <div role="alert">{problem}</div> :
        <div role="status">{size ? `${size} · ${visibility}` : 'Opening camera…'}</div>}
      <button type="button" onClick={() => box.current?.close()}>Close</button>
    </div>
  </dialog>;
}
