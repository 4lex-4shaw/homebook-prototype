import { describe, expect, it } from 'vitest';
import { PHOTO_NOTE_TITLE, prepareNoteSave } from './noteSave';

describe('photo-only note save', () => {
  it('saves a note that has a photo even when the body is empty', () => {
    const prepared = prepareNoteSave({
      title: 'Lockbox',
      body: '',
      images: [{ id: 'img-1', src: 'storage:home-1/notes/img-1.jpg', caption: '' }],
    });
    expect(prepared).toEqual({ ok: true, title: 'Lockbox', body: '' });
  });

  it('auto-titles a photo-only note when the title is blank', () => {
    const prepared = prepareNoteSave({
      title: '  ',
      body: '',
      images: [{ id: 'img-1', src: 'media:img-1', caption: '' }],
    });
    expect(prepared).toEqual({ ok: true, title: PHOTO_NOTE_TITLE, body: '' });
  });

  it('still asks for a title and a note when there is no photo', () => {
    expect(prepareNoteSave({ title: '', body: '', images: [] })).toEqual({
      ok: false,
      reason: 'Add a title and a note before saving.',
    });
  });
});
