// Local Chromium, camera shots from a canvas, real WebRTC and MediaRecorder.
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import puppeteer from 'puppeteer-core';

const server = await createServer({ server: { watch: null, hmr: false, host: '127.0.0.1', port: 5458, strictPort: true } });
let browser;
const assets = [];
try {
  await server.listen();
  const base = server.resolvedUrls.local[0];
  browser = await puppeteer.launch({
    executablePath: process.env.CHROME || '/usr/bin/chromium',
    args: ['--enable-unsafe-swiftshader', ...(process.env.NO_SANDBOX ? ['--no-sandbox'] : [])],
  });
  const page = await browser.newPage();
  page.on('console', message => { if (message.type() === 'error') console.error(message.text()); });
  page.on('pageerror', error => console.error(error));
  await page.setRequestInterception(true);
  page.on('request', request => {
    if (request.url().includes('/camera-segmentation/')) assets.push(request.url());
    if (request.url() === base) void request.respond({ contentType: 'text/html', body: '<body></body>' });
    else if (request.url() === base + 'favicon.ico') void request.respond({ status: 204 });
    else if (request.url().startsWith(base) || !request.url().startsWith('http')) void request.continue();
    else void request.abort();
  });
  await page.goto(base);
  const result = await page.evaluate(async () => {
    const {processCamera} = await import('/src/rtc/cameraBackground.ts');
    const drawing = document.createElement('canvas');
    drawing.width = 320;
    drawing.height = 180;
    const pen = drawing.getContext('2d');
    const paint = () => {
      pen.fillStyle = '#00dc00';
      pen.fillRect(0, 0, 320, 180);
      pen.fillStyle = '#ee0000';
      pen.fillRect(128, 45, 70, 95);
    };
    paint();
    setInterval(paint, 40);
    const raw = drawing.captureStream(24).getVideoTracks()[0];
    const background = document.createElement('canvas');
    const fill = background.getContext('2d');
    fill.fillStyle = '#2040e0';
    fill.fillRect(0, 0, background.width, background.height);
    const image = new File([await new Promise(resolve => background.toBlob(resolve))], 'blue.png', {type: 'image/png'});
    const args = [new AbortController().signal, message => { throw Error(message); }];
    const processed = await processCamera(raw, {mode: 'green', image}, ...args);
    const makeVideo = async stream => {
      const video = document.createElement('video');
      video.muted = true;
      video.srcObject = stream;
      await video.play();
      return video;
    };
    const pixels = video => {
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      ctx.drawImage(video, 0, 0, 300, 150);
      return [[30, 30], [150, 70]].map(([x,y]) => [...ctx.getImageData(x,y,1,1).data].slice(0,3));
    };
    const sender = new RTCPeerConnection(), receiver = new RTCPeerConnection();
    const publish = sender.addTrack(raw);
    const received = new Promise(resolve => { receiver.ontrack = event => resolve(new MediaStream([event.track])); });
    const describe = async (from, to) => {
      const complete = new Promise(resolve => { from.onicecandidate = event => { if (!event.candidate) resolve(); }; });
      await from.setLocalDescription();
      await complete;
      await to.setRemoteDescription(from.localDescription);
    };
    await describe(sender, receiver);
    await describe(receiver, sender);
    const stream = await received;
    const remote = await makeVideo(stream);
    const rawPixels = pixels(remote);
    await publish.replaceTrack(processed.track);
    await new Promise(resolve => setTimeout(resolve, 750));
    const sentPixels = pixels(remote);
    const recording = new MediaRecorder(stream);
    const blob = new Promise(resolve => { recording.ondataavailable = event => resolve(event.data); });
    recording.start();
    await new Promise(resolve => setTimeout(resolve, 750));
    recording.stop();
    const recorded = document.createElement('video');
    recorded.muted = true;
    const clip = URL.createObjectURL(await blob);
    recorded.src = clip;
    await recorded.play();
    const recordedPixels = pixels(recorded);
    URL.revokeObjectURL(clip);

    processed.setEnabled(false);
    let mutedPixels = pixels(remote);
    for (let i = 0; i < 10 && mutedPixels.flat().some(channel => channel > 45); i++) {
      await new Promise(resolve => setTimeout(resolve, 200));
      mutedPixels = pixels(remote);
    }
    processed.close();
    const sourceStillLive = raw.readyState === 'live';
    sender.close();
    receiver.close();

    const segmented = await processCamera(raw, {mode: 'image', image}, ...args);
    const masked = await makeVideo(new MediaStream([segmented.track]));
    const maskedPixels = pixels(masked);
    segmented.close();
    const blurred = await processCamera(raw, {mode: 'blur'}, ...args);
    const softened = await makeVideo(new MediaStream([blurred.track]));
    const blurPixels = pixels(softened);
    blurred.close();
    raw.stop();
    return {rawPixels, sentPixels, recordedPixels, mutedPixels, sourceStillLive, maskedPixels, blurPixels};
  });
  const red = ([r,g,b]) => r > 165 && g < 55 && b < 55;
  const green = ([r,g,b]) => g > 155 && r < 55 && b < 55;
  const blue = ([r,g,b]) => b > 155 && r < 90 && g < 115;
  assert.ok(green(result.rawPixels[0]), JSON.stringify(result));
  for (const key of ['sentPixels', 'recordedPixels']) {
    assert.ok(blue(result[key][0]) && red(result[key][1]), JSON.stringify(result));
  }
  assert.ok(result.mutedPixels.flat().every(channel => channel < 45), JSON.stringify(result));
  assert.equal(result.sourceStillLive, true);
  assert.ok(result.maskedPixels.every(blue), JSON.stringify(result));
  assert.ok(green(result.blurPixels[0]), JSON.stringify(result));
  assert.ok(assets.some(url => url.endsWith('.tflite')));
  assert.ok(assets.some(url => url.endsWith('.wasm')));
  assert.ok(assets.every(url => url.startsWith(base)));
  console.log('Green-screen compositing reached the remote video and recording. Image and blur loaded the local model.');

  await page.evaluate(() => import('/test/camera-background.jsx').then(fixture => fixture.setup()));
  const selectedMode = '[aria-label="Camera preview"] select';
  await page.waitForSelector(selectedMode);
  await page.select(selectedMode, 'green');
  await page.waitForFunction(() => [...document.querySelectorAll('button')].some(b => b.textContent === 'Apply to camera' && !b.disabled));
  assert.equal(await page.evaluate(() => window.fixture.stream.getVideoTracks()[0] === window.fixture.video), true);
  await page.evaluate(() => [...document.querySelectorAll('button')].find(b => b.textContent === 'Apply to camera').click());
  await page.waitForFunction(() => window.call.cameraBackground.mode === 'green');
  const lifecycle = await page.evaluate(async () => {
    const {stream, video, mic, holdDevice, unmount} = window.fixture;
    const sent = () => stream.getVideoTracks()[0];
    const firstOutput = sent();
    const firstPrivate = window.call.camTrack;
    const applied = firstOutput !== video && firstPrivate !== firstOutput && firstPrivate.readyState === 'live';
    holdDevice();
    const switching = window.call.switchDevice('cam', 'another-camera');
    while (!window.finishOpen) await new Promise(resolve => setTimeout(resolve, 10));
    window.call.toggle('cam');
    window.finishOpen();
    await switching;
    const mutedSwitch = sent() !== firstOutput && sent() !== window.opened && !sent().enabled && mic.enabled;
    const secondOutput = sent();
    const secondPrivate = window.opened;
    const previousReleased = firstOutput.readyState === 'ended' && firstPrivate.readyState === 'ended';
    window.call.goAway(true);
    await new Promise(resolve => setTimeout(resolve, 0));
    const away = !sent().enabled && !mic.enabled && window.sentState.away;
    window.call.goAway(false);
    await new Promise(resolve => setTimeout(resolve, 0));
    const back = !sent().enabled && mic.enabled && !window.sentState.away;
    window.call.toggle('cam');
    await new Promise(resolve => setTimeout(resolve, 0));
    window.fixture.session.cameraStoppedByGm = 1;
    window.fixture.render();
    await new Promise(resolve => setTimeout(resolve, 100));
    const stopped = !sent().enabled && mic.enabled;
    unmount();
    const released = secondOutput.readyState === 'ended' && secondPrivate.readyState === 'ended';
    return {applied, mutedSwitch, previousReleased, away, back, stopped, released};
  });
  assert.deepEqual(lifecycle, {
    applied: true, mutedSwitch: true, previousReleased: true, away: true, back: true, stopped: true, released: true,
  });
  console.log('Preview isolation, Apply, device replacement during mute, Away, GM stop and teardown passed.');
} catch (error) {
  console.error(assets);
  throw error;
} finally {
  await browser?.close();
  await server.close();
}
