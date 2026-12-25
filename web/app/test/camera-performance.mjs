// Local, synthetic 720p source. Run with node test/camera-performance.mjs.
// Compare runs on the same machine. Timing is diagnostic, not a CI assertion.
import { createServer } from 'vite';
import puppeteer from 'puppeteer-core';

const server = await createServer({ server: { watch: null, hmr: false, host: '127.0.0.1', port: 5459, strictPort: true } });
let browser;
try {
  await server.listen();
  browser = await puppeteer.launch({
    executablePath: process.env.CHROME || '/usr/bin/chromium',
    args: ['--enable-unsafe-swiftshader', ...(process.env.NO_SANDBOX ? ['--no-sandbox'] : [])],
  });
  const page = await browser.newPage();
  const base = server.resolvedUrls.local[0];
  await page.setRequestInterception(true);
  page.on('request', r => r.url() === base ? r.respond({contentType:'text/html', body:'<body></body>'})
    : r.url().startsWith(base) || !r.url().startsWith('http') ? r.continue() : r.abort());
  await page.goto(base);
  await page.evaluate(async () => {
    const Native = Worker;
    window.workers = new Set();
    window.Worker = class extends Native {
      constructor(...args) { super(...args); window.workers.add(this); }
      terminate() { window.workers.delete(this); super.terminate(); }
    };
    (await import('/test/camera-background.jsx')).setup(1280, 720);
  });
  const sample = async (label) => {
    await page.evaluate(async () => {
      const video = document.createElement('video');
      video.srcObject = window.fixture.stream;
      video.muted = true;
      await video.play();
      window.monitor = video;
    });
    await new Promise(resolve => setTimeout(resolve, 1000));
    const before = await page.metrics();
    const result = await page.evaluate(async () => {
      const video = window.monitor;
      const start = performance.now();
      let frames = 0, id;
      const frame = () => { frames++; id = video.requestVideoFrameCallback(frame); };
      id = video.requestVideoFrameCallback(frame);
      await new Promise(resolve => setTimeout(resolve, 4000));
      video.cancelVideoFrameCallback(id);
      const seconds = (performance.now() - start) / 1000;
      video.srcObject = null;
      return {seconds, fps: +(frames / seconds).toFixed(1), workers: window.workers.size};
    });
    const after = await page.metrics();
    const mainThreadMsPerSec = Math.round(1000 * (after.TaskDuration - before.TaskDuration) / result.seconds);
    console.log(label, {fps: result.fps, workers: result.workers, mainThreadMsPerSec});
  };
  await page.waitForSelector('.camera-preview video:not([hidden])');
  await sample('Off');
  for (const mode of ['green', 'soft', 'blur', 'image']) {
    if (mode !== 'image') await page.click('[data-effect=' + mode + ']');
    if (mode === 'image') await page.evaluate(async () => {
      const canvas = document.createElement('canvas');
      canvas.getContext('2d').fillRect(0, 0, canvas.width, canvas.height);
      const transfer = new DataTransfer();
      transfer.items.add(new File([await new Promise(r => canvas.toBlob(r))], 'test.png', {type:'image/png'}));
      const input = document.querySelector('.camera-preview input[type=file]');
      input.files = transfer.files;
      input.dispatchEvent(new Event('change', {bubbles:true}));
    });
    await page.waitForSelector('[data-act=apply-camera-background]:enabled');
    // The unstyled fixture changes height when the 720p video becomes ready.
    await page.$eval('[data-act=apply-camera-background]:enabled', button => button.click());
    await page.waitForFunction(m => window.call.cameraBackground.mode === m, {}, mode);
    await sample(mode + ' + matching preview');
    await page.evaluate(() => window.fixture.preview(false));
    await sample(mode + ' alone');
    await page.evaluate(() => window.fixture.preview(true));
    await page.waitForSelector('.camera-preview video:not([hidden])');
  }
  await page.evaluate(() => window.fixture.unmount());
} finally {
  await browser?.close();
  await server.close();
}
