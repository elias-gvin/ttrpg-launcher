// The "Report a problem" line at the bottom of Settings and of Game settings (N8).

import { useRef, useState } from 'react';
import { FEEDBACK_EMAIL, mailto, report } from './feedback';

export function ReportProblem({ role, to = FEEDBACK_EMAIL }: { role: string; to?: string }) {
  // The letter as it was when the box was opened; the panel re-renders often (the level bar).
  const [text, setText] = useState<string | null>(null);
  // 'yes' after a copy that worked; 'no' where the browser would not copy (no clipboard
  // access, or it refused): the text is then selected for the person to copy by hand.
  const [copied, setCopied] = useState<'yes' | 'no' | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  // Made when it is used, so the time in it is the time of the report.
  const letter = () => report(role, navigator.userAgent);
  if (to) {
    return (
      <div className="report faint small" data-report>
        Something not working?{' '}
        <a href={mailto(to, letter())} data-act="report-problem" onClick={(e) => { e.currentTarget.href = mailto(to, letter()); }}>✉ Report a problem</a>
      </div>
    );
  }
  const toggle = () => {
    if (text !== null) return setText(null);
    const r = letter();
    setText(`Subject: ${r.subject}\n\n${r.body}`);
  };
  return (
    <div className="report faint small" data-report>
      Something not working?{' '}
      <button className="quiet" data-act="report-problem" aria-expanded={text !== null} onClick={toggle}>✉ Report a problem</button>
      {text !== null && (
        <div className="report-box" data-report-box>
          <div>No address for reports is set yet. Copy this, add what happened, and send it to whoever looks after this app.</div>
          <textarea ref={box} readOnly rows={7} value={text} onFocus={(e) => e.currentTarget.select()} />
          <button
            className="small-btn"
            data-act="report-copy"
            onClick={() => {
              const byHand = () => {
                box.current?.focus();
                box.current?.select();
                setCopied('no');
              };
              if (!navigator.clipboard?.writeText) return byHand();
              navigator.clipboard.writeText(text).then(() => {
                setCopied('yes');
                setTimeout(() => setCopied(null), 1500);
              }, byHand);
            }}
          >
            {copied === 'yes' ? 'Copied ✓' : '⧉ Copy'}
          </button>
          {copied === 'no' && <span data-report-copy-by-hand>Select and copy with Ctrl+C</span>}
        </div>
      )}
    </div>
  );
}
