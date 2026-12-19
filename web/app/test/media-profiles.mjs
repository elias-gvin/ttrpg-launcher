// Isolated real Chromium WebRTC connections, generated media and no ICE services.
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import puppeteer from 'puppeteer-core';

const server = await createServer({ server: { host:'127.0.0.1', port:5447, strictPort:true } });
let browser;
try {
  await server.listen();
  const base = server.resolvedUrls.local[0];
  browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/chromium',
    args: process.env.NO_SANDBOX ? ['--no-sandbox'] : [] });
  const page = await browser.newPage();
  await page.setRequestInterception(true);
  page.on('request', r => r.url() === base ? r.respond({status:200,contentType:'text/html',body:'<body></body>'})
    : r.url().startsWith(base) ? r.continue() : r.abort());
  await page.goto(base);
  const rates = await page.evaluate(async () => {
    window.tableConfig = {features:{adaptiveBitrate:true, liveStreamReconfiguration:true}};
    const {Room} = await import('/src/rtc/room.ts');
    const room = new Room({room:'local',id:'gm',name:'GM'});
    const canvas = document.createElement('canvas');
    const pen = canvas.getContext('2d');
    setInterval(() => { pen.fillStyle = Math.random() > 0.5 ? 'red' : 'blue'; pen.fillRect(0,0,300,150); }, 80);
    const track = canvas.captureStream(10).getVideoTracks()[0];
    const connections = new Map();
    const senders = [];
    for (const id of ['call','obs']) {
      const pc = new RTCPeerConnection(), remote = new RTCPeerConnection();
      senders.push(pc.addTrack(track));
      for (const [from,to] of [[pc,remote],[remote,pc]]) {
        const done = new Promise(resolve => { from.onicecandidate = e => !e.candidate && resolve(); });
        await from.setLocalDescription();
        await done;
        await to.setRemoteDescription(from.localDescription);
      }
      room.peers.set(id, {id,uuid:id});
      connections.set(id, {publisher:{pc},viewer:{pc:remote}});
    }
    room.sdk = {connections};
    window.demoRoom = room;
    room.budget.current = 1850;
    async function apply(override) {
      const obs = new Set(['obs']);
      room.setCaps('high',obs,obs,override);
      await new Promise(resolve => setTimeout(resolve,300));
      return senders.map(s => s.getParameters().encodings[0].maxBitrate / 1000);
    }
    const normal = await apply();
    room.priority = 'call';
    const preferred = await apply();
    const changed = await apply(new Map([['obs','low']]));
    return {normal,preferred,changed};
  });
  assert.deepEqual(rates, {normal:[500,1250],preferred:[954,795],changed:[1000,250]});
  const stats = await page.evaluate(async () => {
    const { Diagnostics } = await import('/src/rtc/diagnostics.ts');
    const probe = new Diagnostics();
    const read = () => Promise.all(window.demoRoom.connections().map(c => probe.read(c, 'Test')));
    await read();
    await new Promise(resolve => setTimeout(resolve,1500));
    return (await read()).flat();
  });
  assert.equal(stats.length,4);
  assert.ok(stats.every(s => s.kbps > 0 && s.width > 0 && s.route === 'Direct'), JSON.stringify(stats));
  assert.deepEqual(stats.filter(s => s.out).map(s => s.cap),[1000,250]);
  console.log('Measured two streams at both ends', stats.map(s => s.kbps));
  console.log('Verified actual sender limits (kbps)', rates);
} finally {
  await browser?.close();
  await server.close();
}
