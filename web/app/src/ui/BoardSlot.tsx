// Where the board goes in the middle of the table (N10). Excalidraw is large, so it is
// loaded the first time a board is shown, not with the table.

import { Component, lazy, memo, Suspense, useSyncExternalStore, type ReactNode } from 'react';
import { BoardIcon } from './icons';
import type { Session } from '../state/session';

const Board = lazy(() => import('./Board'));

/**
 * Memo: the table re-renders often (every change of who speaks), and the board has
 * nothing to take from that; it hears from the session itself.
 */
export const BoardSlot = memo(function BoardSlot({ session, follow }: { session: Session; follow?: 'always' }) {
  const hidden = useSyncExternalStore(fn => session.subscribe(fn), () => !session.isGm && session.boardHidden);
  if (hidden) return (
    <div className="board-wait board-private" data-board="hidden" role="status">
      <BoardIcon size={36} />
      The GM is preparing the next scene…
    </div>
  );
  return (
    <Failed>
      <Suspense fallback={<div className="board-wait" data-board-loading>Loading the board…</div>}>
        <Board session={session} follow={follow} />
      </Suspense>
    </Failed>
  );
});

/** If the board's code cannot be loaded (the connection dropped), say so instead of breaking the table. */
class Failed extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed
      ? <div className="board-wait bad" data-board-failed>The board could not be loaded. Reload the page to try again.</div>
      : this.props.children;
  }
}
