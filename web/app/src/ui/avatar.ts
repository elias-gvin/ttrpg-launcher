// The picture shown in a tile when the camera is off. Kept small because it is saved as
// text (in the game file for the GM, in this browser for a player) and sent to every
// page over the data channel. Its large version for big tiles: state/bigPicture.ts.

import { keepLarge, LARGE_MAX_CHARS, LARGE_PX } from '../state/bigPicture';

// 256 px since 2026-12-17: the picture can be shown large (the GM's "big pictures" switch).
// Pictures chosen before that are 128 px and look soft when large, until chosen again.
export const AVATAR_PX = 256;
/** Upper bound for a picture received from someone else. */
export const AVATAR_MAX_CHARS = 60000;

/**
 * Should a picture drawn this wide (CSS pixels) on a screen with this many real pixels per
 * CSS pixel show the large version? Yes once it covers more real pixels than the small one has.
 */
export function wantsLarge(drawnCssPx: number, dpr: number): boolean {
  return drawnCssPx * (dpr > 0 ? dpr : 1) > AVATAR_PX;
}

export function validAvatar(v: unknown): v is string {
  return typeof v === 'string' && v.length <= AVATAR_MAX_CHARS && /^data:image\/(jpeg|png|webp);base64,/.test(v);
}

/** Lower the quality until the picture fits `max` characters. */
function fit(canvas: HTMLCanvasElement, max: number, qualities: number[]): string | null {
  for (const q of qualities) {
    const url = canvas.toDataURL('image/jpeg', q);
    if (url.length <= max) return url;
  }
  return null;
}

function square(bitmap: ImageBitmap, px: number): HTMLCanvasElement {
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = px;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, px, px);
  return canvas;
}

/**
 * Crops the middle square of an image file and returns it as a small JPEG data URL. A large
 * version of the same square (for tiles drawn big, 2026-12-19) is made at the same moment
 * and kept in this browser under the small one (state/bigPicture.ts); none when the picture
 * is not larger than the small one.
 */
export async function fileToAvatar(file: Blob): Promise<string> {
  const bitmap = await createImageBitmap(file);
  try {
    const small = fit(square(bitmap, AVATAR_PX), AVATAR_MAX_CHARS, [0.82, 0.7, 0.55, 0.4]) ?? square(bitmap, AVATAR_PX).toDataURL('image/jpeg', 0.25);
    const side = Math.min(bitmap.width, bitmap.height);
    if (side > AVATAR_PX) {
      const px = Math.min(LARGE_PX, side);
      const large = fit(square(bitmap, px), LARGE_MAX_CHARS, [0.88, 0.8, 0.7, 0.6])
        ?? fit(square(bitmap, Math.min(px, 1024)), LARGE_MAX_CHARS, [0.8, 0.65, 0.5]);
      if (large) keepLarge(small, large);
    }
    return small;
  } finally {
    bitmap.close();
  }
}

/** Opens the file dialog and resolves with the chosen picture, or null when closed. */
export function pickAvatar(): Promise<string | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) return resolve(null);
      fileToAvatar(file).then(resolve, () => resolve(null));
    };
    input.oncancel = () => resolve(null);
    input.click();
  });
}
