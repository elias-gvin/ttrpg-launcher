import { describe, expect, it } from 'vitest';
import { clampLevel, isMusicDevice, isOutputMonitor, musicSdp, pickMusicDevice } from './music';

describe('music input (N12)', () => {
  const inputs = [
    { deviceId: 'mic', label: 'Built-in Audio Analog Stereo' },
    { deviceId: 'tm', label: 'Monitor of TTRPG Music' },
    { deviceId: 'usb', label: 'USB Mic' },
  ];
  it('offers the input used last, else the TTRPG Music device, else none', () => {
    expect(pickMusicDevice(inputs, 'usb')).toBe('usb');
    expect(pickMusicDevice(inputs, 'gone')).toBe('tm');
    expect(pickMusicDevice(inputs)).toBe('tm');
    expect(pickMusicDevice(inputs.filter((d) => d.deviceId !== 'tm'))).toBeUndefined();
    expect(pickMusicDevice([{ deviceId: 'x', label: 'ttrpg music (virtual)' }])).toBe('x');
    expect(isMusicDevice('Monitor of TTRPG Music')).toBe(true);
    expect(isMusicDevice('USB Mic')).toBe(false);
  });
  it('tells the monitor of a real output (it would loop the voices back) from the music device', () => {
    expect(isOutputMonitor('Monitor of Built-in Audio Analog Stereo')).toBe(true);
    expect(isOutputMonitor('  monitor of HDMI')).toBe(true);
    expect(isOutputMonitor('Monitor of TTRPG Music')).toBe(false);
    expect(isOutputMonitor('USB Mic')).toBe(false);
  });
  it('keeps the level between 0 and 1', () => {
    expect(clampLevel(0.4)).toBe(0.4);
    expect(clampLevel(-1)).toBe(0);
    expect(clampLevel(3)).toBe(1);
    expect(clampLevel(NaN)).toBe(1);
  });
});

describe('stereo Opus in the answer (N12)', () => {
  const sdp = [
    'v=0',
    'm=audio 9 UDP/TLS/RTP/SAVPF 111 63 9',
    'a=rtpmap:111 opus/48000/2',
    'a=fmtp:111 minptime=10;useinbandfec=1;stereo=0',
    'a=rtpmap:63 red/48000/2',
    'a=fmtp:63 111/111',
    'a=rtpmap:9 G722/8000',
    'm=video 9 UDP/TLS/RTP/SAVPF 96',
    'a=rtpmap:96 VP8/90000',
    '',
  ].join('\r\n');
  it('asks for stereo at 128 kbps on Opus only, keeping the other parameters', () => {
    const out = musicSdp(sdp);
    expect(out).toContain('a=fmtp:111 minptime=10;useinbandfec=1;stereo=1;sprop-stereo=1;maxaveragebitrate=128000\r\n');
    expect(out).toContain('a=fmtp:63 111/111\r\n');
    expect(out.split('\r\n').length).toBe(sdp.split('\r\n').length);
    // Twice is the same as once.
    expect(musicSdp(out)).toBe(out);
  });
  it('adds an fmtp line where Opus has none, and leaves a description without Opus alone', () => {
    const bare = 'm=audio 9 RTP 111\na=rtpmap:111 opus/48000/2\na=other\n';
    expect(musicSdp(bare)).toBe('m=audio 9 RTP 111\na=rtpmap:111 opus/48000/2\na=fmtp:111 stereo=1;sprop-stereo=1;maxaveragebitrate=128000\na=other\n');
    const noOpus = 'm=video 9 RTP 96\na=rtpmap:96 VP8/90000\n';
    expect(musicSdp(noOpus)).toBe(noOpus);
  });
});
