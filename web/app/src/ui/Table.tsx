import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { buildLink, type JoinLink } from '../protocol/link';
import { playBell, wakeBell } from '../rtc/bell';
import { listDevices, MicGate, openTrack, type Devices } from '../rtc/media';
import { Voices } from '../rtc/voices';
import { loadPrefs, saveIdentity, savePrefs } from '../state/prefs';
import type { ChatItem } from '../state/chat';
import { Session, type GmSide, type Phase } from '../state/session';
import { tighter } from '../rtc/quality';
import { MediaSettings } from './MediaSettings';
import { BoardSlot } from './BoardSlot';
import { Chat, ChatDeliveryNotice } from './Chat';
import { Files, PlayerFileSettings, unsavedOf, type FilesSize } from './Files';
import { AwayIcon, BellIcon, BoardIcon, CameraIcon, CameraOffIcon, ChatIcon, ChevronIcon, FilesIcon, LeaveIcon, MicIcon, MicOffIcon, NothingIcon, PowerIcon, SettingsIcon, ShareIcon, StopShareIcon } from './icons';
import type { JoinResult } from './JoinScreen';
import type { LayoutPref } from './layout';
import { MusicBar, MusicMenu, useGmMusic } from './Music';
import { Settings } from './Settings';
import { CaptureControls } from './CaptureControls';
import { Stage } from './Stage';
import { usePhoneLayout } from './phone';
import { useSpeaker } from './speaker';
import { applyTheme, baseFor, clampScale, enforceTheme, fontOf, ownBackground, type ThemePref } from './theme';
import { setLiveDevices, type LiveDevices } from './liveDevices';
import { Tile } from './Tile';

export type LeftReason = 'left' | 'declined' | 'denied' | 'removed' | 'ended';

interface Props {
  link: JoinLink;
  id: string;
  joined: JoinResult;
  onLeft: (reason: LeftReason) => void;
  /** Present on the GM's page. */
  gm?: GmSide;
  /** The GM's page puts its Table / Game settings switch here. */
  topSlot?: ReactNode;
  onFileSettings?: () => void;
  /** Lets the GM's Game settings page see who is at the table. */
  onSession?: (s: Session | null) => void;
  start?: boolean;
  lastSeen?: number;
  /** GM only: continue the timer of a session that ran before a reload. */
  startedAt?: number;
  /** GM only: the chat of that session so far. */
  history?: ChatItem[];
  /** GM only: whether the session picked up after a reload writes its log (N3). */
  saveLog?: boolean;
  /** GM only: the board was shown before a reload of this page (N10). */
  board?: boolean;
  /**
   * GM only: what was playing or shown when this page was last closed or reloaded. Music
   * from an input starts again by itself; a screen share and music from a tab need the
   * browser to ask again, so the GM is told and offered the button (2026-12-19).
   */
  stopped?: { music?: 'device' | 'tab'; sharing?: boolean };
  /** GM only: the name or picture was changed in the settings panel; it is saved with the game. */
  onProfile?: (name: string, avatar: string | undefined) => void;
}

type PanelName = 'chat' | 'settings' | 'files';
/** Which side panel was open last, per browser. */
function savedPanel(): PanelName | null {
  const v = localStorage.getItem('table.panel');
  if (v === 'chat' || v === 'settings' || v === 'files') return v;
  if (v === 'none') return null;
  // Before the settings panel existed, only "chat closed" was remembered.
  return localStorage.getItem('table.chat') === 'closed' ? null : 'chat';
}

/** Re-render whenever the session reports a change. */
export function useSession(session: Session | null): number {
  const store = useMemo(() => {
    let version = 0;
    return {
      subscribe: (notify: () => void) => session?.subscribe(() => { version++; notify(); }) ?? (() => undefined),
      get: () => version,
    };
  }, [session]);
  return useSyncExternalStore(store.subscribe, store.get);
}

