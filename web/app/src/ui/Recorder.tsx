// The page behind a recording link (N2): for an OBS browser source.
//
// No join screen, no buttons, no chat, no camera or microphone of its own: it joins by
// itself and shows what the link chose. To the table it is a spectator through its own
// key (game.ts, REC); the GM's page marks it on the roster as a recorder, so nobody shows
// it or counts it, and every sending page gives it the recording quality.

import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import type { JoinLink, RecChoices } from '../protocol/link';
import type { Peer } from '../rtc/room';
import { Voices } from '../rtc/voices';
import { Session, type Phase } from '../state/session';
import { Stage } from './Stage';
import { useSession } from './Table';
import { enforceTheme } from './theme';
import { Tile } from './Tile';

/** After the GM ends a session, wait this long and join again, so OBS needs no reload next time. */
const REJOIN_MS = 5000;

export function Recorder({ link, id, rec }: { link: JoinLink; id: string; rec: RecChoices }) {
  const [round, setRound] = useState(0);
  const [stopped, setStopped] = useState<'denied' | 'removed' | null>(null);

  // A plain dark look whatever the device prefers: it suits a video (N2).
  useEffect(() => {
    enforceTheme('dark');
    return () => enforceTheme(undefined);
  }, []);

  if (stopped) {
    return (
      <div className="recorder" data-rec-left={stopped}>
        <p className="rec-note">This recording link does not work any more. Copy a new one from Game settings.</p>
      </div>
    );
  }
  return (
    <RecorderTable
      key={round}
      link={link}
      id={id}
      rec={rec}
      onEnded={() => setTimeout(() => setRound((n) => n + 1), REJOIN_MS)}
      onStopped={setStopped}
    />
  );
}

function RecorderTable(p: { link: JoinLink; id: string; rec: RecChoices; onEnded: () => void; onStopped: (why: 'denied' | 'removed') => void }) {
  const { link, id, rec } = p;
  const session = useMemo(
    () => new Session({
      room: link.room, password: link.password, id, name: 'Recording',
      gmId: link.gm, key: link.key, guest: link.guest, watch: true,
    }),
    // One session for the life of this round.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  useSession(session);
  const [, bump] = useState(0);

  useEffect(() => {
    // No camera or microphone: an empty stream, announced like a spectator's.
    void session.room.join(new MediaStream(), { mic: false, cam: false }).catch(() => undefined);
    return () => void session.room.leave();
  }, [session]);

  const phase: Phase = session.phase;
  useEffect(() => {
    if (phase === 'ended') p.onEnded();
    else if (phase === 'denied' || phase === 'removed') p.onStopped(phase);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  // The speaking outline, as players see it.
  const voices = useMemo(() => new Voices(), []);
  useEffect(() => {
    voices.onChange = () => bump((n) => n + 1);
    return () => voices.close();
  }, [voices]);

  const peers = session.visible().sort((a, b) =>
    a.id === session.gmId ? -1 : b.id === session.gmId ? 1 : a.name.localeCompare(b.name));
  const shown = rec.show === 'person' ? peers.filter((x) => x.id === rec.who) : peers;
  useEffect(() => {
    const tracks = new Map<string, MediaStreamTrack>();
    if (rec.show !== 'sound' && rec.show !== 'screen') {
      for (const x of shown) {
        const t = x.mic ? x.stream.getAudioTracks()[0] : undefined;
        if (t) tracks.set(x.id, t);
      }
    }
    voices.sync(tracks);
  });

  const share = session.screenStream;
  const tile = (x: Peer): ReactElement => (
    <Tile
      key={x.id}
      id={x.id}
      name={x.name}
      avatar={x.avatar}
      stream={x.stream}
      mic={x.mic}
      cam={x.cam}
      link={x.link}
      big={session.bigAvatars}
      speaking={voices.speaking.has(x.id)}
      volume={rec.sound ? 1 : 0}
    />
  );

  let view: ReactElement | null = null;
  // Sound of streams that are not on the screen in this choice.
  let extra: { key: string; stream: MediaStream }[] = [];
  if (rec.show === 'all') {
    view = <Stage share={share} shareName={session.gmName} shareMuted={!rec.sound} layout="auto" tiles={shown.map(tile)} />;
  } else if (rec.show === 'faces' || rec.show === 'person') {
    view = <Stage share={null} shareName="" shareMuted layout="grid" tiles={shown.map(tile)} />;
    if (rec.show === 'faces' && share) extra = [{ key: 'screen', stream: share }];
  } else if (rec.show === 'screen') {
    if (share) view = <Stage share={share} shareName={session.gmName} shareMuted={!rec.sound} layout="side" tiles={[]} />;
    extra = peers.map((x) => ({ key: x.id, stream: x.stream }));
  } else {
    extra = [...peers.map((x) => ({ key: x.id, stream: x.stream })), ...(share ? [{ key: 'screen', stream: share }] : [])];
  }

  return (
    <div
      className="recorder"
      data-rec={rec.show}
      data-names={rec.names ? '1' : '0'}
      data-phase={phase}
      data-status={session.room.status}
      data-peers={shown.length}
    >
      {phase === 'in' ? view : <p className="rec-note">Recording link · waiting for the session</p>}
      {phase === 'in' && rec.sound && extra.map((s) => <Sound key={s.key} stream={s.stream} />)}
    </div>
  );
}

/** Plays a stream's sound without showing it. */
function Sound({ stream }: { stream: MediaStream }) {
  const el = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    const a = el.current;
    if (!a) return;
    if (a.srcObject !== stream) a.srcObject = stream;
    void a.play().catch(() => undefined);
  }, [stream]);
  return <audio ref={el} autoPlay data-rec-sound />;
}
