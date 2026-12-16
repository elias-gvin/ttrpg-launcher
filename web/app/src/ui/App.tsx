import { useEffect, useState } from 'react';
import { buildLink, parseLink, randomId, type JoinLink } from '../protocol/link';
import { JoinScreen, type JoinResult } from './JoinScreen';
import { Table } from './Table';

type Screen =
  | { at: 'join' }
  | { at: 'table'; joined: JoinResult }
  | { at: 'left' };

/** This tab's stream ID: from a personal link, else random and kept across reloads. */
function tabId(link: JoinLink): string {
  if (link.id) return link.id;
  const key = 'table.id.' + link.room;
  let id = sessionStorage.getItem(key);
  if (!id) {
    id = 'u' + randomId(9);
    sessionStorage.setItem(key, id);
  }
  return id;
}

export function App() {
  const [link, setLink] = useState(() => parseLink(location.hash));
  const [screen, setScreen] = useState<Screen>({ at: 'join' });

  useEffect(() => {
    const onHash = () => setLink(parseLink(location.hash));
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    document.title = link?.game ? `${link.game} · Table` : 'Table';
  }, [link?.game]);

  if (!link) return <NoRoom />;
  if (screen.at === 'left') {
    return (
      <div className="center">
        <div className="card narrow">
          <h1>You left the table</h1>
          <p className="dim">You can close this tab, or come back in.</p>
          <button className="primary" onClick={() => setScreen({ at: 'join' })}>Join again</button>
        </div>
      </div>
    );
  }
  if (screen.at === 'join') {
    return <JoinScreen link={link} onJoin={(joined) => setScreen({ at: 'table', joined })} />;
  }
  return (
    <Table
      link={link}
      id={tabId(link)}
      joined={screen.joined}
      onLeft={() => setScreen({ at: 'left' })}
    />
  );
}

/**
 * Temporary: until the GM's Game settings page exists (M2), a link without a room
 * offers to make a test room.
 */
function NoRoom() {
  const start = () => {
    location.hash = new URL(
      buildLink(location.href, { room: 'table_' + randomId(8), password: randomId(10), game: 'Test game' }),
    ).hash;
  };
  return (
    <div className="center">
      <div className="card narrow">
        <h1>No table in this link</h1>
        <p className="dim">
          A join link from your GM opens a table. For testing, you can create a temporary room
          and copy its invite link from the table.
        </p>
        <button className="primary" onClick={start}>Create a test room</button>
      </div>
    </div>
  );
}
