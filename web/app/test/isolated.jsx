// Loaded only by isolated.mjs. Use real UI components without joining an external room.
import { createRoot } from 'react-dom/client';
import Board from '../src/ui/Board';
import { Chat } from '../src/ui/Chat';
import { Recorder } from '../src/ui/Recorder';
import { Session } from '../src/state/session';
import { Room } from '../src/rtc/room';

const holder = document.createElement('div');
holder.style = 'position:fixed;inset:0;z-index:50000;background:black';
document.body.appendChild(holder);
const root = createRoot(holder);

const board = {
  isGm: true,
  boardHost: { setScene() {}, setView() {} },
  subscribe: () => () => {},
  finishBoardLoad: Session.prototype.finishBoardLoad,
  boardLoad: {
    seq: 1, name: 'map.excalidraw',
    text: JSON.stringify({ type: 'excalidraw', version: 2, elements: [
      { type: 'rectangle', id: 'map', x: 10, y: 20, width: 220, height: 130, version: 10 },
    ], appState: {}, files: {} }),
  },
  loadBoardFile: async () => window.saved ?? null,
  saveBoardFile: async text => {
    if (window.diskFull) throw new Error('disk full');
    window.saved = text;
  },
};
window.mountBoard = on => root.render(on ? <Board session={board} /> : null);

window.calls = [];
window.showChat = present => {
  const session = {
    isGm: true, gmId: 'gm', phase: 'in', canSay: true, chatView: () => [],
    chatPeople: () => present ? [{ id: 'a', name: 'Ann' }] : [],
    say: (draft, to) => window.calls.push({ draft, to }),
    sayFile: () => window.calls.push('file'),
  };
  root.render(<Chat session={session} me="gm" watch={false} />);
};

window.recordMusic = () => {
  window.music = new MediaStream();
  Room.prototype.join = async function () {
    this.peers.set('gm', { id: 'gm', name: 'GM', stream: new MediaStream() });
    this.onMessage({ t: 'roster', from: 'gm', startedAt: 1, gmName: 'GM', music: true, screen: true,
      people: [{ id: 'rec', role: 'watch', name: 'OBS', rec: true }] }, 'uid');
  };
  Room.prototype.watchMusic = function () { this.music = window.music; };
  Room.prototype.watchScreen = function () { this.screen = new MediaStream(); };
  root.render(<Recorder id="rec" link={{ room: 'test', gm: 'gm' }} rec={{ show: 'music', names: false, sound: true }} />);
};
