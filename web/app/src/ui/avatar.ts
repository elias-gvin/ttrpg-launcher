// The picture shown in a tile when the camera is off. Kept small because it is saved as
// text (in the game file for the GM, in this browser for a player) and sent to every
// page over the data channel.

// 256 px since 2026-12-17: the picture can be shown large (the GM's "big pictures" switch).
// Pictures chosen before that are 128 px and look soft when large, until chosen again.
export const AVATAR_PX = 256;
/** Upper bound for a picture received from someone else. */
export const AVATAR_MAX_CHARS = 60000;

export function validAvatar(v: unknown): v is string {
  return typeof v === 'string' && v.length <= AVATAR_MAX_CHARS && /^data:image\/(jpeg|png|webp);base64,/.test(v);
}

/** Crops the middle square of an image file and returns it as a small JPEG data URL. */
export async function fileToAvatar(file: Blob): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = AVATAR_PX;
  canvas.getContext('2d')!.drawImage(
    bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, AVATAR_PX, AVATAR_PX,
  );
  bitmap.close();
  // Lower the quality until it fits one message.
  for (const q of [0.82, 0.7, 0.55, 0.4]) {
    const url = canvas.toDataURL('image/jpeg', q);
    if (url.length <= AVATAR_MAX_CHARS) return url;
  }
  return canvas.toDataURL('image/jpeg', 0.25);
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
