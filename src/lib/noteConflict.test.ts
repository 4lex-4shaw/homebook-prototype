import { describe, expect, it } from 'vitest';
import { noteDraftIsDirty, noteRemoteIsNewer, noteStamp } from './noteConflict';
import type { KbItem } from './types';

const note = (patch: Partial<KbItem> = {}): KbItem => ({
  id: 'kb-1',
  title: 'Lockbox',
  body: 'Black box by the door',
  category: 'apartment_access',
  audienceMode: 'auto',
  audience: ['all'],
  images: [],
  createdAt: '2026-12-22T12:00:00.000Z',
  updatedAt: '2026-12-22T12:00:00.000Z',
  ...patch,
});

describe('note conflict detection', () => {
  it('treats a later remote stamp as newer', () => {
    expect(noteRemoteIsNewer('2026-12-22T12:05:00.000Z', '2026-12-22T12:00:00.000Z')).toBe(true);
    expect(noteRemoteIsNewer('2026-12-22T12:00:00.000Z', '2026-12-22T12:00:00.000Z')).toBe(false);
  });

  it('detects unsaved typing against the loaded baseline', () => {
    const loaded = note();
    expect(noteDraftIsDirty(loaded, loaded)).toBe(false);
    expect(noteDraftIsDirty(note({ body: 'Black box by the door plus two words' }), loaded)).toBe(true);
  });

  it('reads the note stamp from updatedAt first', () => {
    expect(noteStamp(note({ updatedAt: '2026-12-22T13:00:00.000Z' }))).toBe('2026-12-22T13:00:00.000Z');
  });
});
