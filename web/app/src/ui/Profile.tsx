// The name and picture others see of a person: one block in three places (the player's and
// the GM's Settings panel at the table, the "You" card in Game settings), so it looks and
// behaves the same everywhere. A change is a draft, shown in place with a "not saved" mark,
// until Save; Cancel puts back what the others see (GM, 2026-12-18 14:43). The draft lives in
// state/profileDraft.ts, so closing the panel neither applies nor loses it.

import { useSyncExternalStore } from 'react';
import { getDraft, NAME_MAX, setDraft, shown, subscribeDrafts, tidy, toSave, type Draft, type Profile } from '../state/profileDraft';
import { pickAvatar } from './avatar';
import { Avatar } from './Tile';

interface Props {
  /** One draft per person: the GM's panel and Game settings use the same key. */
  draftKey: string;
  saved: Profile;
  onSave: (p: Profile) => void | Promise<void>;
  readOnly?: boolean;
  /** Which test hooks the block carries: the panel's ("set") or Game settings' ("gm"). */
  hooks: 'set' | 'gm';
  /** The line under the block. */
  note: string;
}

export function ProfileBlock(p: Props) {
  const raw = useSyncExternalStore(subscribeDrafts, () => getDraft(p.draftKey));
  const draft = tidy(p.saved, raw);
  const now = shown(p.saved, draft);
  const next = toSave(p.saved, draft);
  const change = (d: Draft) => setDraft(p.draftKey, tidy(p.saved, { ...draft, ...d }));
  const cancel = () => setDraft(p.draftKey, undefined);
  const save = async () => {
    if (!draft || !next) return;
    const sent = raw;
    try {
      await p.onSave(next);
      // Only the draft that was saved goes: one typed while the save was on its way stays.
      if (getDraft(p.draftKey) === sent) setDraft(p.draftKey, undefined);
    } catch { /* the page shows the error; the draft stays */ }
  };
  const gm = p.hooks === 'gm';
  const pictureChanged = draft?.avatar !== undefined;
  return (
    <>
      <div className="set-you">
        <Avatar name={now.name.trim() || p.saved.name} image={now.avatar} />
        <div className="set-col">
          <label className="set-label" htmlFor={gm ? 'gm-name' : 'set-name'}>
            Name{draft && <span className="gs-badge draft-mark" data-profile-unsaved>Not saved</span>}
          </label>
          <input
            id={gm ? 'gm-name' : 'set-name'}
            className={gm ? 'gm-name' : undefined}
            data-set-name={gm ? undefined : ''}
            value={now.name}
            disabled={p.readOnly}
            maxLength={NAME_MAX}
            placeholder="Your name in this game"
            onChange={(e) => change({ name: e.target.value })}
            onKeyDown={(e) => {
              if (!draft) return;
              if (e.key === 'Enter') { e.preventDefault(); void save(); }
              // Only the draft is undone: on a phone the panel must not close as well.
              if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancel(); }
            }}
          />
        </div>
      </div>
      {!p.readOnly && (
        <div className="set-row">
          <span className="dim small grow">Picture others see when your camera is off</span>
          <button type="button" className="quiet" data-act={gm ? 'gm-avatar' : 'set-avatar'} onClick={() => void pickAvatar().then((a) => { if (a) change({ avatar: a }); })}>{now.avatar ? '⬆ Change image' : '⬆ Upload image'}</button>
          {now.avatar && <button type="button" className="quiet dimmed" data-act={gm ? 'gm-avatar-remove' : 'set-avatar-remove'} onClick={() => change({ avatar: null })}>Remove</button>}
        </div>
      )}
      {draft && !p.readOnly && (
        <div className="profile-draft" data-profile-draft role="status">
          <span className="small grow">
            {next
              ? <>Not saved yet. Others still see “{p.saved.name}”{pictureChanged ? (p.saved.avatar ? ' with your old picture' : ' without a picture') : ''}.</>
              : 'A name is needed to save.'}
          </span>
          <button type="button" data-act="profile-cancel" title="Put back what the others see (Esc)" onClick={cancel}>Cancel</button>
          <button type="button" className="primary small-btn" data-act="profile-save" title="Show this to everyone (Enter)" disabled={!next} onClick={() => void save()}>Save</button>
        </div>
      )}
      <div className="faint small">{p.note}</div>
    </>
  );
}
