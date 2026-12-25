// Real Chromium extension and tab audio. Only the table's network transport is stubbed.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { createServer } from 'vite';
import puppeteer from 'puppeteer-core';

const desktop = process.argv.includes('--desktop');
if (desktop && (!process.env.HOME?.startsWith('/tmp/ninja-audio-') ||
    process.env.PULSE_SERVER !== 'unix:' + process.env.HOME + '/pulse/native')) {
  throw Error('Run python3 test/linux-music/run.py --desktop in a private audio session');
}
const profile = desktop ? resolve(process.env.HOME, 'chromium') : undefined;

const server = await createServer({
  server: { watch: null, hmr: false, host: '127.0.0.1', port: 5473, strictPort: true },
  plugins: [{
    name: 'local-table',
    transformIndexHtml() {
      return [{
        tag: 'script', attrs: { type: 'module' }, injectTo: 'head',
        children: `
          import { Room } from '/src/rtc/room.ts';
          Room.prototype.join = async function () {
            this.status = 'connected';
            this.onChange();
            this.onTick();
          };
          Room.prototype.shareMusic = async function (stream) { this.localMusic = stream; window.musicOutput = stream; };
        `,
      }];
    },
  }],
});
let browser, gm, popup;
try {
  await server.listen();
  const base = server.resolvedUrls.local[0];
  browser = await puppeteer.launch({
    executablePath: process.env.CHROME || '/usr/bin/chromium',
    pipe: true, enableExtensions: true, userDataDir: profile, ignoreDefaultArgs: ['--mute-audio'],
    args: ['--autoplay-policy=no-user-gesture-required', ...(process.env.NO_SANDBOX ? ['--no-sandbox'] : [])],
  });
  const extension = await browser.installExtension(resolve('../chromium-music'));
  if (desktop) await browser.defaultBrowserContext().overridePermissions(base, ['microphone']);
  gm = await browser.newPage();
  gm.setDefaultTimeout(10000);
  gm.on('pageerror', e => console.error(e));
  await gm.setRequestInterception(true);
  gm.on('request', r => /^https?:/.test(r.url()) && !r.url().startsWith(base) ? r.abort() : r.continue());
  await gm.goto(base + '#store=test&fake=1');
  const game = await gm.waitForSelector('[data-section=new-game] input');
  await game.type('Music test');
  await gm.keyboard.press('Enter');
  await (await gm.waitForSelector('[data-act=start-session]:enabled')).click();
  await gm.waitForFunction(() => !!window.ttrpgMusic);
  const showPopup = async page => {
    await page.bringToFront();
    await page.triggerExtensionAction(extension);
    const target = await browser.waitForTarget(t => t.url().endsWith('/popup.html'), { timeout: 5000 });
    popup = await target.asPage();
    popup.setDefaultTimeout(6000);
  };
  if (desktop) await checkDesktop(gm, () => showPopup(gm), extension);
  else await checkTab();

  async function checkTab() {
    await showPopup(gm);
    await popup.waitForFunction(() => document.querySelector('#status')?.textContent.includes('music tab'));
    await popup.close();
    const music = await browser.newPage();
    await music.setRequestInterception(true);
    music.on('request', req => req.respond({ status: 200, contentType: 'text/html', body: '<title>Private title</title>' }));
    await music.goto('https://player.test/');
    await music.evaluate(async () => {
      const ctx = new AudioContext();
      const tone = ctx.createOscillator();
      const gain = ctx.createGain();
      gain.gain.value = 0.02;
      tone.connect(gain).connect(ctx.destination);
      window.tone = tone;
      tone.start();
      await ctx.resume();
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 32;
      const player = window.player = document.createElement('audio');
      window.position = 12;
      Object.defineProperties(player, {
        paused: { get: () => !!(window.ended || window.paused) },
        ended: { get: () => window.ended === true },
        currentTime: { get: () => window.position },
      });
      document.body.append(player);
      navigator.mediaSession.metadata = new MediaMetadata({
        title: 'Moonrise', artist: 'Example', album: 'Test album',
        artwork: [{ src: canvas.toDataURL('image/jpeg'), sizes: '32x32' }],
      });
    });
    const open = async () => {
      await showPopup(music);
      await popup.waitForSelector('form:not([hidden])');
    };
    await open();
    assert.match(await popup.$eval('#status', el => el.textContent), /Moonrise/);
    await popup.click('form button');
    await popup.waitForSelector('#stop:not([hidden])');
    await gm.waitForSelector('.music-art');
    assert.match(await gm.$eval('.music-art', el => el.src), /^data:image\/jpeg;base64,/);
    assert.match(await gm.$eval('.music-caption', el => el.textContent), /Moonrise.*Example.*Test album/);
    await gm.evaluate(async () => {
      const ctx = new AudioContext();
      const audio = document.querySelector('audio[data-music-sound]');
      const analyser = ctx.createAnalyser();
      ctx.createMediaStreamSource(audio.srcObject).connect(analyser);
      await ctx.resume();
      window.signal = () => {
        const samples = new Float32Array(analyser.fftSize);
        analyser.getFloatTimeDomainData(samples);
        return samples.some(sample => Math.abs(sample) > 0.001);
      };
    });
    await gm.waitForFunction(() => window.signal(), { polling: 120 });
    console.log('Captured tab audio and read the first track and cover.');
    await popup.close();
    await gm.bringToFront();
    await gm.evaluate(() => {
      const api = window.ttrpgMusic;
      const accept = api.track;
      window.playbackUpdates = [];
      api.track = (token, track) => {
        window.playbackUpdates.push(track);
        return accept(token, track);
      };
    });
    await music.evaluate(() => { window.position = 0.1; });
    await gm.waitForFunction(() => window.playbackUpdates.some(t => t.movement === 'jump' &&
      t.previousPositionMs === 12000 && t.positionMs === 100));
    await music.evaluate(() => {
      window.position = 62;
      window.player.dispatchEvent(new Event('seeked'));
    });
    await gm.waitForFunction(() => window.playbackUpdates.some(t => t.movement === 'seek' && t.positionMs === 62000));
    await music.evaluate(() => { window.paused = true; window.player.dispatchEvent(new Event('pause')); });
    await gm.waitForFunction(() => window.playbackUpdates.at(-1)?.state === 'paused');
    await music.evaluate(() => { window.paused = false; window.player.dispatchEvent(new Event('play')); });
    await gm.waitForFunction(() => window.playbackUpdates.at(-1)?.state === 'playing');
    assert.equal(await gm.$('.music-title[data-overflow]'), null);
    await music.evaluate(() => { window.ended = true; });
    await gm.waitForFunction(() => window.playbackUpdates.some(track => track.state === 'ended'));
    await gm.waitForSelector('.music-caption', { hidden: true });
    assert.ok(await gm.evaluate(() => window.signal() && !!document.querySelector('[data-music-bar]')));
    // Some web players create a new media element even for the same song.
    await music.evaluate(() => {
      const replacement = document.createElement('audio');
      Object.defineProperties(replacement, {
        paused: { get: () => false }, ended: { get: () => false }, currentTime: { get: () => 0 },
      });
      window.player.replaceWith(replacement);
      window.player = replacement;
      replacement.dispatchEvent(new Event('play'));
    });
    await gm.waitForFunction(() => window.playbackUpdates.at(-1)?.state === 'playing' &&
      window.playbackUpdates.at(-1)?.movement === 'item');
    await gm.waitForFunction(async () => {
      async function read(dir) {
        for await (const [name, handle] of dir) {
          if (handle.kind === 'directory') {
            if (await read(handle)) return true;
          } else if (name.endsWith('.jsonl')) {
            const rows = (await (await handle.getFile()).text()).trim().split('\n').filter(Boolean)
              .map(JSON.parse).filter(e => e.type === 'music' && e.version === 2 && e.action === 'observe');
            if (rows.some(e => e.movement === 'seek' && e.positionMs === 62000) &&
                rows.some(e => e.movement === 'jump') && rows.some(e => e.state === 'paused') &&
                rows.some(e => e.state === 'ended') && rows.at(-1)?.state === 'playing' &&
                rows.every(e => !('repeat' in e) && !e.track?.artwork)) return true;
          }
        }
        return false;
      }
      return read(await navigator.storage.getDirectory());
    });
    console.log('Persisted a jump, seek, pause, resume, end and new play without claiming a repeat.');
    await gm.waitForFunction(() => document.querySelector('.music-title')?.textContent === 'Moonrise');
    const longTitle = 'A title long enough to scroll across the music player while the table hears the same track';
    await music.evaluate(title => { navigator.mediaSession.metadata = new MediaMetadata({ title }); }, longTitle);
    await gm.waitForSelector('.music-title[data-overflow]');
    assert.equal(await gm.$eval('.music-title', el => el.textContent), longTitle);
    assert.equal(await gm.$eval('.music-title > span', el => getComputedStyle(el).animationName), 'music-title-scroll');
    await gm.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
    assert.equal(await gm.$eval('.music-title > span', el => getComputedStyle(el).animationName), 'none');
    await gm.emulateMediaFeatures([]);
    await music.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 48;
      const src = canvas.toDataURL('image/jpeg');
      const decode = Image.prototype.decode;
      Image.prototype.decode = async function () {
        await decode.call(this);
        if (this.src === src) await new Promise(resolve => { window.releaseCover = resolve; });
      };
      navigator.mediaSession.metadata = new MediaMetadata({ title: 'Slow cover', artwork: [{ src }] });
    });
    await music.waitForFunction(() => !!window.releaseCover);
    await gm.waitForFunction(() => document.querySelector('.music-title')?.textContent === 'Slow cover', { timeout: 1000 });
    assert.equal(await gm.$('.music-art'), null);
    await music.evaluate(() => { navigator.mediaSession.metadata = new MediaMetadata({ title: 'After slow cover' }); });
    await gm.waitForFunction(() => document.querySelector('.music-title')?.textContent === 'After slow cover', { timeout: 2800 });
    await music.evaluate(() => window.releaseCover());
    // Give the old decode time to return. Its cover belongs to the preceding track.
    await new Promise(resolve => setTimeout(resolve, 300));
    assert.equal(await gm.$('.music-art'), null);
    // Fail the metadata reader while keeping the same document, capture and GM mix alive.
    await music.evaluate(() => {
      Object.defineProperty(navigator.mediaSession, 'metadata', {
        configurable: true, get() { throw new Error('test failure reading metadata'); },
      });
    });
    await gm.waitForSelector('.music-caption', { hidden: true });
    if (process.env.LONG_MUSIC_TEST) {
      for (let seconds = 5; seconds <= 35; seconds += 5) {
        await new Promise(resolve => setTimeout(resolve, 5000));
        assert.ok(await gm.evaluate(() => window.signal() && !document.querySelector('.music-caption')));
        console.log(`Tab audio still present after ${seconds}s without metadata.`);
      }
    }
    await gm.waitForFunction(() => window.signal() && !!document.querySelector('[data-music-bar]'), { polling: 120 });
    // Drop exactly one update between the extension and the table. The track
    // then remains unchanged, so only a delivery retry can restore the title.
    await gm.evaluate(() => {
      const api = window.ttrpgMusic;
      const accept = api.track;
      api.track = (token, track) => {
        if (track.title !== 'Next song') return accept(token, track);
        api.track = accept;
        window.missedTitle = true;
        return false;
      };
    });
    await music.evaluate(() => {
      delete navigator.mediaSession.metadata;
      navigator.mediaSession.metadata = new MediaMetadata({ title: 'Next song' });
    });
    await gm.waitForFunction(() => document.querySelector('.music-caption')?.textContent === 'Next song', { polling: 120 });
    assert.ok(await gm.evaluate(() => window.missedTitle && window.signal()));
    assert.equal(await gm.$('.music-art'), null);
    await music.evaluate(() => {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: 'Bad cover', artwork: [{ src: 'data:image/png;base64,AAAA' }],
      });
    });
    await gm.waitForFunction(() => document.querySelector('.music-caption')?.textContent === 'Bad cover');
    assert.equal(await gm.$('.music-art'), null);
    await gm.waitForFunction(() => window.signal());
    await music.evaluate(() => { navigator.mediaSession.metadata = null; });
    await gm.waitForSelector('.music-caption', { hidden: true });
    assert.equal(await gm.$eval('.music-name', el => el.textContent), 'Tab music');
    await music.evaluate(() => window.tone.stop());
    await gm.click('[data-act=music-stop-bar]');
    await gm.waitForSelector('[data-music-bar]', { hidden: true });
    await music.evaluate(() => {
      const cover = document.createElement('canvas').toDataURL('image/jpeg');
      navigator.mediaSession.metadata = new MediaMetadata({ title: 'Private song', artwork: [{ src: cover }] });
    });
    await gm.evaluate(() => { window.playbackUpdates = []; });
    await open();
    await popup.click('#details');
    await popup.click('form button');
    await popup.waitForSelector('#stop:not([hidden])');
    await gm.waitForSelector('.music-art');
    assert.ok(await gm.evaluate(() => window.playbackUpdates.some(t => t?.artwork) &&
      window.playbackUpdates.every(t => !t || Object.keys(t).every(k => k === 'artwork'))));
    await popup.click('#stop');
    await gm.waitForSelector('[data-music-bar]', { hidden: true });
    console.log('Cover-only sharing sent no title, position or player state.');
    await open();
    await popup.click('#details');
    await popup.click('#cover');
    await popup.click('form button');
    await popup.waitForSelector('#stop:not([hidden])');
    await gm.waitForSelector('[data-music-bar]');
    assert.equal(await gm.$('.music-caption'), null);
    await popup.close();
    await gm.bringToFront();
    await music.goto('https://player.test/other');
    await gm.waitForSelector('[data-music-bar]', { hidden: true });
    await open();
    assert.doesNotMatch(await popup.$eval('#status', el => el.textContent), /Private title/);
    await popup.click('form button');
    await popup.waitForSelector('#stop:not([hidden])');
    await popup.click('#stop');
    await gm.bringToFront();
    await gm.waitForSelector('[data-music-bar]', { hidden: true });
    console.log('Chromium tab audio, covers, track changes, audio only, navigation and both stops passed.');
  }
} catch (error) {
  console.error('Targets', browser?.targets().map(t => t.url().split('#')[0]));
  for (const page of [popup, gm]) if (page && !page.isClosed()) console.error((await page.evaluate(() => document.body.innerText)).slice(0, 350));
  throw error;
} finally {
  await browser?.close();
  await server.close();
}

