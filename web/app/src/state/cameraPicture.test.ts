import { expect, it, vi } from 'vitest';
import { CameraPicture } from './cameraPicture';

it('shares a pending upload across reopened previews and keeps the resolved name', async () => {
  const picture = new CameraPicture(new File([], 'room.png'));
  const files = { saveLocalPicture: vi.fn(async () => ({ name: 'room (2).png', bytes: 0, at: 1 })) };
  const writes = await Promise.all([picture.save(files), picture.save(files)]);
  expect(writes).toEqual(['room (2).png', 'room (2).png']);
  expect(picture.stored).toBe('room (2).png');
  await picture.save(files);
  expect(files.saveLocalPicture).toHaveBeenCalledTimes(1);
});

it('allows a retry after a failed write', async () => {
  const picture = new CameraPicture(new File([], 'room.png'));
  const files = { saveLocalPicture: vi.fn(async () => ({ name: 'room.png', bytes: 0, at: 1 })) };
  files.saveLocalPicture.mockRejectedValueOnce(new Error('Full'));
  await expect(picture.save(files)).rejects.toThrow('Full');
  expect(picture.stored).toBeUndefined();
  await expect(picture.save(files)).resolves.toBe('room.png');
  expect(files.saveLocalPicture).toHaveBeenCalledTimes(2);
});

it('uses the existing file without writing a copy', async () => {
  const picture = new CameraPicture(new File([], 'room.png'), 'room.png');
  const files = { saveLocalPicture: vi.fn() };
  await expect(picture.save(files)).resolves.toBe('room.png');
  expect(files.saveLocalPicture).not.toHaveBeenCalled();
});
