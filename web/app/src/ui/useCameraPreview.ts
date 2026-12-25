import { useEffect, useRef, useState } from 'react';
import { BACKGROUND_OFF, processCamera, type CameraBackground } from '../rtc/cameraBackground';
import { explainMediaError, openTrack } from '../rtc/media';

export interface PreviewSource {
  track?: MediaStreamTrack;
  deviceId?: string;
  /** Undefined outside a call, null when the table camera is off. */
  liveCamera?: MediaStreamTrack | null;
  background?: CameraBackground;
}

/** A private clone, suspended while the call is applying the new effect. */
export function useCameraPreview(
  { track, deviceId, liveCamera, background = BACKGROUND_OFF }: PreviewSource,
  draft: CameraBackground | undefined,
) {
  const video = useRef<HTMLVideoElement>(null);
  const [size, setSize] = useState('');
  const [problem, setProblem] = useState('');
  const [ready, setReady] = useState<CameraBackground>();

  // Viewing the applied setting needs only a clone of the outgoing track.
  // A changed draft or a muted camera must use a private source instead.
  const matches = draft?.mode === background.mode &&
    (!('image' in draft) || draft.image === ('image' in background ? background.image : undefined));
  const shared = matches && liveCamera ? liveCamera : undefined;

  useEffect(() => {
    const output = video.current!;
    setSize('');
    setReady(undefined);
    setProblem('');
    if (!draft) return;
    const abort = new AbortController();
    const { signal } = abort;
    output.addEventListener('resize', () => {
      if (output.videoWidth) setSize(`${output.videoWidth} × ${output.videoHeight}`);
    }, { signal });
    let source: MediaStreamTrack | undefined;
    let effect: Awaited<ReturnType<typeof processCamera>> | undefined;
    const fail = (message: string) => {
      if (signal.aborted) return;
      setProblem(message);
      setReady(undefined);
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
        setReady(choice);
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
  }, [shared, track, deviceId, draft]);

  return { video, size, problem, matches, ready: !!draft && ready === draft };
}
