import { createElement as element } from 'react';
import { createRoot } from 'react-dom/client';
import { Room } from '../src/rtc/room';
import { CameraPreview } from '../src/ui/CameraPreview';
import { useCallMedia } from '../src/ui/useCallMedia';

export function setup() {
  const canvas = document.createElement('canvas');
  const pen = canvas.getContext('2d');
  setInterval(() => {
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
  window.fixture = { stream, room, session, video, mic, holdDevice, holdPublication, unmount: () => root.unmount() };
  function App() {
    const current = useCallMedia({ session, joined, watch: false, phone: true, closeMenu: () => {} });
    window.call = current;
    return element(CameraPreview, {
      track: video, background: current.cameraBackground, callCameraOn: current.camOn && current.hasCam,
      onApply: current.changeCameraBackground, onClose: () => root.unmount(),
    });
  }
  const render = () => root.render(element(App));
  window.fixture.render = render;
  render();
}
