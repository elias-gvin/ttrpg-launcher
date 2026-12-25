/// <reference types="vite/client" />
import type { CameraPicture } from '../state/cameraPicture';

export type CameraBackground =
  | { mode: 'off' }
  | { mode: 'soft' | 'blur' }
  | { mode: 'image'; image: CameraPicture }
  | { mode: 'green'; image?: CameraPicture };

export const BACKGROUND_OFF: CameraBackground = { mode: 'off' };

export const BACKGROUND_LABELS = {
  off: 'None', soft: 'Soft blur', blur: 'Blur', image: 'Image', green: 'Green screen',
};

const frameInterval = 1000 / 24;
const effectError = 'Could not process the camera background on this device.';
const matte = '#202124';

/** Feather the matte near the edge of the green and suppress green reflection on the remaining pixels. */
export function keyGreen(pixels: Uint8ClampedArray): void {
  for (let i = 0; i < pixels.length; i += 4) {
    const other = Math.max(pixels[i], pixels[i + 2]);
    const excess = pixels[i + 1] - other;
    if (excess <= 16) continue;
    if (excess >= 71) {
      pixels[i + 3] = 0;
      continue;
    }
    const alpha = (excess - 16) / 55;
    pixels[i + 3] *= 1 - alpha;
    pixels[i + 1] -= excess * Math.min(1, alpha * 2);
  }
}

function context(canvas: HTMLCanvasElement, read = false): CanvasRenderingContext2D {
  const ctx = canvas.getContext('2d', { willReadFrequently: read });
  if (!ctx) throw new Error(effectError);
  return ctx;
}

function cover(ctx: CanvasRenderingContext2D, image: ImageBitmap) {
  const { width, height } = ctx.canvas;
  const scale = Math.max(width / image.width, height / image.height);
  const w = image.width * scale, h = image.height * scale;
  ctx.drawImage(image, (width - w) / 2, (height - h) / 2, w, h);
}

async function backdrop(file: File): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(file);
  } catch {
    throw new Error('Could not read that image. Choose a JPG, PNG or WebP image.');
  }
}

