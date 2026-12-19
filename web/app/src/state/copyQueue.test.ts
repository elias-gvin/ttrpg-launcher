import { describe, expect, it } from 'vitest';
import { CopyQueue } from './copyQueue';
import { MAX_NOTE_BYTES, MAX_SENT_BYTES } from './files';

describe('Send a copy', () => {
  const queue = new CopyQueue('game:seat');
  it('refuses an unscoped outbox', () => {
    expect(() => new CopyQueue('')).toThrow(/scope/);
  });

  it.each(['../note.md', 'map.excalidraw', 'secret.svg', 'sound.mp3'])('rejects %s before reading the file', async name => {
    await expect(queue.enqueue(name, new Blob(), ['p_1'])).rejects.toThrow(/Markdown/);
  });

  it('checks both the note and transport limits', async () => {
    for (const [name, limit] of [['letter.md', MAX_NOTE_BYTES], ['book.pdf', MAX_SENT_BYTES]] as const) {
      await expect(queue.enqueue(name, new Blob([new Uint8Array(limit + 1)]), ['p_1'])).rejects.toThrow(/large/);
    }
  });

  it('rejects the entire selection if any destination is invalid', async () => {
    for (const people of [[], ['p_1', 'guest'], ['spectator'], ['p_1', 'gm_../2']]) {
      await expect(queue.enqueue('letter.md', new Blob(), people)).rejects.toThrow(/permanent/);
    }
    const tooMany = Array.from({ length: 101 }, (_, i) => 'p_' + i);
    await expect(queue.enqueue('letter.md', new Blob(), tooMany)).rejects.toThrow(/100/);
  });
});
