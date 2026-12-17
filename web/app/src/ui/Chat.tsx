import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { MAX_TEXT, parseInput, type ChatItem } from '../state/chat';
import type { Session } from '../state/session';

interface Props {
  session: Session;
  /** This page's stream ID. */
  me: string;
  /** Spectators read the chat; they do not write. */
  watch: boolean;
}

/** What "/" offers. Shown as soon as the person types a slash (GM, 2026-12-17: "I don't see any suggestions"). */
const COMMANDS = (isGm: boolean) => [
  { cmd: '/r', example: '/r 2d6+1', what: 'Roll for everyone' },
  { cmd: '/br', example: '/br d20', what: isGm ? 'Secret roll: the others see only that you rolled' : 'Blind roll: only the GM sees the result' },
];
const DICE_HELP = [
  ['2d6+1', 'two six-sided dice plus 1'],
  ['d20', 'one twenty-sided die'],
  ['4d6kh3', 'keep the highest 3'],
  ['2d20kl1', 'keep the lowest (disadvantage)'],
  ['3d6!', 'exploding dice'],
  ['4dF', 'Fudge dice'],
];
const MIN_WIDTH = 260;
const savedWidth = () => {
  const n = Number(localStorage.getItem('table.chat.width'));
  return n >= MIN_WIDTH ? n : 330;
};

