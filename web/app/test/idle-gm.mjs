// Disposable GM workspace and real UI, with no external signalling or media devices.
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import puppeteer from 'puppeteer-core';

const server = await createServer({
  server: { host: '127.0.0.1', port: 5438, strictPort: true },
  plugins: [{
    name: 'local-table',
    transformIndexHtml() {
      return [{
        tag: 'script', attrs: { type: 'module' }, injectTo: 'head',
        children: `
          import { Room } from '/src/rtc/room.ts';
          window.localRoom = true;
          Room.prototype.join = async function () {
            window.testRoom = this;
            this.status = 'connected';
            this.onChange();
            this.onTick();
            this.localTick = setInterval(() => this.onTick(), 1000);
          };
          const leave = Room.prototype.leave;
          Room.prototype.leave = async function () {
            clearInterval(this.localTick);
            return leave.call(this);
          };
        `,
      }];
    },
  }],
});
let browser;
try {
  await server.listen();
  const base = server.resolvedUrls.local[0];
  browser = await puppeteer.launch({
    executablePath: process.env.CHROME || '/usr/bin/chromium',
    args: process.env.NO_SANDBOX ? ['--no-sandbox'] : [],
  });
  const errors = [];
  const localPage = async () => {
    const page = await browser.newPage();
    page.on('pageerror', e => errors.push(e.message));
    await page.setRequestInterception(true);
    page.on('request', r => /^https?:/.test(r.url()) && !r.url().startsWith(base) ? r.abort() : r.continue());
    return page;
  };
  const page = await localPage();
  const wait = selector => page.waitForSelector(selector, { visible: true, timeout: 15_000 }).catch(error => {
    assert.deepEqual(errors, []);
    throw error;
  });
  const act = async name => (await wait(`[data-act="${name}"]:enabled`)).click();
  const add = async (selector, name) => {
    await wait(selector);
    await page.type(selector, name);
    await page.keyboard.press('Enter');
  };
  const record = () => page.evaluate(() => JSON.parse(localStorage.getItem('table.gm.live')));
  await page.goto(base + '#store=test&fake=1');
  assert.equal(await page.evaluate(() => window.localRoom), true);
  await add('[data-section=new-game] input', 'Disposable');
  await add('[aria-label="New player’s name"]', 'Ann');
  const player = '[data-player=Ann] [data-link]';
  const link = () => page.$eval(player, el => el.dataset.link);
  const changed = old => page.waitForFunction((s, v) => {
    const next = document.querySelector(s)?.dataset.link;
    return next && next !== v;
  }, {}, player, old);
  await wait(player);
  const first = await link();
  assert.ok(first.includes('pin=') && first.includes('sig=') && first.includes('secret='));
  await page.click('[aria-label="More for Ann"]');
  await act('new-link');
  await changed(first);
  const latest = await link();
  assert.ok(latest.includes('rev=2') && latest.includes('sig='));
  await page.reload();
  await wait(player);
  assert.equal(await link(), latest);
  console.log('The first invitation and its replacement include persisted seat credentials.');

  const idle = '.table[data-session=idle]';
  const active = '.table[data-session=active]';
  await act('join-table');
  await wait(idle);
  assert.equal((await record()).startedAt, null);
  assert.equal(await page.$('[data-act=show-menu], [data-act=music-menu], [data-act=end], .timer'), null);
  await wait('[data-act=chat-toggle]');
  await wait('[data-act=files-toggle]');
  await page.reload();
  await wait(idle);
  await act('table-start');
  await wait(active);
  await wait('[data-act=music-menu]');
  await wait('[data-act=show-menu]');
  const started = (await record()).startedAt;
  assert.ok(started);
  await page.reload();
  await wait(active);
  assert.equal((await record()).startedAt, started);
  await wait('[data-chat-recovery]');
  await page.click('[data-chat-recovery] button');
  assert.equal(await page.$('[data-chat-recovery]'), null);
  await act('end');
  await act('end-yes');
  await wait(idle);
  assert.equal((await record()).startedAt, null);
  await act('open-settings');
  await act('start-session');
  await wait(active);
  await act('open-settings');
  await act('end-session');
  await act('end-session-yes');
  await act('leave-table');
  await wait('[data-act=join-table]');
  assert.equal(await record(), null);
  console.log('Joining, reloading, starting and ending keep the table distinct from the session.');

  // A new invitation works at an empty table, with no GM admission or prior visit.
  const phone = await localPage();
  await phone.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await phone.goto(latest + '&fake=1&auto=1');
  await phone.waitForSelector('.table.phone[data-session=checking]');
  await page.bringToFront();

  await act('start-session');
  await wait(active);
  await page.evaluate(() => {
    const key = 'table.gm.live';
    const old = JSON.parse(localStorage.getItem(key));
    // Simulate a previous evening, including the timestamps of any earlier End.
    for (const k of Object.keys(localStorage)) {
      if (k.startsWith('table.clock.')) localStorage.removeItem(k);
    }
    old.aliveAt = Date.now() - 125_000;
    old.startedAt = old.aliveAt - 60_000;
    localStorage.setItem(key, JSON.stringify(old));
  });
  await page.reload();
  await wait('.table[data-session=checking]');
  assert.equal(await page.$('[data-act=table-start], [data-act=end], .timer'), null);
  await wait(idle);
  assert.equal((await record()).startedAt, null);
  console.log('A stale heartbeat with no remaining players returns to an idle table.');

  await phone.bringToFront();
  await phone.waitForSelector(idle + ' [data-gm-away]', { visible: true });
  await phone.waitForSelector('[data-act=files-toggle]', { visible: true });
  await phone.click('[data-act=chat-toggle]');
  await phone.waitForSelector('[data-chat-input]:enabled', { visible: true });
  await phone.type('[data-chat-input]', 'Keep my draft');
  await phone.tap('[data-act=panel-close]');
  await phone.waitForSelector('[data-chat-input]', { hidden: true });
  await phone.tap('[data-act=files-toggle]');
  await phone.waitForSelector('[data-act=files-browser]', { visible: true });
  await phone.tap('[data-act=panel-close]');
  await phone.tap('[data-act=chat-toggle]');
  await phone.waitForSelector('[data-chat-input]:enabled', { visible: true });
  assert.equal(await phone.$eval('[data-chat-input]', el => el.value), 'Keep my draft');
  // Simulate a connected GM and a request that never reaches the GM's page.
  await phone.evaluate(async () => {
    const { make } = await import('/src/protocol/messages.ts');
    const room = window.testRoom;
    const params = new URLSearchParams(location.hash.slice(1));
    const gm = params.get('gm');
    room.peers.set(gm, { id: gm, uuid: 'local-gm', name: 'GM', stream: new MediaStream(), link: 'ok' });
    room.onMessage(make(gm, {
      t: 'roster', startedAt: Date.now(), gmName: 'GM',
      people: [{ id: params.get('id'), name: 'Ann', role: 'player' }],
    }), 'local-gm');
    room.trySend = msg => msg.t === 'say';
  });
  await phone.waitForSelector('.table.phone[data-session=active]');
  await phone.tap('[data-act=chat-send]');
  await phone.waitForSelector('.chat [data-chat-unconfirmed]', { visible: true, timeout: 10_000 });
  await phone.tap('[data-act=panel-close]');
  await phone.waitForSelector('.banner [data-chat-unconfirmed]', { visible: true });
  await phone.tap('[data-chat-unconfirmed] button');
  await phone.waitForSelector('[data-chat-unconfirmed]', { hidden: true });
  assert.equal(await phone.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  await phone.close();
  await page.bringToFront();
  console.log('A new seat can join an empty table on a phone and use chat and files.');

  await act('table-start');
  await wait(active);
  await act('open-settings');
  await act('reset-links');
  await act('reset-links-yes');
  await wait('[data-act=join-table]');
  await changed(latest);
  assert.equal(await record(), null);
  assert.deepEqual(errors, []);
  console.log('Resetting links closes the running table.');
} finally {
  await browser?.close();
  await server.close();
}
