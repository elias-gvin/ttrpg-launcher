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
  const toName = people.find((p) => p.id === to)?.name;

  return (
    <aside className="chat" data-chat={items.length}>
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
          <label className="chat-to">
            <span className="dim small">To</span>
            <select data-chat-to value={to} onChange={(e) => setTo(e.target.value)} className={to ? 'private' : ''}>
              <option value="">Everyone</option>
              {people.map((p) => <option key={p.id} value={p.id}>🔒 {p.name}</option>)}
            </select>
          </label>
          <div className="chat-row">
            <input
              data-chat-input
              value={text}
              maxLength={MAX_TEXT}
              disabled={!can}
              placeholder={!can ? 'The chat works when the GM is connected' : toName ? `Private message to ${toName}` : 'Message, or /r 2d6+1'}
              onChange={(e) => { setText(e.target.value); setNote(undefined); }}
              aria-label="Message"
              autoComplete="off"
            />
            <button className="primary" data-act="chat-send" disabled={!can || !text.trim()}>Send</button>
          </div>
          {note
            ? <div className="chat-note" data-chat-note>{note}</div>
            : <div className="dim small"><code>/r 2d6+1</code> rolls for everyone · <code>/br d20</code> {isGm ? 'rolls in secret' : 'is a blind roll: only the GM sees the result'}</div>}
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