const time = (at: number) => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/** Text with web addresses made clickable. Nothing else is interpreted. */
function withLinks(text: string): ReactNode[] {
  return text.split(/(https?:\/\/[^\s<>"]+)/g).map((part, i) =>
    i % 2 ? <a key={i} href={part} target="_blank" rel="noopener noreferrer">{part}</a> : <Fragment key={i}>{part}</Fragment>);
}

export function Chat({ session, me, watch }: Props) {
  const items = session.chatView();
  const people = session.chatPeople();
  const [text, setText] = useState('');
  const [to, setTo] = useState('');
  const [note, setNote] = useState<string>();
  const [pick, setPick] = useState(0);
  const [width, setWidth] = useState(savedWidth);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  const isGm = session.isGm;
  const gmId = session.gmId;

  // The person a private message was going to has left: back to everyone.
  useEffect(() => {
    if (to && !people.some((p) => p.id === to)) setTo('');
  }, [to, people]);

  // Follow new messages, unless the person scrolled up to read.
  useLayoutEffect(() => {
    const el = list.current;
    if (el && atEnd.current) el.scrollTop = el.scrollHeight;
  }, [items.length]);

  const send = () => {
    const draft = parseInput(text);
    if (draft.kind === 'empty') return;
    if (draft.kind === 'help') return setNote(draft.text);
    if (!session.say(draft, to || undefined)) return setNote('Not sent: the GM is not connected right now.');
    setNote(undefined);
    setText('');
    atEnd.current = true;
  };

  const can = session.canSay;
  const blind = /^\/br(\s|$)/i.test(text);

  // Typing "/" lists the commands; once a roll command is there, the dice notation.
  const word = /^\/\S*$/.test(text) ? text.toLowerCase() : null;
  const offers = word === null ? [] : COMMANDS(isGm).filter((c) => c.cmd.startsWith(word) || word === '/');
  // Only until the first die is typed, so the list does not sit over the chat while writing.
  const rolling = /^\/(r|roll|br)\s+$/i.test(text);
  const choose = (cmd: string) => {
    setText(cmd + ' ');
    setPick(0);
    input.current?.focus();
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (offers.length === 0) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setPick((pick + (e.key === 'ArrowDown' ? 1 : offers.length - 1)) % offers.length);
    } else if (e.key === 'Tab' || (e.key === 'Enter' && !offers.some((c) => c.cmd === word))) {
      e.preventDefault();
      choose(offers[Math.min(pick, offers.length - 1)].cmd);
    } else if (e.key === 'Escape') setText('');
  };

  // The left edge can be dragged to make the chat wider or narrower; the width is kept per browser.
  const startResize = (e: React.PointerEvent) => {
    e.preventDefault();
    const from = e.clientX;
    const was = width;
    let now = was;
    const move = (ev: PointerEvent) => {
      now = Math.round(Math.max(MIN_WIDTH, Math.min(window.innerWidth * 0.6, was + from - ev.clientX)));
      setWidth(now);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      document.body.classList.remove('resizing');
      localStorage.setItem('table.chat.width', String(now));
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    document.body.classList.add('resizing');
  };
  const toName = people.find((p) => p.id === to)?.name;

  return (
    <aside className="chat" data-chat={items.length} style={{ width }}>
      <div className="chat-resize" data-act="chat-resize" title="Drag to resize · double-click for the usual width" onPointerDown={startResize} onDoubleClick={() => { setWidth(330); localStorage.removeItem('table.chat.width'); }} />
      <div className="chat-head">
        <b>Chat</b>
        <span className="dim small" title="The GM's page saves the chat and the rolls of a session in its log, private messages too.">saved in the GM's session log</span>
      </div>
      <div
        className="chat-list"
        ref={list}
        onScroll={(e) => {
          const el = e.currentTarget;
          atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
        }}
      >
        {items.length === 0 && <div className="chat-empty">No messages yet.{!watch && <><br />Write to everyone or to one person, or roll with <code>/r 2d6+1</code>.</>}</div>}
        {items.map((it) => <Item key={it.id} it={it} me={me} gmId={gmId} onReveal={isGm ? () => session.reveal(it.id) : undefined} />)}
      </div>
      {watch ? (
        <div className="chat-foot dim small">👁 Spectators can read the chat, not write in it.</div>
      ) : (
        <form className="chat-foot" onSubmit={(e) => { e.preventDefault(); send(); }}>
          {/* A blind roll is for the GM's eyes whatever "To" says; say so instead of
              silently ignoring the choice (GM, 2026-12-17: "it's not obvious"). */}
          {blind && (
            <div className="chat-to blind" data-chat-blind>
              <span className="dim small">To</span>
              <span className="chat-blind">🔒 {isGm ? 'Secret roll: only you see the result' : 'Blind roll: only the GM sees the result'}</span>
            </div>
          )}
          <label className="chat-to" hidden={blind}>
            <span className="dim small">To</span>
            <select data-chat-to value={to} onChange={(e) => setTo(e.target.value)} className={to ? 'private' : ''}>
              <option value="">Everyone</option>
              {people.map((p) => <option key={p.id} value={p.id}>🔒 {p.name}</option>)}
            </select>
          </label>
          <div className="chat-row">
            {offers.length > 0 && can && (
              <div className="chat-offers" data-chat-offers role="listbox">
                {offers.map((c, i) => (
                  <button type="button" key={c.cmd} role="option" aria-selected={i === pick} className={i === pick ? 'on' : ''} onMouseDown={(e) => { e.preventDefault(); choose(c.cmd); }}>
                    <code>{c.example}</code><span>{c.what}</span>
                  </button>
                ))}
                <div className="dim small">↑ ↓ to choose · Tab or Enter to take it</div>
              </div>
            )}
            {rolling && can && (
              <div className="chat-offers dice" data-chat-dice>
                {DICE_HELP.map(([d, what]) => <div key={d}><code>{d}</code><span>{what}</span></div>)}
                <div className="dim small">Add and multiply as you like: <code>(2d6+3)*2</code></div>
              </div>
            )}
            <input
              ref={input}
              onKeyDown={onKey}
              data-chat-input
              value={text}
              maxLength={MAX_TEXT}
              disabled={!can}
              placeholder={!can ? 'The chat works when the GM is connected' : toName && !blind ? `Private message to ${toName}` : 'Message, or /r 2d6+1'}
              onChange={(e) => { setText(e.target.value); setNote(undefined); setPick(0); }}
              aria-label="Message"
              autoComplete="off"
            />
            <button className="primary" data-act="chat-send" disabled={!can || !text.trim()}>Send</button>
          </div>
          {note
            ? <div className="chat-note" data-chat-note>{note}</div>
            : <div className="dim small">Type <code>/</code> for dice rolls.</div>}
        </form>
      )}
    </aside>
  );
}

function Item({ it, me, gmId, onReveal }: { it: ChatItem; me: string; gmId?: string; onReveal?: () => void }) {
  if (it.error) return <div className="chat-item error" data-chat-item="error">{it.text}</div>;
  const mine = it.from === me;
  const who = mine ? 'You' : it.name;
  const lock = it.to ? (
    <span className="chat-private" title="Only the two of you see this">
      🔒 {mine ? `to ${it.toName ?? '?'}` : it.to === me ? 'to you' : `to ${it.toName ?? '?'}`}
    </span>
  ) : null;
  const head = (
    <div className="chat-meta">
      <b>{who}</b>{lock}<span className="grow" /><span className="faint">{time(it.at)}</span>
    </div>
  );
  const roll = it.roll;
  if (!roll) {
    return (
      <div className={'chat-item' + (it.to ? ' private' : '')} data-chat-item="text" data-from={it.name}>
        {head}
        <div className="chat-text">{withLinks(it.text ?? '')}</div>
      </div>
    );
  }
  const hidden = roll.blind && !roll.revealed && roll.total === undefined;
  if (hidden) {
    const secret = it.from === gmId;
    return (
      <div className="chat-item roll blind" data-chat-item="blind" data-from={it.name}>
        {head}
        <div className="chat-text dim">
          🎲 {secret ? 'rolled in secret' : <>made a blind roll{roll.expr ? <> · <code>{roll.expr}</code></> : null}</>}
          <div className="small">{mine ? 'Only the GM sees the result.' : 'The result is hidden.'}</div>
        </div>
      </div>
    );
  }
  return (
    <div className={'chat-item roll' + (it.to ? ' private' : '')} data-chat-item="roll" data-from={it.name} data-total={roll.total}>
      {head}
      <div className="roll-line">
        <span className="roll-expr">🎲 <code>{roll.expr}</code></span>
        <span className="roll-detail">{roll.detail}</span>
        <span className="roll-total">{roll.total}</span>
      </div>
      {roll.blind && (
        <div className="small dim roll-blind">
          {roll.revealed ? 'Was hidden; the GM revealed it.' : <>Hidden: only you see the result. <button type="button" className="quiet" data-act="reveal" onClick={onReveal}>Reveal to everyone</button></>}
        </div>
      )}
    </div>
  );
}