export function Table({ link, id, joined, onLeft, gm, topSlot, onFileSettings, onSession, start, lastSeen, startedAt, history, saveLog, board, stopped, onProfile }: Props) {
  const session = useMemo(
    () => new Session({
      room: link.room, password: joined.password, id, name: joined.name, avatar: joined.avatar,
      gmId: link.gm, key: link.key, pin: link.pin, proof: link.proof, seatSecret: link.seatSecret,
      saveData: joined.saveData, receive: tighter(link.receive, loadPrefs().receiveLimit),
      sendLimit: loadPrefs().sendLimit, guest: link.guest, watch: link.role === 'watch', gm, start, lastSeen, startedAt, history, saveLog, board, fake: link.fake,
    }),
    // One session object for the life of this screen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  useSession(session);
  const room = session.room;
  const draftRecovery = useRef('');
  const moved = room.seatStatus === 'moved';
  const watch = link.role === 'watch';
  const [micOn, setMicOn] = useState(joined.micOn);
  const [switchingData, setSwitchingData] = useState(false);
  const [showPeople, setShowPeople] = useState(false);
  const [camOn, setCamOn] = useState(joined.camOn);
  const [error, setError] = useState<string>();
  const [volumes, setVolumes] = useState(() => loadPrefs().volumes);
  const [devices, setDevices] = useState<Devices>({ cameras: [], mics: [], speakers: [] });
  const [open, setOpen] = useState<'mic' | 'cam' | 'end' | 'away' | 'show' | 'music' | null>(null);
  const [copied, setCopied] = useState(false);
  const [, bump] = useState(0);
  // On a phone a panel covers the whole table (N13), so a player there starts at the table.
  const phone = usePhoneLayout() && !gm;
  const [panel, setPanel] = useState<PanelName | null>(() => phone ? null : savedPanel());
  const [chatSeen, setChatSeen] = useState(0);
  const [speakerId, setSpeakerId] = useState(joined.speakerId);
  const [layout, setLayout] = useState<LayoutPref>(() => loadPrefs().layout ?? 'auto');
  const [theme, setTheme] = useState<ThemePref>(() => loadPrefs().theme ?? 'system');
  const [scale, setScale] = useState(() => clampScale(loadPrefs().scale ?? 1));
  const [cleanup, setCleanup] = useState(() => loadPrefs().cleanup !== false);
  const [gate, setGate] = useState(() => loadPrefs().gate);
  const stream = joined.stream;
  // ☕ Away (N5): mic and camera off, the table dimmed and silent except the bell.
  // `beforeAway` is what "I'm back" gives back.
  const [away, setAwayState] = useState(false);
  const beforeAway = useRef({ mic: joined.micOn, cam: joined.camOn });
  /** The GM turned this page's microphone off (N5): a short note until dismissed or the mic is on again. */
  const [gmMuted, setGmMuted] = useState(false);
  /** GM: just back from Away, so the app offers to call everyone back (N5). */
  const [offerCallBack, setOfferCallBack] = useState(false);
  /**
   * The GM's bell rang (review of N5): a banner that says so, until clicked or until the
   * person comes back from Away. Shown on every ring, because the sound may not play: a page
   * reloaded and not clicked since may not make sound at all. A click on it lets the sound
   * engine start, so the next ring is heard.
   */
  const [bellBanner, setBellBanner] = useState<'all' | 'you' | null>(null);

  // The microphone as the device gives it: what the level bar and the speaking outline
  // listen to. Without a sensitivity threshold this is also the track that is sent. With
  // one, the gate's track is sent, and this is the gate's own feed.
  const rawMic = useRef<MediaStreamTrack | undefined>(stream.getAudioTracks()[0]);
  const gateRef = useRef<MicGate | null>(null);
  /** True once the gate's track is the one being sent. */
  const gateLive = useRef(false);
  const micOnRef = useRef(joined.micOn);

  /** Turn the sensitivity threshold on (a level), change it, or off (undefined). */
  const applyGate = async (level: number | undefined) => {
    const had = gateRef.current;
    if (level === undefined) {
      if (!had) return;
      gateRef.current = null;
      if (gateLive.current) {
        gateLive.current = false;
        // Back to the plain microphone. The gate's feed dies with the gate, so send a clone of it.
        const plain = had.feed.clone();
        plain.enabled = micOnRef.current;
        await room.replaceTrack(had.track, plain);
        rawMic.current = plain;
      }
      had.close();
      bump((n) => n + 1);
      return;
    }
    if (had) return had.setThreshold(level);
    const sent = rawMic.current;
    if (!sent) return;
    // The gate listens to its own clone: the SDK stops the track that was sent before
    // when another takes its place, and the microphone must stay open.
    const feed = sent.clone();
    feed.enabled = true;
    let g: MicGate;
    try {
      g = await MicGate.create(feed, level);
    } catch (err) {
      feed.stop();
      throw err;
    }
    if (gateRef.current || rawMic.current !== sent) return g.close();
    gateRef.current = g;
    const swap = async () => {
      const now = rawMic.current;
      if (gateRef.current !== g || gateLive.current || !now) return;
      gateLive.current = true;
      g.track.enabled = micOnRef.current;
      g.feed.enabled = micOnRef.current;
      rawMic.current = g.feed;
      await room.replaceTrack(now, g.track);
      bump((n) => n + 1);
    };
    if (g.running) return swap();
    // A freshly reloaded page: the browser holds the sound engine back until a click.
    // Until then the plain microphone keeps going out, so nobody goes silent.
    const onClick = async () => {
      if (gateRef.current !== g) return window.removeEventListener('pointerdown', onClick);
      if (await g.resume()) {
        window.removeEventListener('pointerdown', onClick);
        await swap();
      }
    };
    window.addEventListener('pointerdown', onClick);
  };

  useEffect(() => {
    let alive = true;
    onSession?.(session);
    room.join(stream, { mic: joined.micOn, cam: joined.camOn }).then(() => {
      if (alive && gate !== undefined) void applyGate(gate).catch(() => undefined);
    }).catch((err: unknown) => {
      if (alive) setError((err as Error)?.message || 'Could not connect to the room.');
    });
    const refresh = () => { if (!watch) void listDevices().then((d) => alive && setDevices(d)); };
    refresh();
    navigator.mediaDevices.addEventListener('devicechange', refresh);
    return () => {
      alive = false;
      navigator.mediaDevices.removeEventListener('devicechange', refresh);
      onSession?.(null);
      session.dispose();
      void room.leave();
      stream.getTracks().forEach((t) => t.stop());
      rawMic.current?.stop();
      gateRef.current?.close();
      enforceTheme(undefined);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!moved) return;
    stream.getTracks().forEach(t => t.stop());
    rawMic.current?.stop();
    gateRef.current?.close();
    gateRef.current = null;
    session.dispose();
  }, [moved, session, stream]);

  // Who is speaking: measured here, from the sound this page receives.
  const voices = useMemo(() => new Voices(), []);
  useEffect(() => {
    voices.onChange = () => bump((n) => n + 1);
    return () => voices.close();
  }, [voices]);

  // The GM set one theme for everyone at this table.
  const enforced = session.enforcedTheme;
  const custom = session.customTheme;
  const customKey = custom ? `${custom.accent}${custom.tint}` : '';
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => enforceTheme(enforced, custom), [enforced, customKey]);
  const [accent, setAccent] = useState(() => loadPrefs().accent);
  // The person's own background, kept per base, and font (2026-12-19).
  const [background, setBackground] = useState(() => loadPrefs().background);
  const [font, setFont] = useState(() => fontOf(loadPrefs().font));

  // The GM said no, removed this page, or ended the session.
  const phase: Phase = session.phase;
  useEffect(() => {
    if (phase === 'declined' || phase === 'denied' || phase === 'removed' || phase === 'ended') {
      stream.getTracks().forEach((t) => t.stop());
      onLeft(phase);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [open]);

  const hasMic = stream.getAudioTracks().length > 0;
  const hasCam = stream.getVideoTracks().length > 0;

  /** Turn the microphone and camera on or off, and tell everyone (with the away state). */
  const applyMedia = (next: { mic: boolean; cam: boolean }, isAway: boolean, save: boolean) => {
    stream.getAudioTracks().forEach((t) => (t.enabled = next.mic));
    stream.getVideoTracks().forEach((t) => (t.enabled = next.cam));
    if (rawMic.current) rawMic.current.enabled = next.mic;
    micOnRef.current = next.mic;
    setMicOn(next.mic);
    setCamOn(next.cam);
    // Going away and coming back is not a choice of devices: a reload while away comes back
    // with the mic and camera as they were before.
    if (save) savePrefs({ micOn: next.mic, camOn: next.cam });
    room.setMedia({ mic: next.mic && hasMic, cam: next.cam && hasCam, away: isAway });
  };

  const switchBandwidth = useCallback(async (next: boolean) => {
    setSwitchingData(true);
    try { await session.dataMode(next); }
    catch { setError('Could not update all media connections. Rejoin to apply the change.'); }
    finally { setSwitchingData(false); }
  }, [session]);

  // Don't leave the table in a mode the desktop layout can't turn off. Keep the
  // saved phone preference and never restart a camera on resize.
  useEffect(() => {
    if (!phone && session.saveData && !switchingData) void switchBandwidth(false);
  }, [phone, session, switchingData, switchBandwidth]);

  const changeData = () => {
    const next = !session.saveData;
    setOpen(null);
    if (next) {
      beforeAway.current.cam = false;
      applyMedia({ mic: micOn, cam: false }, away, false);
    }
    savePrefs({ saveData: next, camOn: false });
    void switchBandwidth(next);
  };

  const enableCamera = async () => {
    if (session.saveData || away || switchingData) return;
    try {
      const track = await openTrack('video', loadPrefs().camId);
      if (session.saveData) { track.stop(); return; }
      await room.replaceTrack(undefined, track);
      setCamOn(true);
      room.setMedia({ mic: micOn && hasMic, cam: true });
    } catch { setError('Could not start the camera. Check camera access.'); }
  };

  const toggle = (kind: 'mic' | 'cam') => {
    const next = { mic: kind === 'mic' ? !micOn : micOn, cam: kind === 'cam' ? !camOn : camOn };
    if (next.mic) setGmMuted(false);
    if (next.cam) setGmStoppedCamera(false);
    applyMedia(next, false, true);
  };

  const goAway = (on: boolean) => {
    setOpen(null);
    if (on === away) return;
    if (on) {
      beforeAway.current = { mic: micOn, cam: camOn };
      applyMedia({ mic: false, cam: false }, true, false);
      setOfferCallBack(false);
    } else {
      applyMedia(beforeAway.current, false, false);
      if (beforeAway.current.mic) setGmMuted(false);
      setBellBanner(null);
      // The GM is back from a break: offer the bell in one click (V1-SCOPE v1.1).
      if (session.isGm) setOfferCallBack(true);
    }
    setAwayState(on);
  };

  // The GM's bell rang for this page (N5): play it, also while away. Every ring after this
  // screen was made counts once.
  const rang = useRef(session.rang);
  useEffect(() => {
    if (session.rang === rang.current) return;
    rang.current = session.rang;
    void playBell(speakerId);
    // The GM's own page rang because the GM rang: no banner there.
    if (!session.isGm) setBellBanner(session.rangAll ? 'all' : 'you');
  });

  // The GM can only turn tracks off. One update handles simultaneous commands.
  const mutes = useRef(session.mutedByGm);
  const cameraStops = useRef(session.cameraStoppedByGm);
  const [gmStoppedCamera, setGmStoppedCamera] = useState(false);
  useEffect(() => {
    const mute = session.mutedByGm !== mutes.current;
    const stop = session.cameraStoppedByGm !== cameraStops.current;
    if (!mute && !stop) return;
    mutes.current = session.mutedByGm;
    cameraStops.current = session.cameraStoppedByGm;
    if (mute) setGmMuted(true);
    if (stop) setGmStoppedCamera(true);
    if (away) {
      if (mute) beforeAway.current.mic = false;
      if (stop) beforeAway.current.cam = false;
    } else applyMedia({mic: !mute && micOn, cam: !stop && camOn}, false, false);
  });

  /** Open a microphone and put it where the old one was. */
  const useMic = async (deviceId: string | undefined, clean: boolean) => {
    const track = await openTrack('audio', deviceId, clean);
    track.enabled = micOnRef.current;
    const gateNow = gateRef.current;
    if (gateNow && gateLive.current) {
      // The gate's track stays the one that is sent; only what it listens to changes.
      gateNow.setSource(track);
    } else {
      await room.replaceTrack(rawMic.current, track);
      if (gateNow) {
        // The gate is waiting for a click before it takes over: let it listen to the new microphone.
        const feed = track.clone();
        feed.enabled = true;
        gateNow.setSource(feed);
      }
    }
    rawMic.current = track;
  };

  const switchDevice = async (kind: 'mic' | 'cam', deviceId: string) => {
    setOpen(null);
    if (kind === 'cam' && session.saveData) return;
    try {
      if (kind === 'mic') {
        await useMic(deviceId, cleanup);
      } else {
        const track = await openTrack('video', deviceId);
        if (session.saveData) { track.stop(); return; }
        track.enabled = camOn;
        await room.replaceTrack(stream.getVideoTracks()[0], track);
      }
      savePrefs(kind === 'mic' ? { micId: deviceId } : { camId: deviceId });
      bump((n) => n + 1);
    } catch (err) {
      setError(`Could not switch the ${kind === 'mic' ? 'microphone' : 'camera'}: ${(err as Error).message}`);
    }
  };

  const changeCleanup = async (on: boolean) => {
    setCleanup(on);
    savePrefs({ cleanup: on });
    try {
      // The browser applies these when the microphone is opened, so open it again.
      await useMic(rawMic.current?.getSettings().deviceId, on);
      bump((n) => n + 1);
    } catch (err) {
      setError(`Could not reopen the microphone: ${(err as Error)?.message || String(err)}`);
    }
  };

  const changeGate = (level: number | undefined) => {
    setGate(level);
    savePrefs({ gate: level });
    void applyGate(level).catch((err: unknown) => setError(`Could not set the microphone sensitivity: ${(err as Error)?.message || String(err)}`));
  };

  const changeProfile = (name: string, avatar: string | undefined) => {
    // The GM's name and picture live with the game; a player's with their link or browser.
    if (onProfile) onProfile(name, avatar);
    else {
      session.setProfile(name, avatar);
      saveIdentity(link, name, avatar);
    }
  };

  const setVolume = (peerId: string, v: number) => {
    const next = { ...volumes, [peerId]: v };
    setVolumes(next);
    savePrefs({ volumes: next });
  };

  const copyInvite = async () => {
    const url = buildLink(location.href, { room: link.room, password: joined.password, game: link.game });
    await navigator.clipboard.writeText(url).catch(() => undefined);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const leave = () => {
    void room.leave();
    stream.getTracks().forEach((t) => t.stop());
    onLeft('left');
  };

  const peers = session.visible().sort((a, b) =>
    a.id === session.gmId ? -1 : b.id === session.gmId ? 1 : a.name.localeCompare(b.name));
  // After every render: listen to exactly the people shown, and to this page's own microphone.
  useEffect(() => {
    const tracks = new Map<string, MediaStreamTrack>();
    // Own outline: what the others actually receive. With a threshold set by hand that is
    // the sound after the threshold, not the microphone itself (GM, 2026-12-18).
    const sent = gateLive.current && gateRef.current ? gateRef.current.track : rawMic.current;
    if (!watch && micOn && sent) tracks.set(id, sent);
    for (const p of peers) {
      const t = p.mic ? p.stream.getAudioTracks()[0] : undefined;
      if (t) tracks.set(p.id, t);
    }
    voices.sync(tracks);
    session.speech(voices.speaking);
  });
  const currentMic = rawMic.current?.getSettings().deviceId;
  const camTrack = stream.getVideoTracks()[0];
  const currentCam = camTrack?.getSettings().deviceId;
  // The device settings and the ways to change them: for the settings panel here, and for
  // the GM's Game settings sheet, which shows the same rows (ui/liveDevices.ts).
  const deviceSide: LiveDevices = {
    devices,
    micId: currentMic,
    camId: currentCam,
    hasMic,
    hasCam,
    onDevice: (kind, deviceId) => void switchDevice(kind, deviceId),
    micTrack: rawMic.current,
    camTrack,
    micOn,
    cleanup,
    onCleanup: (on) => void changeCleanup(on),
    gate,
    onGate: changeGate,
    speakerId,
    onSpeaker: (deviceId) => { setSpeakerId(deviceId); savePrefs({ speakerId: deviceId }); },
    layout,
    onLayout: (l) => { setLayout(l); savePrefs({ layout: l }); },
    theme,
    onTheme: (t) => { setTheme(t); savePrefs({ theme: t }); applyTheme(); },
    scale,
    onScale: (v) => { const next = clampScale(v); setScale(next); savePrefs({ scale: next }); applyTheme(); },
    accent,
    onAccent: (a) => { setAccent(a); savePrefs({ accent: a }); applyTheme(); },
    background: ownBackground(background, baseFor(theme)),
    onBackground: (v) => { const next = { ...loadPrefs().background, [baseFor(theme)]: v }; setBackground(next); savePrefs({ background: next }); applyTheme(); },
    font,
    onFont: (f) => { setFont(f); savePrefs({ font: f === 'default' ? undefined : f }); applyTheme(); },
    // Under the GM's theme only the font is the person's to put back (the rows of the others are greyed).
    onResetLook: () => {
      setFont('default');
      if (enforced) savePrefs({ font: undefined });
      else { setAccent(undefined); setBackground(undefined); savePrefs({ font: undefined, accent: undefined, background: undefined }); }
      applyTheme();
    },
  };
  const isGmTable = session.isGm;
  useEffect(() => {
    if (isGmTable) setLiveDevices(deviceSide);
  });
  useEffect(() => () => { if (isGmTable) setLiveDevices(null); }, [isGmTable]);
  const watchers = session.watchers();
  const connected = room.status === 'connected';

  const checking = session.checking || (connected && phase === 'waiting' && session.gmPresent && !link.guest && !watch);
  const active = phase === 'in' && !checking && session.startedAt !== null;
  const idle = phase === 'in' && !checking && !active;
  const resuming = active && session.startedAt === startedAt;
  const hasChat = phase !== 'free';
  const chatCount = session.chatView().length;
  const chatOpen = hasChat && panel === 'chat';
  useEffect(() => {
    if (chatOpen) setChatSeen(chatCount);
  }, [chatOpen, chatCount]);
  const unread = chatOpen ? 0 : Math.max(0, chatCount - chatSeen);
  // 📁 Files in two sizes (the GM, 2026-12-19): over the middle of the table, or in the side
  // panel. The person's choice is kept per device; while a screen or the board is shown they
  // open at the side, so what the table looks at is not covered without being asked.
  const [filesWide, setFilesWide] = useState(() => (loadPrefs().filesSize ?? 'wide') === 'wide');
  const showing = active && (!!session.screenStream || session.boardOn);
  const wasShowing = useRef(showing);
  useEffect(() => {
    // Something starts being shown (the GM opened a board file, a screen share began): the files step aside for it.
    if (showing && !wasShowing.current) setFilesWide(false);
    wasShowing.current = showing;
  }, [showing]);
  const keepFiles = session.hasFiles;
  const filesOpen = panel === 'files' && keepFiles;
  const wideFiles = filesOpen && filesWide && !phone;
  // One element holds the files, moved between the middle and the side panel, so a size
  // switch keeps the open note, its undo steps and its saving as they are (as the board does in Stage).
  const [filesHome] = useState(() => {
    const d = document.createElement('div');
    d.className = 'files-home';
    return d;
  });
  const holdFiles = useCallback((el: HTMLDivElement | null) => {
    if (el && filesHome.parentNode !== el) el.appendChild(filesHome);
  }, [filesHome]);
  const filesSize = (s: FilesSize) => {
    setFilesWide(s === 'wide');
    savePrefs({ filesSize: s });
  };
  // A note whose save failed: a red dot on the 📁 icon, seen even with the files closed (the GM: failures louder).
  const unsaved = unsavedOf(session);
  const filesTrouble = useSyncExternalStore(useCallback((fn: () => void) => unsaved.subscribe(fn), [unsaved]), () => unsaved.anyTroubled);

  const [seenCopies, seen] = useState(0);
  useEffect(() => { if (filesOpen) seen(session.filesRevision); }, [filesOpen, session.filesRevision]);
  const filesAlert = filesTrouble ? 'A note is NOT saved' : session.personal?.error || session.copies?.error || session.sync?.error || session.historyWarning;
  const filesHint = filesAlert || (session.waitingForStorage && !session.filesReachable ? 'Choose storage to receive a file'
    : session.copies?.paused.length ? 'A file is waiting for download'
    : seenCopies < session.filesRevision ? 'New file received' : '');
  const filesLabel = (filesOpen ? 'Hide the files' : 'Files and notes') + (filesHint ? ' · ' + filesHint : '');

  // One panel at a time; clicking the lit icon closes it (UI.md §2c).
  const [showStorage, setShowStorage] = useState(false);
  const togglePanel = (name: PanelName, storage = false) => {
    setShowStorage(storage);
    const next = panel === name ? null : name;
    localStorage.setItem('table.panel', next ?? 'none');
    if (next === 'files') setFilesWide((loadPrefs().filesSize ?? 'wide') === 'wide' && !showing);
    setPanel(next);
  };
  // On a phone an open panel covers the table (N13). The table behind it is then inert, so
  // a screen reader or Tab cannot wander into what is hidden, and Esc goes back to it.
  const phonePanel = phone && panel && (panel !== 'chat' || chatOpen) && (panel !== 'files' || keepFiles) ? panel : null;
  useEffect(() => {
    if (!phonePanel) return;
    const onKey = (e: KeyboardEvent) => {
      // A picture shown over the panel closes first (its own Esc).
      if (e.key !== 'Escape' || document.querySelector('.overlay')) return;
      localStorage.setItem('table.panel', 'none');
      setPanel(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phonePanel]);
  const share = active ? session.screenStream : null;
  // The GM away with a screen share running (review of N5): the picture stays (the table
  // keeps its map or handout), but the share's sound (a tab's music, a video) is paused
  // until the GM is back, as everything else of the GM is. Also for a share started while away.
  useEffect(() => {
    if (!session.isGm || !share) return;
    for (const t of share.getAudioTracks()) t.enabled = !away;
  }, [away, share, session.isGm]);
  // Music (N12): on the GM's page the source and the level sent; everyone gets the bar.
  const gmMusic = useGmMusic(session, away, link.fake);
  // Back after the page closed (2026-12-19): music from an input again by itself; a share or tab music, one line with the button.
  const [lostShare, setLostShare] = useState(!!stopped?.sharing);
  const [showRecovery, setShowRecovery] = useState(true);
  const [lostTabMusic, setLostTabMusic] = useState(stopped?.music === 'tab');
  const musicTried = useRef(false);
  useEffect(() => {
    if (!resuming || !session.isGm || musicTried.current || stopped?.music !== 'device' || room.status !== 'connected') return;
    musicTried.current = true;
    const deviceId = loadPrefs().musicId;
    if (deviceId) void gmMusic.start({ kind: 'device', deviceId });
    else setLostTabMusic(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room.status, resuming]);
  useEffect(() => { if (session.screenOn) setLostShare(false); }, [session.screenOn]);
  useEffect(() => { if (session.musicOn) setLostTabMusic(false); }, [session.musicOn]);
  const candidates = peers.map(p => p.id);
  if (!watch) candidates.push(id);
  const bigId = useSpeaker(layout === 'speaker', candidates, voices.speaking, session.gmId === id ? undefined : session.gmId);

  // The icon rail: beside the panels on a wide screen, in the bottom bar on a phone (N13).
  const rail = (
    <nav className="rail">
      {hasChat && (
        <button className={'rail-btn' + (chatOpen ? ' on' : '')} data-act="chat-toggle" aria-pressed={chatOpen} title={chatOpen ? 'Hide the chat' : 'Show the chat'} aria-label={(chatOpen ? 'Hide the chat' : 'Show the chat') + (unread > 0 ? `, ${unread} unread` : '')} onClick={() => togglePanel('chat')}>
          <ChatIcon />{unread > 0 && <span className="badge" data-unread={unread}>{unread > 99 ? '99+' : unread}</span>}
        </button>
      )}
      {keepFiles && (
        <button className={'rail-btn' + (filesOpen ? ' on' : '')} data-act="files-toggle" aria-pressed={filesOpen} title={filesLabel} aria-label={filesLabel} onClick={() => togglePanel('files')}>
          <FilesIcon />{filesHint && <span className={filesAlert ? 'badge bad' : 'badge'} data-files-trouble={filesAlert ? '1' : undefined} title={filesHint}>{filesAlert ? '!' : '↓'}</span>}
        </button>
      )}
      <span className="grow" />
      <button className={'rail-btn' + (panel === 'settings' ? ' on' : '')} data-act="settings-toggle" aria-pressed={panel === 'settings'} title={panel === 'settings' ? 'Hide my settings' : 'My settings'} aria-label={panel === 'settings' ? 'Hide my settings' : 'My settings'} onClick={() => togglePanel('settings')}><SettingsIcon /></button>
    </nav>
  );

  const showName = session.screenOn
    ? 'Your screen is shared with the players. Click to change what they see'
    : session.boardOn
      ? 'The players see the board. Click to change what they see'
      : 'Show the players the board or a screen';

  let hint: string | null = null;
  if (room.status === 'connecting' && !error) hint = 'Connecting…';
  else if (connected && phase !== 'waiting' && !session.checking && peers.length === 0) hint = 'Nobody else is here yet.';

  const compact = phone && session.saveData && !showPeople;
  const recent = compact && !session.boardOn && !share ? session.chatView().slice(-4).filter(it =>
    !it.boundary && !it.to && !it.spectators && !it.error && (it.text || it.roll)) : [];
  const speakers = [ ...(!watch && voices.speaking.has(id) ? ['You'] : []),
    ...peers.filter(p => voices.speaking.has(p.id)).map(p => p.name) ].join(', ');
  const tiles = [
          ...(watch ? [] : [<Tile key={id} id={id} name={session.selfName} avatar={session.selfAvatar} avatarLarge={session.selfAvatarLarge} stream={stream} mic={micOn && hasMic} cam={camOn && hasCam} speaking={voices.speaking.has(id)} big={session.bigAvatars} away={away} me />]),
          ...peers.map((p) => (
            <Tile
              key={p.id}
              id={p.id}
              name={p.name}
              avatar={p.avatar}
              avatarLarge={session.bigPictureOf(p.id)}
              onWantLarge={session.saveData ? undefined : () => session.wantBigPicture(p.id)}
              featured={(layout === 'speaker' && p.id === bigId) || (layout !== 'speaker' && peers.length === 1 && !share && !session.boardOn)}
              onBig={session.saveData ? undefined : (big) => session.drawnBig(p.id, big)}
              stream={p.stream}
              mic={p.mic}
              away={p.away}
              muted={away}
              big={session.bigAvatars}
              cam={!session.saveData && p.cam}
              link={p.link}
              speaking={voices.speaking.has(p.id)}
              volume={volumes[p.id] ?? 1}
              onVolume={(v) => setVolume(p.id, v)}
              speakerId={speakerId}
              onRemove={session.isGm ? () => session.remove(p.id) : undefined}
              onStopCamera={session.isGm ? () => session.stopCamera(p.id) : undefined}
              onMute={session.isGm ? () => session.mute(p.id) : undefined}
              onRing={session.isGm && p.away ? () => session.ring(p.id) : undefined}
            />
          )),
        ];
  if (room.seatStatus) {
    const busy = room.seatStatus === 'switching';
    return <div className="center"><div className="card narrow" data-seat-status={room.seatStatus}>
      <h1>{moved ? 'You switched to another device' : 'This seat is already in use'}</h1>
      {moved ? <>
        <p>This device has left the table.</p>
        {draftRecovery.current && <label>Unsent draft<textarea readOnly value={draftRecovery.current} /></label>}
      </> : <>
        <p>{busy ? 'Contacting the other device…' : 'Switching here will disconnect the other device. If it is offline, wait a moment and retry.'}</p>
        <div className="row">
          <button className="primary" disabled={busy} onClick={() => void room.switchHere()}>Switch to this device</button>
          <button disabled={busy} onClick={() => void room.retrySeat()}>Retry</button>
          <button disabled={busy} onClick={leave}>Cancel</button>
        </div>
      </>}
    </div></div>;
  }
  return (
    <div className={'table' + (phone ? ' phone' : '')} data-status={room.status} data-phase={phase} data-session={checking ? 'checking' : active ? 'active' : idle ? 'idle' : undefined} data-peers={peers.length} data-away={away ? '1' : undefined} data-rang={session.rang}>
      <header className="topbar">
        <span className="game">{link.game ?? 'TTRPG.Ninja'}</span>
        {watchers > 0 && <details className="spectator-list" data-spectators={watchers}>
          <summary className="small" aria-label={`Show ${watchers} spectators`}>👁 {watchers}<span className="wide-only"> {watchers === 1 ? 'spectator' : 'spectators'}</span></summary>
          <div className="popover down"><b>Spectators</b>{session.spectators().map(p => <div key={p.id}>{p.name}</div>)}</div>
        </details>}
        {/* Reset local monitoring on each new GM source, including tab-to-tab switches. */}
        {active && (!session.saveData || session.allowMusic) && (
          <MusicBar key={session.isGm ? session.musicStream?.id : undefined}
            session={session} music={session.isGm ? gmMusic : undefined} away={away} speakerId={speakerId} />
        )}
        <span className="grow" />
        {phone && !!link.gm && <button className="data-button" data-act="save-data" aria-pressed={session.saveData}
          disabled={switchingData} onClick={changeData} title="Keep voices, chat and the board. Pause cameras, music, screen sharing and automatic file sync.">
          {session.saveData && '✓ '}Low bandwidth mode
        </button>}
        {session.capture && <CaptureControls capture={session.capture} session={session} active={active} />}
        {topSlot}
        {/* A free room has no GM page to hand out links. */}
        {phase === 'free' && <button className="quiet" onClick={() => void copyInvite()}>{copied ? 'Copied ✓' : '⧉ Copy invite link'}</button>}
      </header>

      {active && room.relay && (room.relay.issue || room.relay.state !== 'direct') && <div className="data-sources" role="status">
        {room.relay.issue || 'GM camera relay · ' + room.relay.state}
        {room.relay.state !== 'direct' && <button onClick={() => room.relay?.stop()}>Return to direct video</button>}
      </div>}
      {session.saveData && active && (session.screenOn || session.musicOn) && <div className="data-sources">
        {session.screenOn && <button data-act="data-screen" onClick={() => session.requestSource('screen')}>{session.allowScreen ? 'Pause screen' : 'View screen'}</button>}
        {session.musicOn && <button data-act="data-music" onClick={() => session.requestSource('music')}>{session.allowMusic ? 'Pause music' : 'Listen to music'}</button>}
      </div>}
      {room.status === 'reconnecting' && <div className="banner">Connection to the room was lost. Reconnecting… People you already see stay connected.</div>}
      {room.status === 'failed' && <div className="banner bad">Could not reconnect to the room. <button className="quiet" onClick={() => location.reload()}>Reload</button></div>}
      {room.olderVersionSeen && !room.newerVersionSeen && <div className="banner">An older tab can’t sync with this table. Ask everyone to reload before playing.</div>}
      {room.newerVersionSeen && <div className="banner">Someone at the table uses a newer version of this page. <button className="quiet" onClick={() => location.reload()}>Reload to update</button></div>}
      {!chatOpen && <ChatDeliveryNotice session={session} />}
      {session.isGm && !!session.joinRequests.length && (
        <div className="join-requests" aria-live="polite">
          {session.joinRequests.map(request => (
            <div className="table-state" key={request.id}>
              <strong>{request.name}</strong>
              <span>{request.role === 'watch' ? 'Spectator' : 'Guest player'} wants to join</span>
              <button className="primary" onClick={() => session.decideJoin(request, true)}>Admit</button>
              <button onClick={() => session.decideJoin(request, false)}>Decline</button>
            </div>
          ))}
        </div>
      )}
      {(checking || idle) && (
        <div className="table-state" role="status">
          <strong>{checking ? 'Checking session…' : 'Session not started'}</strong>
          {idle && session.isGm && <button className="primary" data-act="table-start" onClick={() => session.start()}>Start session</button>}
          {idle && !session.canAskGm && <span data-gm-away>{session.gmPresent ? 'Reconnecting to GM…' : 'GM offline'}</span>}
        </div>
      )}
      {connected && active && !session.canAskGm && session.gmPresent && (
        <div className="banner" role="status">Reconnecting to GM…</div>
      )}
      {connected && active && !session.gmPresent && (
        <div className="banner" role="status" data-gm-away data-gm-warning={session.gmWarning || undefined}>
          <b>GM disconnected.</b>{' '}
          {session.gmWarning
            ? 'The session will end within five minutes unless the GM returns. Regular players stay at the table.'
            : 'The session ends after 30 minutes without the GM.'}
          {!link.guest && !watch && ' Calls, public chat, open rolls and files still work.'}
        </div>
      )}
      {error && <div className="banner bad">{error} <button className="quiet" onClick={() => setError(undefined)}>Dismiss</button></div>}
      {resuming && session.isGm && showRecovery && (
        <div className="banner" role="status" data-chat-recovery>
          Session resumed. Players can restore public messages and open rolls.{' '}
          {session.logSaved ? 'The log may have gaps while you were away.' : 'Unsaved attachments and blind rolls may be missing.'}{' '}
          <button className="quiet" onClick={() => setShowRecovery(false)}>Dismiss</button>
        </div>
      )}
      {resuming && session.isGm && lostShare && !session.screenOn && (
        <div className="banner" data-share-lost>
          Your share stopped when the page closed.{' '}
          <button className="quiet" data-act="share-again" onClick={() => { setLostShare(false); void session.startShare(); }}>Share again</button>{' '}
          <button className="quiet" onClick={() => setLostShare(false)}>Dismiss</button>
        </div>
      )}
      {active && session.isGm && gmMusic.held && session.musicOn && (
        // A click anywhere lets it play (MusicMix); this button is simply the obvious place to click.
        <div className="banner" data-music-held>
          🎵 Your music is back, but the players hear silence until you click on this page: the browser asks for a click after a page is opened.{' '}
          <button className="quiet" data-act="music-play">Let it play</button>
        </div>
      )}
      {resuming && session.isGm && lostTabMusic && !session.musicOn && (
        <div className="banner" data-music-lost>
          Your music stopped when the page closed.{' '}
          <button className="quiet" data-act="music-again" onClick={(e) => { e.stopPropagation(); setLostTabMusic(false); setOpen('music'); }}>Choose the music again</button>{' '}
          <button className="quiet" onClick={() => setLostTabMusic(false)}>Dismiss</button>
        </div>
      )}
      {active && session.shareProblem && <div className="banner bad" data-share-problem>{session.shareProblem}</div>}
      {active && session.musicProblem && <div className="banner bad" data-music-problem>{session.musicProblem} <button className="quiet" onClick={() => session.setMusicProblem(undefined)}>Dismiss</button></div>}
      {gmStoppedCamera && !camOn && (
        <div className="banner" role="status">The GM turned your camera off. You can turn it back on. <button className="quiet" onClick={() => setGmStoppedCamera(false)}>OK</button></div>
      )}
      {gmMuted && !micOn && (
        <div className="banner" data-gm-muted>The GM muted you. You can turn your mic on again when you need it. <button className="quiet" onClick={() => setGmMuted(false)}>OK</button></div>
      )}
      {bellBanner && (
        <div className="banner" data-bell-banner={bellBanner} onClick={() => { wakeBell(); setBellBanner(null); }}>
          {bellBanner === 'all' ? '🔔 The GM is calling everyone back' : '🔔 The GM is calling you'}{' '}
          <button className="quiet" data-act="bell-ok">OK</button>
        </div>
      )}
      {offerCallBack && !away && (
        <div className="banner" data-call-back-offer>
          Welcome back. Call everyone back?{' '}
          <button className="quiet" data-act="call-back-yes" onClick={() => { session.callEveryoneBack(); setOfferCallBack(false); }}>🔔 Call everyone back</button>{' '}
          <button className="quiet" onClick={() => setOfferCallBack(false)}>Not now</button>
        </div>
      )}

      <div className="middle">
      <div className="stage" inert={!!phonePanel}>
      {/* Above the tiles, not over them: the person's own camera picture made it hard to read (GM, 2026-12-16). */}
      {connected && phase === 'waiting' && !checking && (
        <div className="not-started" data-waiting="1">
          {session.awaitingApproval ? <b>Waiting for GM approval…</b> : link.guest || watch ? <>
            <b>Waiting for the session</b>
            <span>You can join once the GM starts the session.</span>
          </> : <>
            <b>Waiting for the GM</b>
            <span>This invitation needs the GM at the table. Ask for a fresh personal link to join without the GM.</span>
          </>}
        </div>
      )}

      {away && (
        <div className="away-veil" data-away-veil>
          <div className="away-card">
            <b>☕ You're away</b>
            <span>Mic and camera are off. Everything is silent except the GM's 🔔 bell. You can still read and write in the chat.</span>
            {session.isGm && share && <span>Your screen share stays on, without its sound, until you are back.</span>}
            <button className="primary" data-act="back" onClick={() => goAway(false)}>I'm back</button>
            <span className="small dim">Mic and camera return to how they were.</span>
          </div>
        </div>
      )}
      {phone && session.saveData && showPeople && <button className="quiet" onClick={() => setShowPeople(false)}>Back to voice view</button>}
      <Stage
        share={share}
        shareName={session.gmName}
        shareMuted={session.isGm || away}
        speakerId={speakerId}
        layout={layout}
        phone={phone}
        voiceStrip={compact}
        files={wideFiles ? holdFiles : undefined}
        big={bigId}
        hint={hint}
        board={active && session.boardOn ? <BoardSlot session={session} /> : undefined}
        tiles={compact ? [<div key="voice" className="voice-summary" data-voice-summary>
          <div className="voice-meter" title={speakers}>{speakers || 'Voice only'}</div>
          <button className="quiet" onClick={() => setShowPeople(true)}>People ({tiles.length})</button>
          {!session.boardOn && !share && <button className="voice-chat" onClick={() => togglePanel('chat')}>
            {recent.map(it => <span key={it.id}><b>{it.name}</b> {it.text ?? ('🎲 ' + (it.roll?.total ?? 'Hidden roll'))}</span>)}
            <strong>Open chat and rolls →</strong>
          </button>}
          <div hidden>{tiles}</div>
        </div>] : tiles}
      />
      </div>
      {/* On a phone a panel covers the table (N13); this closes it again. */}
      {phonePanel && !watch && hasMic && !away && (
        <button className="panel-mic" data-act="panel-mic" aria-label={micOn ? 'Mute microphone' : 'Unmute microphone'} onClick={() => toggle('mic')}>
          {micOn ? <MicIcon /> : <MicOffIcon />}
        </button>
      )}
      {phonePanel && (
        <button className="panel-close" data-act="panel-close" aria-label="Close and go back to the table" title="Back to the table (Esc)" onClick={() => togglePanel(phonePanel)}>✕</button>
      )}
      <Chat recovery={draftRecovery} open={chatOpen} session={session} me={id} watch={watch} />
      {/* Files and notes (N11): the GM, and players with their own link; not guests or spectators. */}
      {filesOpen && createPortal(<Files session={session} onSettings={onFileSettings ?? (() => togglePanel('settings', true))} size={wideFiles ? 'wide' : 'side'} onSize={phone ? undefined : filesSize} onClose={() => togglePanel('files')} />, filesHome)}
      {filesOpen && !wideFiles && <div className="files-side" ref={holdFiles} />}
      {panel === 'settings' && (
        <Settings
          media={<MediaSettings session={session} watch={watch} />}
          files={session.personal ? <PlayerFileSettings session={session} expanded={showStorage} /> : null}
          watch={watch}
          isGm={session.isGm}
          name={session.selfName}
          avatar={session.selfAvatar}
          onProfile={changeProfile}
          profileKey={'profile:' + id}
          {...deviceSide}
          enforcedTheme={enforced}
          enforcedCustom={custom}
          role={session.isGm ? 'GM' : watch ? 'spectator' : link.guest ? 'guest player' : link.gm ? 'player' : 'free room (no GM)'}
        />
      )}
      {!phone && rail}
      </div>

      <footer className="bottombar" inert={!!phonePanel}>
        <span className="side">
          {watch && <span className="spectator" title="Everyone can see your name. You can text other spectators and the GM.">👁<span className="wide-only"> Spectator · name visible, mic and camera off</span></span>}
        </span>
        {!watch && (
          <DeviceButton
            icon={micOn && hasMic ? <MicIcon /> : <MicOffIcon />}
            name={!hasMic ? 'No microphone found' : away ? 'Microphone is off while you are away' : micOn ? 'Microphone is on. Click to mute' : 'Microphone is off. Click to unmute'}
            pick="Choose the microphone"
            on={micOn && hasMic}
            disabled={!hasMic || away}
            onToggle={() => toggle('mic')}
            open={open === 'mic'}
            onOpen={() => setOpen(open === 'mic' ? null : 'mic')}
            list={devices.mics}
            current={currentMic}
            onPick={(d) => void switchDevice('mic', d)}
            kind="mic"
          />
        )}
        {!watch && !session.saveData && !hasCam && !gm && <button className="ico" data-act="enable-camera" aria-label="Start camera" disabled={away || switchingData} onClick={() => void enableCamera()}><CameraOffIcon /></button>}
        {!watch && !session.saveData && (hasCam || !!gm) && (
          <DeviceButton
            icon={camOn && hasCam ? <CameraIcon /> : <CameraOffIcon />}
            name={!hasCam ? 'No camera found' : away ? 'Camera is off while you are away' : camOn ? 'Camera is on. Click to turn it off' : 'Camera is off. Click to turn it on'}
            pick="Choose the camera"
            on={camOn && hasCam}
            disabled={!hasCam || away}
            onToggle={() => toggle('cam')}
            open={open === 'cam'}
            onOpen={() => setOpen(open === 'cam' ? null : 'cam')}
            list={devices.cameras}
            current={currentCam}
            onPick={(d) => void switchDevice('cam', d)}
            kind="cam"
          />
        )}
        {!watch && phase !== 'free' && (session.isGm ? (
          <div className={'split' + (away ? ' on' : '')} data-kind="away" onClick={(e) => e.stopPropagation()}>
            <button className="split-main ico" data-act="away" aria-pressed={away} title={away ? 'You are away. Click to come back' : 'Step away for a moment'} aria-label={away ? 'You are away. Click to come back' : 'Step away for a moment'} onClick={() => goAway(!away)}><AwayIcon /></button>
            <button className="split-arrow" data-act="away-menu" aria-label="Break options" title="Break options" onClick={() => setOpen(open === 'away' ? null : 'away')}><ChevronIcon /></button>
            {open === 'away' && (
              <div className="popover up away-menu">
                <button className="item" data-act="step-away" onClick={() => goAway(!away)}><AwayIcon size={18} />{away ? "I'm back" : 'Step away'}</button>
                <button className="item" data-act="call-back" onClick={() => { setOpen(null); setOfferCallBack(false); session.callEveryoneBack(); }}><BellIcon size={18} />Break's over: call everyone back</button>
                <span className="small dim">Posts in the chat and plays a sound for everyone, even people who are away.</span>
              </div>
            )}
          </div>
        ) : (
          <button className={'away-btn ico' + (away ? ' on' : '')} data-act="away" aria-pressed={away} title={away ? 'You are away. Click to come back' : 'Step away for a moment'} aria-label={away ? 'You are away. Click to come back' : 'Step away for a moment'} onClick={() => goAway(!away)}><AwayIcon /></button>
        ))}
        {active && session.isGm && (
          // What the players see in the middle (item 73): the board, a shared screen, or nothing.
          <div className="split show" onClick={(e) => e.stopPropagation()}>
            <button
              className={'share-btn ico menu' + (session.screenOn || session.boardOn ? ' on' : '')}
              data-act="show-menu"
              data-showing={session.screenOn ? 'screen' : session.boardOn ? 'board' : 'nothing'}
              aria-haspopup="menu"
              aria-expanded={open === 'show'}
              title={showName}
              aria-label={showName}
              onClick={() => setOpen(open === 'show' ? null : 'show')}
            >
              {session.boardOn && !session.screenOn ? <BoardIcon /> : <ShareIcon />}<span className="caret"><ChevronIcon size={12} /></span>
            </button>
            {open === 'show' && (
              <div className="popover up show-menu" data-menu="show" role="menu">
                <button className={'item' + (session.boardOn ? ' current' : '')} data-act="board-open" role="menuitemradio" aria-checked={session.boardOn} onClick={() => { setOpen(null); void session.openBoard(); }}><BoardIcon size={18} />Board</button>
                <button
                  className={'item' + (session.screenOn ? ' current' : '')}
                  data-act="share"
                  role="menuitemradio"
                  aria-checked={session.screenOn}
                  aria-pressed={session.screenOn}
                  title={session.screenOn ? 'Stop sharing your screen' : 'Share a screen, a window or a tab with everyone'}
                  onClick={() => { setOpen(null); void (session.screenOn ? session.stopShare() : session.startShare()); }}
                >{session.screenOn ? <><StopShareIcon size={18} />Stop sharing the screen</> : <><ShareIcon size={18} />Share screen</>}</button>
                <button className={'item' + (!session.screenOn && !session.boardOn ? ' current' : '')} data-act="show-nothing" role="menuitemradio" aria-checked={!session.screenOn && !session.boardOn} onClick={() => { setOpen(null); void session.showNothing(); }}><NothingIcon size={18} />Nothing</button>
                {session.layer.scene && <span className="small dim">Player annotations on</span>}
              </div>
            )}
          </div>
        )}
        {active && session.isGm && (
          <MusicMenu session={session} music={gmMusic} inputs={devices.mics} open={open === 'music'} onOpen={() => setOpen(open === 'music' ? null : 'music')} onClose={() => setOpen(null)} />
        )}
        {active && session.isGm ? (
          <div className="split" onClick={(e) => e.stopPropagation()}>
            <button className="leave ico wide" data-act="end" title="End the session for everyone…" aria-label="End the session for everyone…" aria-haspopup="dialog" aria-expanded={open === 'end'} onClick={() => setOpen(open === 'end' ? null : 'end')}><PowerIcon /><span>End session</span></button>
            {open === 'end' && (
              <div className="popover up confirm">
                End the session? Regular players stay at the table.
                <div className="row">
                  <button className="item danger" data-act="end-yes" onClick={() => { setOpen(null); void session.end(); }}>End session</button>
                  <button className="item" onClick={() => setOpen(null)}>Cancel</button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <>
            {phone && rail}
            {session.isGm ? (
              <button className="leave ico wide" data-act="table-leave" disabled={checking} onClick={() => void session.close()}><LeaveIcon />Leave table</button>
            ) : (
              <button className="leave ico" title="Leave the table" aria-label="Leave the table" onClick={leave}><LeaveIcon /></button>
            )}
          </>
        )}
        <span className="side right">{active && session.startedAt !== null && <Timer since={session.startedAt} />}</span>
      </footer>
    </div>
  );
}

/** How long the session has been going. It never pauses (GM's decision, OPEN-QUESTIONS 50). */
function Timer({ since }: { since: number }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const s = Math.max(0, Math.floor((now - since) / 1000));
  const pad = (n: number) => String(n).padStart(2, '0');
  return <span className="timer" title="Session time">⏱ {Math.floor(s / 3600)}:{pad(Math.floor(s / 60) % 60)}:{pad(s % 60)}</span>;
}

function DeviceButton(p: {
  icon: ReactNode;
  /** The full state in words ("Microphone is off. Click to unmute"): the tooltip and the label. */
  name: string;
  /** The words for the arrow that lists the devices. */
  pick: string;
  on: boolean;
  disabled: boolean;
  onToggle: () => void;
  open: boolean;
  onOpen: () => void;
  list: MediaDeviceInfo[];
  current?: string;
  onPick: (deviceId: string) => void;
  kind: 'mic' | 'cam';
}) {
  return (
    <div className={'split' + (p.on ? '' : ' off')} data-kind={p.kind} onClick={(e) => e.stopPropagation()}>
      <button className="split-main ico" onClick={p.onToggle} disabled={p.disabled} aria-pressed={p.on} aria-label={p.name} title={p.name}>{p.icon}</button>
      <button className="split-arrow" onClick={p.onOpen} disabled={p.list.length === 0} aria-label={p.pick} title={p.pick}><ChevronIcon /></button>
      {p.open && (
        <div className="popover up">
          {p.list.map((d, i) => (
            <button key={d.deviceId || i} className={'item' + (d.deviceId === p.current ? ' current' : '')} onClick={() => p.onPick(d.deviceId)}>
              {d.label || `Device ${i + 1}`}{d.deviceId === p.current ? ' ✓' : ''}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
