import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { PhotoImg } from './PhotoImg';
import { Modal, useToast } from './ui';
import { PhotoAvatar } from './V3Header';
import { canRemoveHomeEntries, memberRemovalSummary } from '../lib/homeRemoval';
import { noteGroupForItem } from '../lib/noteCategories';
import { previewObjectUrl, revokePreviewUrl } from '../lib/photoConfirm';
import { storeMemberPhoto, usableHouseholdPhoto } from '../lib/photoUpload';
import { pushSharedHomeNow } from '../lib/sharedPhoto';
import { useStore } from '../lib/store';
import type { HouseholdMember } from '../lib/v3State';

function memberAvatarSrc(row: HouseholdMember, demoFallback?: string): string | undefined {
  return usableHouseholdPhoto(row.photo) || demoFallback;
}

export function HouseholdMembersSection({
  adding,
  onOpenAdd,
  onCloseAdd,
}: {
  adding?: boolean;
  onOpenAdd?: () => void;
  onCloseAdd?: () => void;
}) {
  const { state, replaceState, removeHouseholdMember } = useStore();
  const toast = useToast();
  const stateRef = useRef(state);
  stateRef.current = state;
  const previewRef = useRef('');
  const canRemove = canRemoveHomeEntries(state.persona);
  const [confirmMemberId, setConfirmMemberId] = useState('');
  const [localAdding, setLocalAdding] = useState(false);
  const showAddForm = adding !== undefined ? adding : localAdding;
  const openAdd = () => {
    if (onOpenAdd) onOpenAdd();
    else setLocalAdding(true);
  };
  const closeAdd = () => {
    if (onCloseAdd) onCloseAdd();
    else setLocalAdding(false);
  };
  const [name, setName] = useState('');
  const [detail, setDetail] = useState('');
  const [kind, setKind] = useState<HouseholdMember['kind']>('child');
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const members = state.householdMembers ?? [];
  const kids = members.filter((row) => row.kind !== 'pet');
  const pets = members.filter((row) => row.kind === 'pet');
  const memberNotePhotos = state.items
    .filter((item) => {
      const group = noteGroupForItem(item);
      return group === 'family' || group === 'pets';
    })
    .flatMap((item) => item.images.filter((img) => Boolean(img.src)).map((img) => ({
      id: `${item.id}-${img.id}`,
      noteId: item.id,
      src: img.src,
      caption: img.caption || item.title,
    })));
  const kidEmoji = (row: HouseholdMember) => (row.id === 'mem-maya' || row.name.startsWith('Maya') ? '👧🏻' : '👦🏻');
  useEffect(() => () => revokePreviewUrl(previewRef.current), []);
  const resetAddForm = () => {
    revokePreviewUrl(previewRef.current);
    previewRef.current = '';
    setName('');
    setDetail('');
    setPhotoFile(null);
    setPhotoPreview('');
    setError('');
    setSaving(false);
    closeAdd();
  };
  const choosePhoto = (file: File | undefined) => {
    if (!file) return;
    revokePreviewUrl(previewRef.current);
    const preview = previewObjectUrl(file);
    previewRef.current = preview;
    setPhotoFile(file);
    setPhotoPreview(preview);
    setError('');
  };
  return (
    <div className="stack-lg" data-testid="family-pets-directory">
      <div className="stack">
        <p className="section-kicker">CHILDREN & FAMILY</p>
        {kids.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>No family members added yet.</p>
        ) : (
          <div className="card stack member-card">
            {kids.map((row, index) => (
              <div key={row.id} className={`split member-line${index ? ' lined' : ''}`}>
                <div className="person">
                  <PhotoAvatar
                    name={row.name}
                    tone={row.name.startsWith('Maya') ? 'pink' : 'warn'}
                    src={memberAvatarSrc(
                      row,
                      row.name.startsWith('Maya')
                        ? `${import.meta.env.BASE_URL}avatars/maya.svg`
                        : row.name.startsWith('Leo')
                          ? `${import.meta.env.BASE_URL}avatars/leo.svg`
                          : undefined,
                    )}
                    emoji={kidEmoji(row)}
                    size={40}
                  />
                  <div>
                    <strong>{row.name}{row.age ? ` · Age ${row.age}` : ''}</strong>
                    <div className="muted">{row.detail}</div>
                  </div>
                </div>
                <div className="cluster">
                  <Link className="hb-pill" to={`/photo?member=${row.id}`}>📷 Edit</Link>
                  {canRemove ? (
                    <button type="button" className="btn btn-small btn-ghost" onClick={() => setConfirmMemberId(row.id)}>
                      Remove
                    </button>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="stack">
        <p className="section-kicker">PETS</p>
        {pets.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>No pets added yet.</p>
        ) : (
          pets.map((row) => (
            <div key={row.id} className="hb-card-sage split member-line">
              <div className="person">
                <PhotoAvatar
                  name={row.name}
                  tone="plain"
                  src={memberAvatarSrc(row, row.id === 'mem-miso' || row.name === 'Miso' ? `${import.meta.env.BASE_URL}avatars/miso.svg` : undefined)}
                  emoji="🐕"
                  size={40}
                />
                <div>
                  <strong>{row.name}</strong>
                  <div>{row.detail || 'Pet'}</div>
                </div>
              </div>
              <div className="pet-member-actions">
                <Link className="hb-pill" to={`/photo?member=${row.id}`}>📷 Edit</Link>
                <Link className="pet-notes" to={`/house?member=${row.id}`}>
                  <span>{state.items.filter((item) => item.memberId === row.id || item.detail?.trim().toLowerCase() === row.name.trim().toLowerCase()).length}</span>
                  <span>Notes</span>
                </Link>
                {canRemove ? (
                  <button type="button" className="btn btn-small btn-ghost" onClick={() => setConfirmMemberId(row.id)}>
                    Remove
                  </button>
                ) : null}
              </div>
            </div>
          ))
        )}
      </div>

      {memberNotePhotos.length > 0 ? (
        <div className="stack" data-testid="family-pets-photos">
          <p className="section-kicker">FAMILY & PET PHOTOS</p>
          <div className="photo-grid">
            {memberNotePhotos.map((photo) => (
              <Link key={photo.id} to={`/knowledge/${photo.noteId}`} className="photo card card-link" style={{ margin: 0, textDecoration: 'none' }}>
                <PhotoImg src={photo.src} alt={photo.caption} />
                <div className="muted" style={{ marginTop: 6, fontSize: 13 }}>{photo.caption}</div>
              </Link>
            ))}
          </div>
        </div>
      ) : null}

      {showAddForm ? (
        <form
          className="card stack"
          onSubmit={(event) => {
            event.preventDefault();
            if (!name.trim() || saving) return;
            const trimmedName = name.trim();
            const trimmedDetail = detail.trim();
            const memberKind = kind;
            const file = photoFile;
            setSaving(true);
            setError('');
            void (async () => {
              try {
                const id = `mem-${Date.now()}`;
                const photo = file ? await storeMemberPhoto(file, id) : undefined;
                const current = stateRef.current;
                const nextMembers = [
                  ...(current.householdMembers ?? []),
                  { id, kind: memberKind, name: trimmedName, detail: trimmedDetail, photo, updatedAt: new Date().toISOString() },
                ];
                const next = { ...current, householdMembers: nextMembers };
                replaceState(next);
                void pushSharedHomeNow(next).catch(() => undefined);
                toast(photo ? 'Member saved with photo' : 'Member saved');
                resetAddForm();
              } catch (caught) {
                setSaving(false);
                setError(caught instanceof Error ? caught.message : 'Could not save that photo.');
              }
            })();
          }}
        >
          <label className="member-photo-pick">
            {photoPreview ? (
              <img className="member-photo-preview" src={photoPreview} alt="Member photo preview" data-testid="member-photo-preview" />
            ) : (
              <span className="member-photo-preview-fallback" aria-hidden>📷</span>
            )}
            <span>
              <strong>{photoPreview ? 'Photo ready' : 'Take a photo'}</strong>
              <div className="muted">Optional. Saved with this person.</div>
            </span>
            <input
              type="file"
              accept="image/*"
              hidden
              data-testid="member-add-photo"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = '';
                choosePhoto(file);
              }}
            />
          </label>
          <label className="field">
            <span className="field-label">Name</span>
            <input value={name} onChange={(event) => setName(event.target.value)} />
          </label>
          <label className="field">
            <span className="field-label">Details</span>
            <input value={detail} onChange={(event) => setDetail(event.target.value)} placeholder={kind === 'pet' ? 'Breed, age, care notes' : 'Age or care notes'} />
          </label>
          <label className="field">
            <span className="field-label">Type</span>
            <select value={kind} onChange={(event) => setKind(event.target.value as HouseholdMember['kind'])}>
              <option value="child">Child</option>
              <option value="family">Family member</option>
              <option value="pet">Pet</option>
            </select>
          </label>
          {error ? <p className="notice">{error}</p> : null}
          <div className="cluster">
            <button className="btn" type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save member'}</button>
            <button className="btn btn-ghost" type="button" onClick={resetAddForm}>Cancel</button>
          </div>
        </form>
      ) : null}

      {canRemove ? (
        <div className="v3-bottom-cta">
          <button className="btn btn-soft btn-block" type="button" onClick={openAdd}>+ Add Child, Family Member, or Pet</button>
        </div>
      ) : null}

      {confirmMemberId ? (
        <Modal title="Remove member" onClose={() => setConfirmMemberId('')}>
          <h2>Remove this household member?</h2>
          <p className="muted">{memberRemovalSummary(members.find((row) => row.id === confirmMemberId)?.name || 'this person')}</p>
          <div className="cluster">
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => {
                const targetName = members.find((row) => row.id === confirmMemberId)?.name || 'Member';
                if (!removeHouseholdMember(confirmMemberId)) {
                  toast('Could not save on this device.');
                  return;
                }
                void pushSharedHomeNow({
                  ...stateRef.current,
                  householdMembers: (stateRef.current.householdMembers ?? []).filter((row) => row.id !== confirmMemberId),
                }).catch(() => undefined);
                setConfirmMemberId('');
                toast(`${targetName} removed`);
              }}
            >
              Remove member
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => setConfirmMemberId('')}>Keep them</button>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
