const status = document.querySelector('#status');
const table = document.querySelector('#table');
const form = document.querySelector('form');
const stop = document.querySelector('#stop');
const send = message => chrome.runtime.sendMessage(message);
const shared = (name, desktop) => {
  stop.textContent = desktop ? 'Stop sharing details' : 'Stop sharing';
  status.textContent = (desktop ? 'Sharing desktop track details with ' : 'Sharing tab audio with ') + name + '.';
  form.hidden = true;
  stop.hidden = false;
};

async function open() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const result = await send({ type: 'inspect', tab: tab.id });
  if (result.error) return status.textContent = result.error;
  if (result.active) return shared(result.active, result.desktop);
  if (!result.tables.length) {
    status.textContent = 'Start a session as GM on a compatible TTRPG.Ninja site, then open this extension on your music tab.';
    return;
  }
  status.textContent = result.caption || 'No track details yet. Audio works without them.';
  if (result.desktop) {
    status.textContent = 'Add details from the player routed to TTRPG Music.';
    form.querySelector('label').textContent = 'Share desktop track details with';
    form.querySelector('button').textContent = 'Share details';
    form.onchange = () => {
      form.querySelector('button').disabled = !form.querySelector('input:checked');
    };
  }
  if (result.tables.length > 1) table.add(new Option('Choose a table…', ''));
  for (const [i, t] of result.tables.entries()) table.add(new Option(t.name + ' · ' + t.site, String(i)));
  form.hidden = false;
  form.onsubmit = async event => {
    event.preventDefault();
    const button = form.querySelector('button');
    button.disabled = true;
    const target = result.tables[Number(table.value)];
    try {
      status.textContent = 'Connecting…';
      const reply = await send({ type: 'start', desktop: result.desktop, source: result.source, target,
        details: document.querySelector('#details').checked, cover: document.querySelector('#cover').checked });
      if (reply.error) status.textContent = reply.error;
      else shared(target.name, result.desktop);
    } catch { status.textContent = 'Open the extension again to retry.'; }
    finally { button.disabled = false; }
  };
}

stop.onclick = async () => {
  await send({ type: 'stop' });
  window.close();
};
open().catch(() => { status.textContent = 'Open the extension on a normal music tab.'; });
