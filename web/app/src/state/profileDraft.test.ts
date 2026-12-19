import { describe, expect, it } from 'vitest';
import { getDraft, setDraft, shown, subscribeDrafts, tidy, toSave } from './profileDraft';

const saved = { name: 'Ann', avatar: 'data:image/jpeg;base64,AAA' };

describe('name and picture drafts (Save and Cancel)', () => {
  it('nothing changed is no draft, so no buttons', () => {
    expect(tidy(saved, undefined)).toBeUndefined();
    expect(tidy(saved, { name: 'Ann' })).toBeUndefined();
    expect(tidy(saved, { avatar: saved.avatar })).toBeUndefined();
  });

  it('keeps a name as typed, spaces too, so typing is never cut', () => {
    expect(tidy(saved, { name: 'Ann ' })).toEqual({ name: 'Ann ' });
    expect(shown(saved, { name: 'Ann ' }).name).toBe('Ann ');
  });

  it('a removed picture is a draft of its own and shows no picture', () => {
    const d = tidy(saved, { avatar: null });
    expect(d).toEqual({ avatar: null });
    expect(shown(saved, d).avatar).toBeUndefined();
    expect(tidy({ name: 'Ann' }, { avatar: null })).toBeUndefined();
  });

  it('Save sends the cleaned name with the shown picture; an empty name cannot be saved', () => {
    expect(toSave(saved, { name: '  Annika  ' })).toEqual({ name: 'Annika', avatar: saved.avatar });
    expect(toSave(saved, { avatar: null })).toEqual({ name: 'Ann', avatar: undefined });
    expect(toSave(saved, { name: '   ' })).toBeNull();
    expect(toSave(saved, { name: 'x'.repeat(60) })?.name).toHaveLength(40);
  });

  it('a draft outlives the panel and tells every block showing it', () => {
    let told = 0;
    const off = subscribeDrafts(() => told++);
    setDraft('profile:a', { name: 'Bo' });
    expect(getDraft('profile:a')).toEqual({ name: 'Bo' });
    expect(getDraft('profile:b')).toBeUndefined();
    setDraft('profile:a', undefined);
    expect(getDraft('profile:a')).toBeUndefined();
    off();
    setDraft('profile:a', { name: 'X' });
    expect(told).toBe(2);
    setDraft('profile:a', undefined);
  });
});