/** A local canvas fed by a caller-owned camera track. Its worker only receives small frames. */
export async function processCamera(
  source: MediaStreamTrack,
  background: Exclude<CameraBackground, { mode: 'off' }>,
  signal: AbortSignal,
  onError: (message: string) => void,
) {
  if (typeof HTMLCanvasElement.prototype.captureStream !== 'function') throw new Error(effectError);
  const video = document.createElement('video');
  const output = context(document.createElement('canvas'));
  const foreground = context(document.createElement('canvas'), true);
  const blur = context(document.createElement('canvas'));
  const blurWidth = background.mode === 'soft' ? 48 : background.mode === 'blur' ? 16 : 0;
  output.canvas.width = 0; // Force sizing on the first frame, even at the default 300 × 150.
  let worker: Worker | undefined;
  let rejectMask: ((error: Error) => void) | undefined;
  let image: ImageBitmap | undefined;
  let track: CanvasCaptureMediaStreamTrack | undefined;
  let closed = false;
  let enabled = true;
  let maskEpoch = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let rejectStartup!: (error: Error) => void;
  const startup = new Promise<never>((_, reject) => { rejectStartup = reject; });
  const timeout = setTimeout(() => rejectStartup(new Error(effectError)), 15000);
  const abort = () => {
    close();
    rejectStartup(new Error(effectError));
  };

  function clear() {
    output.fillStyle = matte;
    output.fillRect(0, 0, output.canvas.width, output.canvas.height);
  }

  function close() {
    if (closed) return;
    closed = true;
    signal.removeEventListener('abort', abort);
    source.removeEventListener('ended', ended);
    clearTimeout(timer);
    clearTimeout(timeout);
    rejectMask?.(new Error(effectError));
    worker?.terminate();
    image?.close();
    track?.stop();
    video.pause();
    video.srcObject = null;
  }

  function fail(message: string) {
    if (closed) return;
    close();
    onError(message);
  }

  const ended = () => {
    const message = 'The camera stopped. Check the camera device.';
    rejectStartup(new Error(message));
    fail(message);
  };
  source.addEventListener('ended', ended);
  signal.addEventListener('abort', abort, { once: true });

  const maskOf = async (): Promise<ImageBitmap> => {
    // Match the square input of Selfie Segmenter General. The mask is scaled back when compositing.
    const frame = await createImageBitmap(foreground.canvas, {
      resizeWidth: 256, resizeHeight: 256, resizeQuality: 'high',
    });
    if (closed) {
      frame.close();
      throw new Error(effectError);
    }
    return new Promise((resolve, reject) => {
      rejectMask = reject;
      worker!.onmessage = ({ data }: MessageEvent<{ mask?: ImageBitmap; error?: string }>) => {
        rejectMask = undefined;
        if (data.mask) resolve(data.mask);
        else reject(new Error(effectError, { cause: data.error }));
      };
      worker!.onerror = () => reject(new Error(effectError));
      const assets = new URL(import.meta.env.BASE_URL + 'camera-segmentation/', location.href).href;
      worker!.postMessage({ assets, frame }, [frame]);
    });
  };

  const draw = async () => {
    const epoch = maskEpoch;
    const scale = Math.min(1, 1280 / video.videoWidth, 720 / video.videoHeight);
    const w = Math.max(1, Math.round(video.videoWidth * scale));
    const h = Math.max(1, Math.round(video.videoHeight * scale));
    if (output.canvas.width !== w || output.canvas.height !== h) {
      output.canvas.width = foreground.canvas.width = w;
      output.canvas.height = foreground.canvas.height = h;
      if (blurWidth) {
        blur.canvas.width = blurWidth;
        blur.canvas.height = Math.max(1, Math.round(blurWidth * h / w));
        blur.imageSmoothingQuality = 'high';
      }
    }
    foreground.drawImage(video, 0, 0, w, h);
    if (background.mode === 'green') {
      const pixels = foreground.getImageData(0, 0, w, h);
      keyGreen(pixels.data);
      foreground.putImageData(pixels, 0, 0);
    } else {
      const mask = await maskOf();
      try {
        if (closed || !enabled || epoch !== maskEpoch) return;
        if (blurWidth) {
          // A low-resolution copy softly blurs the full scene behind the foreground.
          blur.drawImage(foreground.canvas, 0, 0, blur.canvas.width, blur.canvas.height);
        }
        foreground.globalCompositeOperation = 'destination-in';
        foreground.drawImage(mask, 0, 0, w, h);
        foreground.globalCompositeOperation = 'source-over';
      } finally { mask.close(); }
    }
    if (closed || !enabled) return;
    clear();
    if (image) cover(output, image);
    else if (blurWidth) {
      output.imageSmoothingQuality = 'high';
      output.drawImage(blur.canvas, 0, 0, w, h);
    }
    output.drawImage(foreground.canvas, 0, 0);
  };

  // The frame budget includes processing time. Never queue another frame
  // during inference, and leave the device idle while muted.
  const schedule = (delay = frameInterval) => {
    if (closed || !enabled || timer !== undefined) return;
    timer = setTimeout(async () => {
      const start = performance.now();
      try {
        if (enabled && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) await draw();
      } catch {
        fail(effectError);
      }
      timer = undefined;
      const elapsed = performance.now() - start;
      // Back off on slow devices instead of running continuously.
      schedule(Math.max(elapsed / 2, frameInterval - elapsed));
    }, delay);
  };

  try {
    await Promise.race([startup, (async () => {
      signal.throwIfAborted();
      video.muted = true;
      video.playsInline = true;
      video.srcObject = new MediaStream([source]);
      await video.play();
      if (closed) return;
      if ('image' in background && background.image) {
        const bitmap = await backdrop(background.image.file);
        if (closed) return bitmap.close();
        image = bitmap;
      }
      if (background.mode !== 'green') {
        worker = new Worker(new URL('./cameraSegmentation.worker.ts', import.meta.url), { type: 'module', name: 'camera-segmentation' });
      }
      await draw();
    })()]);
    if (closed) throw new Error(effectError);
    track = output.canvas.captureStream(24).getVideoTracks()[0] as CanvasCaptureMediaStreamTrack | undefined;
    if (!track) throw new Error(effectError);
    clearTimeout(timeout);
    signal.removeEventListener('abort', abort);
    schedule();
    return {
      track, close,
      setEnabled(next: boolean) {
        if (enabled === next) return;
        enabled = next;
        track!.enabled = next;
        if (next) schedule(0);
        else {
          maskEpoch++;
          clear();
          track!.requestFrame?.();
        }
      },
    };
  } catch (error) {
    close();
    throw error;
  }
}
