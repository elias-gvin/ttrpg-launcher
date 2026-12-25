import { useLayoutEffect, useState } from 'react';
import { features } from '../config';
import type { Session } from '../state/session';
import { HiddenBoardIcon } from './icons';

/** The GM can prepare privately even when player drawing is disabled on this site. */
export function BoardControls({ session, ready }: { session: Session; ready: boolean }) {
  const [, refresh] = useState(0);
  useLayoutEffect(() => session.subscribe(() => refresh(n => n + 1)), [session]);
  const hidden = session.boardHidden;
  const loading = !ready || session.loadingBoard;
  const drawing = !!session.layer.scene;
  return <div className="marks-tools board-controls" onKeyDown={e => e.stopPropagation()}>
    {hidden && <div className="board-hidden">
      <span role="status"><HiddenBoardIcon size={16} />Board hidden</span>
      <button type="button" className="primary" data-act="board-reveal" disabled={loading}
        onClick={() => session.setBoardHidden(false)}>Show to players</button>
    </div>}
    <details>
      <summary>Board controls{!hidden && drawing && ' · Players can draw'}</summary>
      <label>
        <input type="checkbox" data-hide-board checked={hidden} disabled={hidden && loading}
          onChange={e => session.setBoardHidden(e.target.checked)} />
        <span>Hide board from players
          <small>Prepare a scene privately. Players, spectators and OBS see a waiting message.</small>
        </span>
      </label>
      {features.boardAnnotations && <>
        <label>
          <input type="checkbox" data-allow-marks checked={drawing} disabled={!session.canAnnotate}
            onChange={e => session.allowMarks(e.target.checked)} />
          <span>Let players draw
            <small>{hidden ? 'Drawing is paused while the board is hidden.' : 'Players can make temporary marks without changing your map.'}</small>
          </span>
        </label>
        {drawing && !hidden && <button type="button" disabled={!session.layer.marks.length}
          onClick={() => session.allowMarks(true)}>Clear all annotations</button>}
      </>}
    </details>
  </div>;
}
