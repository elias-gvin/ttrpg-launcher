// Run from web/app with CHROME pointing to a local Chromium executable.
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import puppeteer from 'puppeteer-core';

const server = await createServer({ server: { host: '127.0.0.1', port: 5426, strictPort: true } });
let browser;
try {
  await server.listen();
  const base = server.resolvedUrls.local[0];
  browser = await puppeteer.launch({
    executablePath: process.env.CHROME || '/usr/bin/chromium',
    args: process.env.NO_SANDBOX ? ['--no-sandbox'] : [],
  });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.setRequestInterception(true);
  page.on('request', r => /^https?:/.test(r.url()) && !r.url().startsWith(base) ? r.abort() : r.continue());
  await page.goto(base + '#store=test');
  const name = '[data-section=new-game] input';
  await page.waitForSelector(name);
  await page.type(name, 'Disposable');
  await page.keyboard.press('Enter');
  const copy = '[data-section=record-all] [data-link]';
  await page.waitForSelector(copy);
  await page.evaluate(() => { navigator.clipboard.writeText = async () => { throw new Error('blocked'); }; });
  await page.click(copy);
  await page.waitForSelector('.manual-copy input');
  assert.equal(await page.$eval('.manual-copy input', el => el.value), await page.$eval(copy, el => el.dataset.link));
  console.log('Clipboard denial offers the correct recording URL.');

  await page.evaluate(() => import('/test/isolated.jsx').then(() => window.mountBoard(true)));
  await page.waitForFunction(() => window.saved && JSON.parse(window.saved).elements.length === 1);
  await page.evaluate(() => { window.diskFull = true; });
  await page.click('[data-testid=toolbar-rectangle]');
  await page.mouse.move(230, 216);
  await page.mouse.down();
  await page.mouse.move(390, 320, { steps: 6 });
  await page.mouse.up();
  await page.waitForSelector('[data-board-note] button');
  await page.evaluate(() => { window.diskFull = false; });
  await page.click('[data-board-note] button');
  await page.waitForFunction(() => JSON.parse(window.saved).elements.length === 2);
  await page.evaluate(() => window.mountBoard(false));
  await page.waitForSelector('[data-board]', { hidden: true });
  await page.evaluate(() => window.mountBoard(true));
  await page.waitForSelector('[data-board][data-els="2"]');
  // Give an accidental second import time to autosave.
  await new Promise(resolve => setTimeout(resolve, 1600));
  assert.equal(await page.evaluate(() => JSON.parse(window.saved).elements.length), 2);
  console.log('Imported board survives save failure, retry and remount.');

  await page.evaluate(() => window.showChat(true));
  await page.waitForSelector('[data-chat-to]');
  await page.select('[data-chat-to]', 'a');
  await page.type('[data-chat-input]', 'secret');
  await page.evaluate(() => {
    const dt = new DataTransfer();
    dt.items.add(new File(['x'], 'test.txt'));
    document.querySelector('[data-chat-input]').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true }));
    window.showChat(false);
  });
  await page.waitForSelector('[data-act=chat-paste-send]:disabled');
  await page.keyboard.press('Enter');
  assert.deepEqual(await page.evaluate(() => [window.calls, document.querySelector('[data-chat-input]').value,
    document.querySelector('[data-chat-to]').value]), [[], 'secret', 'a']);
  await page.evaluate(() => window.showChat(true));
  await page.waitForSelector('[data-act=chat-send]:enabled');
  await page.keyboard.press('Enter');
  assert.deepEqual(await page.evaluate(() => window.calls), [{ draft: { kind: 'text', text: 'secret' }, to: 'a' }]);
  await page.type('[data-chat-input]', '/br d20');
  await page.waitForSelector('[data-act=chat-paste-send]:disabled');
  assert.ok(await page.$eval('[data-act=chat-attach]', el => el.disabled));
  console.log('Draft and pending attachment keep their audience. Rolls block attachments.');

  await page.evaluate(() => window.recordMusic());
  await page.waitForFunction(() => document.querySelector('[data-rec=music] audio')?.srcObject);
  assert.ok(await page.evaluate(() => {
    const audio = document.querySelectorAll('[data-rec=music] audio');
    return audio.length === 1 && audio[0].srcObject === window.music;
  }));
  assert.deepEqual(errors, []);
  console.log('The music-only output excludes participant and screen streams.');
} finally {
  await browser?.close();
  await server.close();
}
