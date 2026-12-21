// Only run from run.py, inside its private PipeWire graph.
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import puppeteer from 'puppeteer-core';
import ts from 'typescript';

const home = process.env.HOME;
if (!home?.startsWith('/tmp/ninja-audio-') || process.env.PULSE_SERVER !== 'unix:' + home + '/pulse/native') {
  throw Error('Start this test using run.py in a private audio session');
}

// Serve the real capture, mix and Opus settings from memory without a dev server.
const origin = 'https://music.test';
const source = readFileSync(new URL('../../src/rtc/music.ts', import.meta.url), 'utf8');
const music = ts.transpile(source, { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext });
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME,
  pipe: true,
  ignoreDefaultArgs: ['--mute-audio'],
  args: ['--autoplay-policy=no-user-gesture-required', '--disable-background-networking'],
});

async function newTab() {
  const page = await browser.newPage();
  await page.setRequestInterception(true);
  page.on('request', req => {
    if (req.url() === origin + '/') return req.respond({ contentType: 'text/html', body: '<body></body>' });
    if (req.url() === origin + '/music.js') return req.respond({ contentType: 'text/javascript', body: music });
    if (req.url().startsWith('data:')) return req.continue();
    return req.abort();
  });
  await page.goto(origin);
  return page;
}

try {
  await browser.defaultBrowserContext().overridePermissions(origin, ['microphone']);
  for (const frequency of [920, 1330]) {
    const tab = await newTab();
    const wav = readFileSync(home + '/' + frequency + '.wav', 'base64');
    await tab.evaluate(async (hz, data) => {
      const audio = new Audio('data:audio/wav;base64,' + data);
      document.body.append(audio);
      audio.loop = true;
      await audio.play();
      navigator.mediaSession.metadata = new MediaMetadata({ title: 'Tab ' + hz });
      navigator.mediaSession.playbackState = 'playing';
    }, frequency, wav);
  }

  const page = await newTab();
  await page.evaluate(async () => {
    const { captureMusic, pickMusicDevice, MusicMix, musicSdp } = await import('/music.js');
    const inputs = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput');
    const deviceId = pickMusicDevice(inputs);
    if (!deviceId) throw Error('TTRPG Music input missing');
    const input = await captureMusic({ kind: 'device', deviceId });
    const mix = new MusicMix(input, 1);
    const gm = new RTCPeerConnection();
    const player = new RTCPeerConnection();
    gm.addTrack(mix.output.getAudioTracks()[0], mix.output);
    const remote = new Promise(resolve => { player.ontrack = e => resolve(e.track); });
    // Exchange complete descriptions locally. No signaling server or STUN.
    async function gather(peer) {
      await peer.setLocalDescription();
      if (peer.iceGatheringState !== 'complete') {
        await new Promise(resolve => {
          peer.onicegatheringstatechange = () => {
            if (peer.iceGatheringState === 'complete') resolve();
          };
        });
      }
      return peer.localDescription;
    }
    await player.setRemoteDescription(await gather(gm));
    const answer = await gather(player);
    await gm.setRemoteDescription({ type: 'answer', sdp: musicSdp(answer.sdp) });
    const track = await remote;
    const ctx = new AudioContext({ sampleRate: 48000 });
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 8192;
    analyser.smoothingTimeConstant = 0;
    const stream = new MediaStream([track]);
    // Chromium needs an active playback sink for the remote WebRTC track.
    const audio = new Audio();
    audio.srcObject = stream;
    document.body.append(audio);
    await audio.play();
    ctx.createMediaStreamSource(stream).connect(analyser);
    await ctx.resume();
    const spectrum = new Float32Array(analyser.frequencyBinCount);
    window.frequencies = [440, 554, 660, 920, 1330];
    window.measure = () => {
      if (!input.active || !mix.running || track.readyState !== 'live' || gm.connectionState === 'failed') {
        throw Error('Audio path stopped');
      }
      analyser.getFloatFrequencyData(spectrum);
      return window.frequencies.map(hz =>
        Math.round(Math.max(-160, spectrum[Math.round(hz * analyser.fftSize / ctx.sampleRate)])));
    };
    window.finish = () => { mix.close(); gm.close(); player.close(); return ctx.close(); };
  });

  // The driver only requests measurements. No track metadata goes into the audio path.
  for await (const line of createInterface({ input: process.stdin })) {
    const levels = await page.evaluate(async expected => {
      let ok = 0;
      let db;
      for (let i = 0; i < 50; i++) {
        await new Promise(resolve => setTimeout(resolve, 100));
        db = window.measure();
        const clean = db.every((level, i) => window.frequencies[i] === expected ? level > -60 : level < -72);
        ok = clean ? ok + 1 : 0;
        if (ok === 3) return db;
      }
      throw Error('Unexpected spectrum ' + db);
    }, Number(line));
    console.log(JSON.stringify(levels));
  }
  await page.evaluate(() => window.finish());
} finally {
  await browser.close();
}
