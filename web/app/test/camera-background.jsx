import { createElement as element } from 'react';
import { createRoot } from 'react-dom/client';
import { JoinScreen } from '../src/ui/JoinScreen';
import { Room } from '../src/rtc/room';
import { CameraPreview } from '../src/ui/CameraPreview';
import { useCallMedia } from '../src/ui/useCallMedia';

export function setup(width = 300, height = 150, files) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const pen = canvas.getContext('2d');
  const paint = setInterval(() => {
    pen.fillStyle = '#00dc00';
    pen.fillRect(0, 0, canvas.width, canvas.height);
  }, 40);
  const video = canvas.captureStream(24).getVideoTracks()[0];
  const context = new AudioContext();
  const mic = context.createMediaStreamDestination().stream.getAudioTracks()[0];
  const stream = new MediaStream([video, mic]);
  const room = new Room({room: 'test', id: 'camera', name: 'Camera'});
  room.join = async local => {
    room.local = local;
    room.sdk = { replaceTrack: async () => {}, addTrack: async () => {}, removeTrack: async () => {} };
  };
  room.setMedia = state => { window.sentState = state; };
  room.leave = async () => {};
  const session = {
    room, author: 'camera', visible: () => [], speech: () => {}, dispose: () => {},
    dataMode: async next => {
      session.saveData = next;
      await room.setSaveData(next);
    },
  };
  const joined = { stream, camOn: true, micOn: true };
  const root = createRoot(document.body.appendChild(document.createElement('div')));
  const holdDevice = () => {
    navigator.mediaDevices.getUserMedia = () => new Promise(resolve => {
      const candidate = canvas.captureStream(24).getVideoTracks()[0];
      window.opened = candidate;
      window.finishOpen = () => resolve(new MediaStream([candidate]));
    });
  };
  const holdPublication = () => {
    room.sdk.replaceTrack = (_previous, candidate) => new Promise(resolve => {
      window.publishingCandidate = candidate;
      window.finishPublish = resolve;
    });
  };
  window.fixture = { stream, room, session, video, mic, holdDevice, holdPublication, unmount() { root.unmount(); clearInterval(paint); void context.close(); } };
  let preview = true;
  function App() {
    const current = useCallMedia({ session, joined, watch: false, phone: true, closeMenu: () => {} });
    window.call = current;
    return preview && element(CameraPreview, {
      track: current.camTrack, background: current.cameraBackground,
      liveCamera: current.camOn ? stream.getVideoTracks()[0] : null,
      files, onApply: current.changeCameraBackground, onClose: () => window.fixture.preview(false),
    });
  }
  const render = () => root.render(element(App));
  window.fixture.render = render;
  window.fixture.preview = visible => { preview = visible; render(); };
  render();
}

// Exercise the real join form and the GM's automatic join after a reload.
export function rejoin(gm) {
  const root = createRoot(document.body.appendChild(document.createElement('div')));
  root.render(element(JoinScreen, {
    gm, link: { room: 'camera-test', name: 'Tester', fake: true, auto: gm, password: 'local' },
    onJoin({ stream, camOn, micOn }) {
      window.rejoined = { camOn, micOn, videoEnabled: stream.getVideoTracks()[0].enabled };
      stream.getTracks().forEach(track => track.stop());
      queueMicrotask(() => root.unmount());
    },
  }));
}
