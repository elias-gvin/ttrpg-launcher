import { useCallback, useRef, useState } from 'react';
import { BACKGROUND_OFF, processCamera, type CameraBackground } from '../rtc/cameraBackground';
import { openTrack } from '../rtc/media';
import type { Room } from '../rtc/room';

type ProcessedCamera = Awaited<ReturnType<typeof processCamera>>;

/** The stream carries the published track. A separate device track feeds the effect. */
export function useCallCamera(
  room: Room, stream: MediaStream, initial: boolean, saveData: boolean, failed: (message: string) => void,
) {
  const raw = useRef(stream.getVideoTracks()[0] as MediaStreamTrack | undefined);
  const processing = useRef<ProcessedCamera>(undefined);
  const closed = useRef(false);
  const suspended = useRef(saveData);
  const enabled = useRef(initial);
  const pending = useRef<{ abort: AbortController; starting: boolean }>(undefined);
  const serial = useRef<Promise<unknown>>(Promise.resolve());
  const publishing = useRef<{ done: Promise<void>; release: () => void }>(undefined);
  const joined = useRef<Promise<unknown>>(Promise.resolve());
  const current = useRef(BACKGROUND_OFF);
  const [background, setBackground] = useState(BACKGROUND_OFF);
  const reportFailure = useRef(failed);
  reportFailure.current = failed;

  const available = () => !closed.current && !suspended.current;

  function setEnabled(requested: boolean) {
    const on = requested && available();
    enabled.current = on;
    processing.current?.setEnabled(on);
    if (raw.current) raw.current.enabled = on;
    stream.getVideoTracks().forEach(t => { t.enabled = on; });
    return on;
  }

  const releaseTracks = useCallback(() => {
    pending.current?.abort.abort();
    publishing.current?.release();
    processing.current?.close();
    processing.current = undefined;
    raw.current?.stop();
    raw.current = undefined;
    enabled.current = false;
  }, []);

  const suspend = useCallback(async () => {
    suspended.current = true;
    releaseTracks();
    // A permission prompt can stay open, but only a swap already in the SDK
    // needs to finish before the room removes all of its video senders.
    await publishing.current?.done.catch(() => undefined);
  }, [releaseTracks]);

  const resume = useCallback(() => { suspended.current = false; }, []);

  function replace(options: {
    background?: CameraBackground;
    device?: { id?: string; start: boolean };
    blocked: () => boolean;
  }): Promise<boolean> {
    if (!available()) return Promise.resolve(false);
    pending.current?.abort.abort();
    const run = { abort: new AbortController(), starting: !!options.device?.start };
    pending.current = run;
    const signal = run.abort.signal;
    const cancelled = () => signal.aborted || !available() || options.blocked();
    // A replacement may touch multiple publish connections. Never overlap those swaps.
    const swap = serial.current.catch(() => undefined).then(async () => {
      if (cancelled()) return false;
      await joined.current;
      if (cancelled()) return false;
      const choice = options.background ?? current.current;
      if (!options.device && choice === current.current && stream.getVideoTracks()[0]?.readyState === 'live') return true;
      if (!options.device && !raw.current) {
        current.current = choice;
        setBackground(choice);
        return true;
      }
      let source: MediaStreamTrack | undefined;
      let next: ProcessedCamera | undefined;
      let installed = false;
      const releaseCandidate = () => {
        source?.stop();
        next?.close();
      };
      try {
        source = options.device ? await openTrack('video', options.device.id) : raw.current!.clone();
        if (cancelled()) return false;
        if (choice.mode !== 'off') {
          source.enabled = true;
          next = await processCamera(source, choice, signal, message => {
            if (next && processing.current === next) reportFailure.current(message);
          });
        }
        if (cancelled()) return false;
        const output = next?.track ?? source;
        // Hold the candidate muted until all senders have switched and local state is rechecked.
        output.enabled = false;
        const done = room.replaceTrack(stream.getVideoTracks()[0], output);
        publishing.current = { done, release: releaseCandidate };
        try { await done; }
        finally { publishing.current = undefined; }
        if (!available()) return false;
        processing.current?.close();
        raw.current?.stop();
        processing.current = next;
        raw.current = source;
        installed = true;
        current.current = choice;
        setBackground(choice);
        setEnabled(enabled.current);
        if (output.readyState === 'ended') {
          reportFailure.current('The camera stopped before it could switch. Check the camera device.');
          return false;
        }
        // The sender may already have switched when an Away or camera stop arrives.
        return !options.device?.start || !cancelled();
      } catch (error) {
        if (cancelled()) return false;
        throw error;
      } finally {
        if (!installed) releaseCandidate();
      }
    }).finally(() => {
      if (pending.current === run) pending.current = undefined;
    });
    serial.current = swap;
    return swap;
  }

  return {
    joined, raw: raw.current, background, replace, setEnabled, suspend, resume,
    cancelStart() { if (pending.current?.starting) pending.current.abort.abort(); },
    cancelPending() { pending.current?.abort.abort(); },
    close() {
      closed.current = true;
      releaseTracks();
    },
  };
}
