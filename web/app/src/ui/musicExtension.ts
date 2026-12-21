import { useEffect, useRef } from 'react';
import { features } from '../config';
import type { MusicMix } from '../rtc/music';
import type { Session } from '../state/session';

/** Only the extension's tab capture owns audio. A desktop observer can label an
 * already open input, but can neither open nor stop that input. */
interface MusicInput {
  id: string;
  name: string;
  readonly device?: { id: string; label: string };
  connect: (token: string, stream: MediaStream) => Promise<boolean>;
  check: (token: string) => boolean;
  track: (token: string, value: unknown) => boolean;
  disconnect: (token: string) => void;
}

declare global { interface Window { ttrpgMusic?: MusicInput } }

export function useMusicExtension(session: Session, game: string, label: string | undefined,
  start: (input: MediaStream) => Promise<MusicMix | undefined>, stop: () => Promise<void>) {
  const handlers = useRef({ start, stop, label });
  handlers.current = { start, stop, label };
  const period = session.startedAt;
  useEffect(() => {
    if (!features.musicExtension || !session.isGm || period === null) return;
    let live: { token: string; input: MediaStream; output?: MediaStream } | undefined;
    let timeout: ReturnType<typeof setTimeout>;
    const active = (token: string) => {
      if (session.startedAt !== period) return;
      if (live?.token === token && live.output === session.musicStream) return live.output;
      if (api.device?.id === token) return session.musicStream;
    };
    const api: MusicInput = {
      id: crypto.randomUUID(),
      name: game,
      get device() {
        const id = session.tracks?.id;
        const label = handlers.current.label;
        if (id && label && session.musicSource === 'device' && session.musicStream) return { id, label };
      },
      async connect(token, stream) {
        if (live?.output && live.output !== session.musicStream) api.disconnect(live.token);
        if (!token || live || session.startedAt !== period || stream.getTracks().length !== 1 ||
            stream.getAudioTracks()[0]?.readyState !== 'live') return false;
        live = { token, input: stream };
        try {
          const mix = await handlers.current.start(stream);
          if (!mix || live?.token !== token) return false;
          live.output = mix.output;
          return api.check(token);
        } finally {
          if (live?.token === token && !live.output) api.disconnect(token);
        }
      },
      check(token) {
        if (!active(token)) return false;
        // Only a verified capture document renews a tab share. The desktop
        // lease expires metadata alone, including after an extension unload.
        clearTimeout(timeout);
        timeout = setTimeout(() => api.disconnect(token), 20_000);
        return true;
      },
      track(token, value) {
        const output = active(token);
        if (!output || !session.tracks) return false;
        session.tracks.update(output, value);
        return true;
      },
      disconnect(token) {
        if (live?.token !== token) {
          api.track(token, null);
          return;
        }
        live.input.getTracks().forEach(t => t.stop());
        if (live.output && live.output === session.musicStream) void handlers.current.stop();
        live = undefined;
      },
    };
    window.ttrpgMusic = api;
    return () => {
      clearTimeout(timeout);
      if (live) api.disconnect(live.token);
      if (window.ttrpgMusic === api) delete window.ttrpgMusic;
    };
  }, [session, game, period]);
}
