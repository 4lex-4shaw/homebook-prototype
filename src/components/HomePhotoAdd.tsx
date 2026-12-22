import { useEffect, useRef, useState } from 'react';
import { imageTypeProblem } from '../lib/images';
import {
  confirmRoomChoices,
  defaultConfirmRoomId,
  previewObjectUrl,
  revokePreviewUrl,
} from '../lib/photoConfirm';
import { PHOTO_SAVED_COPY, saveHomePhoto } from '../lib/photoUpload';
import { PHOTO_SHARE_SYNC_FAILED, pushSharedHomeNow, sharedPhotoError } from '../lib/sharedPhoto';
import type { RoomGuide } from '../lib/rooms';
import type { State } from '../lib/types';
import { PhotoConfirmCard } from './PhotoConfirmCard';
import { useToast } from './ui';

export function HomePhotoAdd({
  rooms,
  selectedRoomId,
  inputTestId = 'home-add-photo',
  addLabel = 'Add photo',
  homeState,
  onSaved,
}: {
  rooms: RoomGuide[];
  selectedRoomId?: string;
  inputTestId?: string;
  addLabel?: string;
  homeState: State;
  onSaved: (saved: { rooms: RoomGuide[]; src: string; roomId: string }) => void;
}) {
  const toast = useToast();
  const previewRef = useRef('');
  const [pending, setPending] = useState<{ file: File; previewUrl: string } | null>(null);
  const [roomId, setRoomId] = useState(() => defaultConfirmRoomId(rooms, selectedRoomId));
  const [caption, setCaption] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!pending) setRoomId(defaultConfirmRoomId(rooms, selectedRoomId));
  }, [pending, rooms, selectedRoomId]);

  useEffect(() => () => revokePreviewUrl(previewRef.current), []);

  useEffect(() => {
    if (!pending) return;
    const onLeave = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = 'This photo is not saved. Leave without saving?';
    };
    const onClick = (event: MouseEvent) => {
      const link = (event.target as HTMLElement | null)?.closest('a');
      if (!link) return;
      if (!window.confirm('This photo is not saved. Leave without saving?')) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    window.addEventListener('beforeunload', onLeave);
    document.addEventListener('click', onClick, true);
    return () => {
      window.removeEventListener('beforeunload', onLeave);
      document.removeEventListener('click', onClick, true);
    };
  }, [pending]);

  const clearPending = () => {
    revokePreviewUrl(previewRef.current);
    previewRef.current = '';
    setPending(null);
    setCaption('');
    setError('');
    setSaving(false);
  };

  const choose = (file: File | undefined) => {
    if (!file) {
      toast('Choose a photo to add.');
      return;
    }
    const problem = imageTypeProblem(file);
    if (problem) {
      toast(problem);
      return;
    }
    revokePreviewUrl(previewRef.current);
    const previewUrl = previewObjectUrl(file);
    previewRef.current = previewUrl;
    setPending({ file, previewUrl });
    setRoomId(defaultConfirmRoomId(rooms, selectedRoomId));
    setCaption('');
    setError('');
  };

  const save = () => {
    if (!pending || saving) return;
    setSaving(true);
    setError('');
    void (async () => {
      try {
        const saved = await saveHomePhoto({
          rooms,
          selectedRoomId: roomId,
          file: pending.file,
          caption,
        });
        await pushSharedHomeNow({ ...homeState, rooms: saved.rooms });
        onSaved(saved);
        toast(PHOTO_SAVED_COPY);
        clearPending();
      } catch (caught) {
        const message = sharedPhotoError(caught) || PHOTO_SHARE_SYNC_FAILED;
        setError(message);
        toast(message);
        setSaving(false);
      }
    })();
  };

  return (
    <div className="stack">
      <label className="btn btn-small btn-ghost">
        {saving ? 'Saving…' : addLabel}
        <input
          type="file"
          accept="image/*"
          hidden
          data-testid={inputTestId}
          disabled={saving}
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            choose(file);
          }}
        />
      </label>
      {pending ? (
        <PhotoConfirmCard
          previewUrl={pending.previewUrl}
          rooms={confirmRoomChoices(rooms)}
          roomId={roomId}
          onRoomId={setRoomId}
          caption={caption}
          onCaption={setCaption}
          saving={saving}
          error={error}
          onSave={save}
          onCancel={clearPending}
        />
      ) : null}
    </div>
  );
}
