// The name and picture others see of a person: one block in three places (the player's and
// the GM's Settings panel at the table, the "You" card in Game settings), so it looks and
// behaves the same everywhere. A change is a draft, shown in place with a "not saved" mark,
// until Save; Cancel puts back what the others see (GM, 2026-12-18 14:43). The draft lives in
// state/profileDraft.ts, so closing the panel neither applies nor loses it.

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { getDraft, NAME_MAX, setDraft, shown, subscribeDrafts, tidy, toSave, type Draft, type Profile } from '../state/profileDraft';
import { pickAvatar } from './avatar';
import { PhotoIcon, TrashIcon } from './icons';
import { Avatar } from './Tile';

export function AvatarPicker({ name, image, action, onChange }: {
  name: string; image?: string; action: string; onChange?: (image: string | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (e: Event) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
    };
  }, [open]);
  if (!onChange) return <Avatar name={name} image={image} />;
  const close = () => { setOpen(false); button.current?.focus(); };
  const choose = async () => {
    close();
    const picture = await pickAvatar();
    if (picture) onChange(picture);
  };
  const label = image ? 'Edit avatar' : 'Choose avatar';
  return (
    <div className="avatar-picker" ref={root} onKeyDown={e => {
      if (open && e.key === 'Escape') { e.stopPropagation(); close(); }
    }}>
      <button type="button" className="avatar-btn" ref={button} data-act={action} aria-label={label} title={label}
        aria-expanded={image ? open : undefined} onClick={() => image ? setOpen(!open) : void choose()}>
        <Avatar name={name} image={image} />
        <span className="avatar-edit"><PhotoIcon size={14} /></span>
      </button>
      {open && image && (
        <div className="popover down" role="group" aria-label="Avatar">
          <button type="button" autoFocus className="item" onClick={choose}><PhotoIcon size={16} />Change photo…</button>
          <button type="button" className="item danger" data-act={action + '-remove'}
            onClick={() => { close(); onChange(null); }}><TrashIcon size={16} />Remove photo</button>
        </div>
      )}
    </div>
  );
}

interface Props {
  /** One draft per person: the GM's panel and Game settings use the same key. */
  draftKey: string;
  saved: Profile;
  onSave: (p: Profile) => void | Promise<void>;
  readOnly?: boolean;
  /** Which test hooks the block carries: the panel's ("set") or Game settings' ("gm"). */
  hooks: 'set' | 'gm';
}

export function ProfileBlock(p: Props) {
  const raw = useSyncExternalStore(subscribeDrafts, () => getDraft(p.draftKey));
  const draft = tidy(p.saved, raw);
  const now = shown(p.saved, draft);
  const next = toSave(p.saved, draft);
  const change = (d: Draft) => setDraft(p.draftKey, tidy(p.saved, { ...getDraft(p.draftKey), ...d }));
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
        <AvatarPicker name={now.name.trim() || p.saved.name} image={now.avatar} action={gm ? 'gm-avatar' : 'set-avatar'}
          onChange={p.readOnly ? undefined : avatar => change({ avatar })} />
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
    </>
  );
}
