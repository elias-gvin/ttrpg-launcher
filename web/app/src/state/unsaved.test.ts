import { describe, expect, it } from 'vitest';
import type { FileEntry, FileError } from './files';
import { UnsavedNotes } from './unsaved';

class Problem extends Error {
  constructor(readonly code: FileError) { super(code); }
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('notes closed before they were saved (review of N11)', () => {
  it('keeps the text and tries again while the GM page is away, until it is saved', async () => {
    let up = false;
    const saved: string[] = [];
    const notes = new UnsavedNotes(async (name, text, base) => {
      if (!up) throw new Problem('away');
      saved.push(`${name}:${text}:${base}`);
      return { name, bytes: text.length, at: 9 } as FileEntry;
    }, (e) => (e as Problem).code, 20);
    notes.keep('Sheet.md', { text: 'HP 11', base: 3 });
    await wait(50);
    expect(notes.notes.get('Sheet.md')).toEqual({ text: 'HP 11', base: 3 });
    up = true;
    await wait(50);
    expect(saved).toEqual(['Sheet.md:HP 11:3']);
    expect(notes.notes.size).toBe(0);
  });

  it('stops trying when the file changed or went, and hands the text back to the editor', async () => {
    let tries = 0;
    const notes = new UnsavedNotes(async () => {
      tries++;
      throw new Problem('changed');
    }, (e) => (e as Problem).code, 10);
    notes.keep('a.md', { text: 'mine', base: 1 });
    await wait(60);
    expect(tries).toBe(1);
    await notes.settle();
    expect(notes.take('a.md')).toEqual({ text: 'mine', base: 1, stuck: 'changed' });
    expect(notes.take('a.md')).toBeUndefined();
  });

  it('a note already stuck is not tried at all', async () => {
    let tries = 0;
    const notes = new UnsavedNotes(async () => { tries++; return { name: 'a.md', bytes: 0, at: 0 }; }, () => undefined, 10);
    notes.keep('a.md', { text: 'x', stuck: 'missing' });
    await wait(30);
    expect(tries).toBe(0);
    expect(notes.notes.has('a.md')).toBe(true);
  });
});
