import puppeteer from 'puppeteer-core';
import assert from 'node:assert/strict';
// Opt-in live smoke test using VDO.Ninja signalling, generated media and a disposable game.
// Pass a deployed URL to check a release, or serve the local production build.
import { preview } from 'vite';
let server;
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || '/usr/bin/chromium',
  args: [
    '--autoplay-policy=no-user-gesture-required', '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream', '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
  ],
});
const open = async (url, width = 1350) => {
  const page = await (await browser.createBrowserContext()).newPage();
  page.setDefaultTimeout(18000);
  await page.setViewport({ width, height: 820 });
  const response = await page.goto(url);
  assert.equal(response.status(), 200);
  return page;
};
const click = async (page, selector) => (await page.waitForSelector(selector, { visible: true })).click();
const add = async (page, selector, text) => {
  await page.waitForSelector(selector);
  await page.type(selector, text);
  await page.keyboard.press('Enter');
};

try {
  if (!process.argv[2]) server = await preview({ preview: { host: '127.0.0.1', port: 5463, strictPort: true } });
  const site = process.argv[2] || server.resolvedUrls.local[0];
  const gm = await open(site + '#store=test&fake=1&auto=1');
  console.log('HTTP 200', await gm.$eval('script[type=module]', e => e.getAttribute('src')));
  await add(gm, '[data-section=new-game] input', 'Verification');
  const approve = '[data-section=guests] input[type=checkbox]';
  await gm.waitForSelector(approve);
  assert.equal(await gm.$eval(approve, e => e.checked), false);
  await click(gm, approve);
  await add(gm, '[data-section=players] .add input', 'Pilot');
  await gm.waitForSelector('[data-player=Pilot] [data-link]');
  await gm.reload();
  await gm.waitForSelector(approve + ':checked');
  const link = async s => gm.$eval(s + ' [data-link]', e => e.dataset.link);
  const playerUrl = await link('[data-player=Pilot]'), guestUrl = await link('[data-guest=guest]');
  const watchUrl = await link('[data-guest=watch]');
  console.log('GM and approval persisted');

  const phone = await open(playerUrl + '&fake=1', 390);
  await phone.waitForSelector('input[data-act=join-data]');
  console.log('Player join screen OK');
  await click(gm, '[data-act=start-session]');
  await gm.waitForSelector('.table[data-status=connected]');
  await click(phone, 'form.join button.primary:enabled');
  await phone.waitForSelector('.table[data-phase=in][data-session=active]', { timeout: 35000 });
  console.log('Permanent seat joined');

  // Replacing a viewer must not end the other person's call. Check the actual
  // receiving tracks on each page, including the GM's view of the player.
  const receive = (page, video, name = '') => page.waitForFunction((wantVideo, peer) => {
    const tile = [...document.querySelectorAll('.tile[data-peer]:not([data-me])')]
      .find(el => !peer || el.querySelector('.nameplate')?.innerText.includes(peer));
    const stream = tile?.querySelector('video')?.srcObject;
    const live = t => t.readyState === 'live' && !t.muted;
    return stream?.getAudioTracks().some(live) && stream.getVideoTracks().some(live) === wantVideo;
  }, {}, video, name);
  await phone.setViewport({ width: 1024, height: 768 });
  await phone.waitForSelector('.table:not(.phone)');
  await Promise.all([receive(gm, true), receive(phone, true)]);
  assert.equal(await phone.$('[data-act=save-data]'), null);
  await click(phone, '[data-act=settings-toggle]');
  await click(phone, '[data-act=settings-data]');
  await phone.waitForSelector('[data-act=save-data]:enabled:checked');
  await Promise.all([receive(gm, false), receive(phone, false)]);
  await click(phone, '[data-act=settings-toggle]');
  await click(phone, '[data-act=save-data]');
  await phone.waitForSelector('[data-act=enable-camera]:enabled');
  await Promise.all([receive(gm, false), receive(phone, true)]);
  await phone.setViewport({ width: 390, height: 820 });
  await phone.waitForSelector('.table.phone');
  console.log('Both sides keep voice in low bandwidth mode. Only remote video resumes automatically.');

  const waiting = page => page.waitForFunction(() =>
    document.querySelector('[data-waiting]')?.innerText.includes('Waiting for GM approval'));
  const admit = async (page, name) => {
    const button = await gm.waitForFunction(who => [...document.querySelectorAll('.join-requests .table-state')]
      .find(row => row.querySelector('strong').innerText.includes(who))?.querySelector('.primary'), {}, name);
    await button.asElement().click();
    await page.waitForSelector('.table[data-phase=in][data-session=active]');
    await receive(page, true, 'GM');
  };
  const guest = await open(guestUrl + '&fake=1&auto=1&name=Temporary');
  await waiting(guest);
  await admit(guest, 'Temporary');
  const spectator = await open(watchUrl + '&fake=1&auto=1&name=Watcher');
  await waiting(spectator);
  await admit(spectator, 'Watcher');
  await receive(gm, true, 'Temporary');

  // A new GM connection asks both temporary links to wait again. Stopping
  // their incoming media must keep the return path for each admission.
  await gm.reload();
  await gm.waitForSelector('.table[data-session=active]');
  await Promise.all([waiting(guest), waiting(spectator), receive(gm, false, 'Pilot')]);
  await gm.waitForFunction(() => document.querySelectorAll('.join-requests .primary').length === 2);
  for (const page of [guest, spectator]) assert.equal(await page.$('.tile[data-peer]:not([data-me])'), null);
  await admit(guest, 'Temporary');
  await receive(gm, true, 'Temporary');
  await waiting(spectator);
  await admit(spectator, 'Watcher');
  await receive(spectator, true, 'Temporary');
  assert.equal(await gm.$('.join-requests'), null);
  console.log('Guest and spectator readmitted independently after GM reload. Audio and video restored.');
  await click(phone, '[data-act=chat-toggle]');
  await phone.waitForSelector('[data-chat-input]:enabled', { visible: true });
  await phone.type('[data-chat-input]', 'Unsent');

  const pc = await open(playerUrl + '&fake=1&auto=1');
  await pc.waitForSelector('[data-seat-status=occupied]', { timeout: 30000 });
  await click(pc, '[data-seat-status=occupied] button:last-child');
  await pc.waitForSelector('[data-left=left]');
  assert.ok(await phone.$('.table[data-phase=in]'));
  await pc.reload();
  await pc.waitForSelector('[data-seat-status=occupied]', { timeout: 30000 });
  await click(pc, '[data-seat-status=occupied] .primary');
  await phone.waitForSelector('[data-seat-status=moved]');
  await pc.waitForSelector('.table[data-phase=in][data-session=active]', { timeout: 35000 });
  assert.equal(await phone.$eval('[data-seat-status=moved] textarea', el => el.value), 'Unsent');
  console.log('Personal seat moved, draft retained');
  for (const p of [pc, gm]) {
    if (await p.$('[data-act=chat-toggle][aria-pressed=false]')) await click(p, '[data-act=chat-toggle]');
    await p.waitForSelector('[data-chat-input]:enabled', { visible: true });
  }
  await pc.type('[data-chat-input]', 'After switch');
  await pc.evaluate(() => {
    const transfer = new DataTransfer();
    transfer.items.add(new File(['sample'], 'draft.txt'));
    document.querySelector('[data-chat-input]').dispatchEvent(new ClipboardEvent('paste', {
      clipboardData: transfer, bubbles: true, cancelable: true,
    }));
  });
  await pc.waitForSelector('[data-chat-paste]');
  assert.equal(await gm.$('[data-chat-item=file]'), null);
  await click(pc, '[data-act=chat-send]');
  await gm.waitForFunction(() => document.querySelector('.chat')?.innerText.includes('After switch'));
  await gm.waitForSelector('[data-chat-item=file]');
  await click(pc, '.delete-action');
  await click(pc, '.delete-confirm .danger');
  await gm.waitForSelector('[data-chat-item=deleted]');
  console.log('New device sends and deletes a captioned file');
} catch (error) {
  // Avoid printing invitation fragments on failed navigation.
  console.error(error.name, error.message.split('\n')[0].split('#')[0].slice(0, 120));
  process.exitCode = 1;
} finally {
  server?.httpServer.close();
  await browser.close();
}
