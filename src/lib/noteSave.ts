import type { KbItem } from './types';

export const PHOTO_NOTE_TITLE = 'Home photo';
export const UNSAVED_PHOTO_COPY = 'This photo is not saved yet. Save the note to keep it.';
export const SAVED_PHOTO_COPY = 'Photo saved with this note.';
export const LEAVE_UNSAVED_PHOTO_COPY = 'This photo is not saved. Leave without saving?';

export function noteHasPhoto(images: Array<{ src?: string }> | undefined): boolean {
  return Boolean(images?.some((image) => Boolean(image.src)));
}

/** Photo-only notes can save with an empty body. Auto-title when a photo is attached. */
export function prepareNoteSave(draft: Pick<KbItem, 'title' | 'body' | 'images'>):
  | { ok: true; title: string; body: string }
  | { ok: false; reason: string } {
  const hasPhoto = noteHasPhoto(draft.images);
  const title = draft.title.trim() || (hasPhoto ? PHOTO_NOTE_TITLE : '');
  const body = draft.body.trim();
  if (!title) return { ok: false, reason: 'Add a title and a note before saving.' };
  if (!body && !hasPhoto) return { ok: false, reason: 'Add a title and a note before saving.' };
  const bytes = new TextEncoder().encode(`${title}\n${body}`).length;
  if (bytes > 48_000) return { ok: false, reason: 'This note is too long to save. Shorten it to under 48,000 characters.' };
  return { ok: true, title, body };
}

export function noteHasUnsavedPhotos(isNew: boolean, images: Array<{ src?: string }> | undefined): boolean {
  return isNew && noteHasPhoto(images);
}
