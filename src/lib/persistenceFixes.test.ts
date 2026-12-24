import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { prepareNoteSave } from './noteSave';
import { recordsFromState } from './household';
import { emptyHomeState } from '../data/load';
import { splitHomeRepoItems } from './myHome';

describe('persistence fixes', () => {
  it('stores chat media on the message RPCs and keeps list_home_messages volatile', () => {
    const sql = readFileSync(new URL('../../supabase/migrations/20261222193000_message_media_and_voice.sql', import.meta.url), 'utf8');
    expect(sql).toContain('p_media jsonb default null');
    expect(sql).toContain("'media', m.media");
    expect(sql).toContain('volatile');
    expect(sql).toContain('Apply after 20261222192000_provider_writes.sql');
    const client = readFileSync(new URL('./homeMessages.ts', import.meta.url), 'utf8');
    expect(client).toContain('p_media: input.media ?? null');
  });

  it('blocks a note that cannot sync and requires a home address', () => {
    expect(prepareNoteSave({ title: 'Long', body: 'x'.repeat(60_000), images: [] }).ok).toBe(false);
    const backup = readFileSync(new URL('../pages/onboarding.tsx', import.meta.url), 'utf8');
    expect(backup).toContain('requiredPostalAddressError');
    expect(backup).toContain('PostalAddressFields');
  });

  it('syncs voice notes as household records', () => {
    const state = {
      ...emptyHomeState(),
      voiceNotes: [{
        id: 'voice-1',
        kind: 'voice' as const,
        spId: 'sp-pat',
        createdAt: '2026-12-22T12:00:00.000Z',
        transcript: 'The sink is dripping.',
        audioId: 'storage:home-1/voice/clip',
        mimeType: 'audio/webm',
        source: 'recording' as const,
      }],
    };
    const packed = recordsFromState(state, [], '2026-12-22T12:00:00.000Z');
    expect(packed.records.some((row) => row.id === 'voice-1' && row.payload.recordType === 'voice')).toBe(true);
    const split = splitHomeRepoItems(packed.records.map((row) => row.payload as never));
    expect(split.voiceNotes[0]?.transcript).toBe('The sink is dripping.');
  });
});
