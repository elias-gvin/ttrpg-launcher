import { FilesetResolver, ImageSegmenter } from '@mediapipe/tasks-vision';

// MediaPipe uses self.import to load its wasm module in module workers.
Object.assign(self, { import: (url: string) => import(/* @vite-ignore */ url) });
let model: ImageSegmenter | undefined;
const matte = new OffscreenCanvas(1, 1);
const pixels = matte.getContext('2d')!;

self.onmessage = async (event: MessageEvent<{ assets: string; frame: ImageBitmap }>) => {
  const { assets, frame } = event.data;
  try {
    model ??= await ImageSegmenter.createFromOptions(await FilesetResolver.forVisionTasks(assets.slice(0, -1), true), {
      baseOptions: { modelAssetPath: assets + 'selfie_segmenter_landscape.tflite', delegate: 'CPU' },
      canvas: new OffscreenCanvas(1, 1),
      runningMode: 'VIDEO',
      outputConfidenceMasks: true,
    });
    model.segmentForVideo(frame, performance.now(), ({ confidenceMasks }) => {
      // The landscape selfie model returns background and person confidences.
      const person = confidenceMasks?.[1] ?? confidenceMasks?.[0];
      if (!person) throw new Error('Missing person mask.');
      const { width, height } = person;
      if (matte.width !== width || matte.height !== height) {
        matte.width = width;
        matte.height = height;
      }
      const alpha = pixels.createImageData(width, height);
      const scores = person.getAsFloat32Array();
      for (let i = 0; i < scores.length; i++) alpha.data[i * 4 + 3] = (scores[i] - 0.2) * 425;
      pixels.putImageData(alpha, 0, 0);
      const mask = matte.transferToImageBitmap();
      self.postMessage({ mask }, { transfer: [mask] });
    });
  } catch (error) {
    self.postMessage({ error: String(error) });
  } finally {
    frame.close();
  }
};
