import { expect, it, vi } from 'vitest';
import { saveSelection, selectionOf } from './cameraSelection';

it('shares a pending upload across reopened previews and keeps the resolved name', async () => {
  const file = new File([], 'room.png');
  const files = { saveLocalPicture: vi.fn(async () => ({ name: 'room (2).png', bytes: 0, at: 1 })) };
  const writes = await Promise.all([saveSelection(files, file), saveSelection(files, file)]);
  expect(writes).toEqual(['room (2).png', 'room (2).png']);
  expect(selectionOf(file).stored).toBe('room (2).png');
  await saveSelection(files, file);
  expect(files.saveLocalPicture).toHaveBeenCalledTimes(1);
});

it('allows a retry after a failed write and skips pictures selected from Files', async () => {
  const file = new File([], 'room.png');
  const files = { saveLocalPicture: vi.fn(async () => ({ name: file.name, bytes: 0, at: 1 })) };
  files.saveLocalPicture.mockRejectedValueOnce(new Error('Full'));
  await expect(saveSelection(files, file)).rejects.toThrow('Full');
  expect(selectionOf(file).stored).toBeUndefined();
  await expect(saveSelection(files, file)).resolves.toBe(file.name);
  const existing = selectionOf(new File([], 'other.png'), 'other.png');
  await expect(saveSelection(files, existing.file)).resolves.toBe('other.png');
  expect(files.saveLocalPicture).toHaveBeenCalledTimes(2);
});
