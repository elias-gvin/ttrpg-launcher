import { createRoot } from 'react-dom/client';
import { App } from './ui/App';
import { applyTheme } from './ui/theme';
import './styles.css';

applyTheme();

// No <StrictMode>: in development it runs every effect twice, and the effects here own
// real things (the camera, the connection to the room). Joining, leaving and joining
// again on every start would also break the signalling server's "no reconnect loops" rule.
createRoot(document.getElementById('root')!).render(<App />);
