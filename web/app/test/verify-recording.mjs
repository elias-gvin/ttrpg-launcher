// Verify the mixed output from recording.html. Requires local ffmpeg and ffprobe.
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';

const file = process.argv[2];
assert.ok(file, 'Pass the OBS rehearsal recording as an argument');
function run(tool, ...args) {
  const result = execFileSync(tool, ['-v', 'error', ...args], { maxBuffer: 8_000_000 });
  return result;
}
const meta = JSON.parse(run('ffprobe', '-show_format', '-show_streams', '-of', 'json', file));
assert.ok(Number(meta.format.duration) >= 24, 'Expected a finalized recording of at least 24 seconds');
const video = meta.streams.find(s => s.codec_type === 'video');
assert.ok(video && meta.streams.some(s => s.codec_type === 'audio'));
const frames = run('ffmpeg', '-xerror', '-i', file, '-t', '60', '-vf', 'fps=1,scale=80:45', '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-');
const sound = run('ffmpeg', '-xerror', '-i', file, '-t', '60', '-ac', '1', '-ar', '4000', '-f', 'f32le', '-');
const samples = new Float32Array(sound.buffer, sound.byteOffset, sound.length / 4);
function tone(second, hz) {
  let real = 0, imag = 0;
  for (let i = 0; i < 2000; i++) {
    const sample = samples[second * 4000 + 1000 + i];
    const angle = 2 * Math.PI * hz * i / 4000;
    real += sample * Math.cos(angle);
    imag += sample * Math.sin(angle);
  }
  return Math.hypot(real, imag) / 1000 > 0.005;
}
const seen = [], caps = [];
const size = 80 * 45 * 3;
for (let s = 0; (s + 1) * size <= frames.length; s++) {
  const [r, g, b] = frames.subarray(s * size + 9, s * size + 12);
  const marker = b > 170 && g > 170 && r < 100 ? 'best' : b > 170 && r > 170 && g < 100 ? 'call' : '';
  if (marker && caps.at(-1) !== marker) caps.push(marker);
  let gm = 0, player = 0, board = 0, screen = 0;
  for (let i = s * size; i < (s + 1) * size; i += 3) {
    const r = frames[i], g = frames[i + 1], b = frames[i + 2];
    if (b > r + 60 && b > g + 30) gm++;
    if (r > g + 65 && b > g + 15) player++;
    if (r > g + 45 && g > b + 40) board++;
    if (g > r + 50 && g > b + 15) screen++;
  }
  if (process.argv.includes('--caps') && s >= 6 && s <= 21) {
    assert.ok(gm > 30 && player > 30 && [330, 440, 550].every(hz => tone(s, hz)), 'Missing camera or continuous tone at second ' + s);
  }
  if (gm < 30 || player < 30 || ![330, 440, 550].every(hz => tone(s, hz))) continue;
  const scene = board > 150 ? 'board' : screen > 900 ? 'screen' : gm + player > 900 ? 'faces' : '';
  if (scene && tone(s, 660) === (scene === 'screen') && scene !== seen.at(-1)) seen.push(scene);
}
if (process.argv.includes('--caps')) assert.deepEqual(caps, ['best', 'call', 'best']);
assert.deepEqual(seen, ['board', 'screen', 'faces', 'board']);
console.log(video.width, video.height, meta.format.duration, 'seconds. Confirmed cameras, board, screen and four audio sources.');
