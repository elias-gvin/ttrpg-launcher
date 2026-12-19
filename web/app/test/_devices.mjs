// Throwaway: Part C, device settings on Ann's page, heard on the GM's page.
import { BASE, sleep, until, launch, makeOpen, click, fill, has, phase, tiles, setupGame } from './_lib.mjs';

const errors = [];
const browser = await launch();
const open = makeOpen(browser, errors);
const gm = await open('gm', `${BASE}#store=test&auto=1`, { own: false });
const links = await setupGame(gm, 'Dev ' + Math.random().toString(36).slice(2, 6), ['Ann']);
await click(gm, '[data-act=start-session]');
await until('GM in', async () => (await phase(gm)) === 'in', 30000);
const ann = await open('ann', links.Ann + '&auto=1');
await until('Ann in', async () => (await phase(ann)) === 'in', 60000);
await until('GM sees Ann', async () => (await tiles(gm)).some((t) => t.playing), 60000);
await sleep(4000);

/** What Ann's page sends as audio, on every connection. */
const sent = () => ann.evaluate(() => window.__pcs.filter((pc) => pc.connectionState !== 'closed').flatMap((pc) => pc.getSenders().filter((s) => s.track?.kind === 'audio').map((s) => {
  const st = s.track.getSettings();
  return { id: s.track.id.slice(0, 8), label: s.track.label.slice(0, 40), state: s.track.readyState, ec: st.echoCancellation, ns: st.noiseSuppression, agc: st.autoGainControl };
})));
/** Ann's sound as the GM receives it over 4 s: energy per second, and how often her tile is outlined. */
const heard = () => gm.evaluate(async () => {
  const energy = async () => {
    let e = 0;
    for (const pc of window.__pcs) {
      if (pc.connectionState === 'closed') continue;
      for (const r of (await pc.getStats()).values()) if (r.type === 'inbound-rtp' && r.kind === 'audio') e += r.totalAudioEnergy ?? 0;
    }
    return e;
  };
  const e0 = await energy();
  let lit = 0, n = 0;
  const end = Date.now() + 4000;
  while (Date.now() < end) {
    n++;
    if (document.querySelector('.tile:not([data-me])[data-speaking]')) lit++;
    await new Promise((r) => setTimeout(r, 100));
  }
  const e1 = await energy();
  return { energyPerSec: +((e1 - e0) / 4).toFixed(5), outlined: `${lit}/${n}` };
});
const ownOutline = () => ann.evaluate(() => !!document.querySelector('.tile[data-me][data-speaking]'));
const line = async (label) => console.log(label.padEnd(34), JSON.stringify(await sent()), JSON.stringify(await heard()), 'own outline:', await ownOutline());

await click(ann, '[data-act=settings-toggle]');
await until('settings', () => has(ann, '[data-set-cleanup]'), 5000);
const gumBefore = await ann.evaluate(() => window.__gum.length);
await line('baseline (cleanup on, auto)');
await click(ann, '[data-set-cleanup]');
await sleep(3000);
await line('cleanup OFF');
console.log('  getUserMedia calls since start of test:', await ann.evaluate((n) => window.__gum.slice(n), gumBefore));
await click(ann, '[data-set-cleanup]');
await sleep(3000);
await line('cleanup ON again');

await fill(ann, '[data-set-gate]', 'hand');
await sleep(3000);
await line('sensitivity by hand (default 12)');
await fill(ann, '[data-set-gate-level]', '80');
await ann.evaluate(() => document.querySelector('[data-set-gate-level]').dispatchEvent(new Event('change', { bubbles: true })));
await sleep(2000);
console.log('  slider now', await ann.evaluate(() => document.querySelector('[data-set-gate-level]')?.value));
await line('threshold 80 (above the tone)');
await fill(ann, '[data-set-gate-level]', '1');
await sleep(2000);
await line('threshold 1');
await fill(ann, '[data-set-gate]', 'auto');
await sleep(3000);
await line('back to auto');

// Speaker choice.
const sp = await ann.evaluate(async () => ({
  outputs: (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audiooutput').map((d) => d.deviceId.slice(0, 8) + ':' + d.label),
  canPick: 'setSinkId' in HTMLMediaElement.prototype,
  select: !!document.querySelector('[data-set-speaker]'),
  options: [...document.querySelectorAll('[data-set-speaker] option')].map((o) => o.value),
  calls: window.__sink.slice(),
}));
console.log('speaker:', JSON.stringify(sp));
if (sp.options.length > 1) {
  await fill(ann, '[data-set-speaker]', sp.options[1]);
  await sleep(1500);
  console.log('setSinkId calls after picking', sp.options[1].slice(0, 8), ':', JSON.stringify(await ann.evaluate(() => window.__sink.slice())));
  console.log('video elements sinkIds:', JSON.stringify(await ann.evaluate(() => [...document.querySelectorAll('video,audio')].map((v) => (v.sinkId || '').slice(0, 8) + (v.muted ? '(muted)' : '')))));
}
console.log('errors:', errors);
await browser.close();
