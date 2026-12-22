import { useEffect, useRef } from 'react';
import { Field } from './ui';
import {
  CANCEL_PHOTO_LABEL,
  SAVE_PHOTO_LABEL,
  SAVING_PHOTO_LABEL,
  type PhotoRoomChoice,
} from '../lib/photoConfirm';

export function PhotoConfirmCard({
  previewUrl,
  rooms,
  roomId,
  onRoomId,
  caption,
  onCaption,
  saving = false,
  error,
  saveLabel = SAVE_PHOTO_LABEL,
  extraSaveLabel,
  onExtraSave,
  onSave,
  onCancel,
}: {
  previewUrl: string;
  rooms?: PhotoRoomChoice[];
  roomId?: string;
  onRoomId?: (roomId: string) => void;
  caption: string;
  onCaption: (caption: string) => void;
  saving?: boolean;
  error?: string;
  saveLabel?: string;
  extraSaveLabel?: string;
  onExtraSave?: () => void;
  onSave: () => void;
  onCancel: () => void;
}) {
  const cardRef = useRef<HTMLElement>(null);
  const saveRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    cardRef.current?.scrollIntoView({ block: 'start', inline: 'nearest' });
  }, [previewUrl]);

  return (
    <article className="card stack photo-confirm" data-testid="photo-confirm" ref={cardRef}>
      <img className="photo-confirm-preview" src={previewUrl} alt="Selected photo" data-testid="photo-confirm-preview" />
      {rooms && rooms.length && onRoomId ? (
        <Field label="Room">
          <select
            value={roomId ?? rooms[0]?.id ?? ''}
            onChange={(event) => onRoomId(event.target.value)}
            data-testid="photo-confirm-room"
            disabled={saving}
          >
            {rooms.map((room) => (
              <option key={room.id} value={room.id}>
                {room.label}
              </option>
            ))}
          </select>
        </Field>
      ) : null}
      <Field label="Caption">
        <input
          className="inline-input"
          value={caption}
          placeholder="Optional short caption"
          onChange={(event) => onCaption(event.target.value)}
          data-testid="photo-confirm-caption"
          disabled={saving}
        />
      </Field>
      {error ? <p className="notice" data-testid="photo-confirm-error">{error}</p> : null}
      <div className="photo-confirm-actions">
        <button
          type="button"
          className="btn photo-confirm-save"
          data-testid="save-photo"
          ref={saveRef}
          disabled={saving}
          onClick={onSave}
        >
          {saving ? SAVING_PHOTO_LABEL : saveLabel}
        </button>
        {extraSaveLabel && onExtraSave ? (
          <button
            type="button"
            className="btn"
            data-testid="save-note-near-photo"
            disabled={saving}
            onClick={onExtraSave}
          >
            {extraSaveLabel}
          </button>
        ) : null}
        <button
          type="button"
          className="btn btn-ghost"
          data-testid="cancel-photo"
          disabled={saving}
          onClick={onCancel}
        >
          {CANCEL_PHOTO_LABEL}
        </button>
      </div>
    </article>
  );
}