async function checkDesktop(gm, open, extension) {
  const expectTone = hz => gm.waitForFunction(f => window.tonePlaying(f), { polling: 120 }, hz);
  const player = (action, ...args) => execFileSync('dbus-send', ['--session', '--print-reply', '--dest=org.mpris.MediaPlayer2.vlc',
    '/org/mpris/MediaPlayer2', 'org.mpris.MediaPlayer2.Player.' + action, ...args]);
  const next = () => player('Next');
  const share = async () => {
    await open();
    await popup.waitForSelector('form:not([hidden])');
    assert.equal(await popup.$eval('form button', el => el.textContent), 'Share details');
    await popup.click('form button');
    await popup.waitForFunction(() => document.querySelector('#status').textContent !== 'Connecting…');
    return popup.$eval('#status', el => el.textContent);
  };
  await gm.click('[data-act=music-menu]');
  await gm.waitForFunction(() => [...document.querySelectorAll('[data-act=music-device]')]
    .some(el => el.textContent === 'TTRPG Music'));
  await gm.evaluate(() => [...document.querySelectorAll('[data-act=music-device]')]
    .find(el => el.textContent === 'TTRPG Music').click());
  await gm.waitForFunction(() => !!window.musicOutput);
  await gm.evaluate(async () => {
    const ctx = new AudioContext();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 8192;
    const stream = window.musicOutput;
    ctx.createMediaStreamSource(stream).connect(analyser);
    await ctx.resume();
    window.tonePlaying = hz => {
      const bins = new Float32Array(analyser.frequencyBinCount);
      analyser.getFloatFrequencyData(bins);
      return stream === window.musicOutput && stream.active &&
        bins[Math.round(hz * analyser.fftSize / ctx.sampleRate)] > -60;
    };
  });
  await expectTone(440);
  assert.doesNotMatch(await share(), /Sharing desktop/);
  await popup.close();
  await expectTone(440);
  console.log('Dedicated music input works before installing the native host.');
  execFileSync('python3', ['../linux-music/register.py', extension.id, '--profile', profile]);
  assert.match(await share(), /Sharing desktop/);
  await popup.close();
  await gm.waitForSelector('.music-caption');
  assert.match(await gm.$eval('.music-caption', el => el.textContent), /First.*Lab.*Test album/);
  await gm.evaluate(() => {
    window.desktopReadings = [];
    const api = window.ttrpgMusic;
    const accept = api.track;
    api.track = (token, reading) => {
      window.desktopReadings.push(reading);
      return accept(token, reading);
    };
  });
  player('Seek', 'int64:1000000');
  await gm.waitForFunction(() => window.desktopReadings.some(r => r.movement === 'seek' && r.positionMs >= 0));
  player('Pause');
  await gm.waitForFunction(() => window.desktopReadings.at(-1)?.state === 'paused');
  player('Play');
  await gm.waitForFunction(() => window.desktopReadings.at(-1)?.state === 'playing');
  await expectTone(440);
  console.log('VLC reported a seek, pause and resumed playback.');
  player('Stop');
  await gm.waitForSelector('.music-caption', { hidden: true });
  assert.ok(await gm.$('[data-music-bar]'));
  await gm.waitForFunction(async () => {
    async function read(dir) {
      for await (const [name, handle] of dir) {
        if (handle.kind === 'directory') {
          if (await read(handle)) return true;
        } else if (name.endsWith('.jsonl')) {
          const text = await (await handle.getFile()).text();
          for (const line of text.split('\n').filter(Boolean)) {
            const event = JSON.parse(line);
            if (event.type === 'music' && event.version === 2 && event.action === 'observe' && event.state === 'stopped' && event.offsetMs >= 0) return true;
          }
        }
      }
      return false;
    }
    return read(await navigator.storage.getDirectory());
  });
  player('Play');
  await expectTone(440);
  await gm.waitForFunction(() => document.querySelector('.music-caption')?.textContent.includes('First'));
  console.log('The table logged VLC’s track stop and played it again on the same stream.');
  next();
  await expectTone(554);
  await gm.waitForSelector('.music-art');
  assert.match(await gm.$eval('.music-caption', el => el.textContent), /Second/);
  assert.match(await gm.$eval('.music-art', el => el.src), /^data:image\/jpeg;base64,/);
  console.log('Native Messaging delivered MPRIS updates and a local VLC cover.');
  // A second output on the same virtual sink makes attribution ambiguous.
  const second = spawn('paplay', ['--device=ttrpg.music.sink', '--volume=0', resolve(process.env.HOME, '920.wav')]);
  try {
    await gm.waitForSelector('.music-caption', { hidden: true, timeout: 3000 });
    await expectTone(554);
  } finally { second.kill(); }
  await gm.waitForSelector('.music-art');
  console.log('Ambiguous routing cleared the track and restored it when VLC was the only source again.');
  await open();
  await popup.waitForSelector('#stop:not([hidden])');
  await popup.click('#stop');
  await gm.waitForSelector('.music-caption', { hidden: true });
  await expectTone(554);
  next();
  await expectTone(660);
  assert.equal(await gm.$('.music-art'), null);
  assert.match(await share(), /Sharing desktop/);
  await popup.close();
  await gm.waitForFunction(() => document.querySelector('.music-caption')?.textContent.includes('Third'));
  await browser.uninstallExtension(extension);
  await gm.waitForSelector('.music-caption', { hidden: true, timeout: 25000 });
  await expectTone(660);
  console.log('Detaching, reconnecting and uninstalling the extension left the same music stream active.');
}
