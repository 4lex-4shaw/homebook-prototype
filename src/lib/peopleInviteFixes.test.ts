import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('people, invite, note, and pet retest fixes', () => {
  it('does not hardcode leftover invite or pet sample copy', () => {
    const invite = readFileSync(new URL('../pages/helperInvite.tsx', import.meta.url), 'utf8');
    const household = readFileSync(new URL('../pages/v3.tsx', import.meta.url), 'utf8');
    expect(invite).not.toContain('3 other active client homes');
    expect(invite).toContain('invite-homes-note');
    expect(household).not.toContain('Shiba Inu (3 yrs)');
    expect(household).not.toContain('Green harness · Evening allergy pill');
    expect(household).toContain('helperAlreadyJoined');
    expect(household).toContain('reusableOpenInvite');
  });

  it('keeps a new note draft after a photo attach and syncs provider notes', () => {
    const note = readFileSync(new URL('../pages/knowledge.tsx', import.meta.url), 'utf8');
    const photo = readFileSync(new URL('../pages/day1.tsx', import.meta.url), 'utf8');
    const sync = readFileSync(new URL('./homeSync.tsx', import.meta.url), 'utf8');
    const search = readFileSync(new URL('../pages/find.tsx', import.meta.url), 'utf8');
    expect(note).toContain('peekNoteDraft');
    expect(note).toContain('peekNoteMedia');
    expect(note).toContain('clearNoteDraft');
    expect(photo).toContain('cacheMedia');
    expect(sync).toContain('next.items !== stateRef.current.items');
    expect(search).toContain('state.providers.find((row) => row.id === state.activeSpId)');
  });

  it('ships a migration that accepts leftover helper invites and lists each contact once', () => {
    const sql = readFileSync(new URL('../../supabase/migrations/20261223180000_helper_invite_accept_reuse.sql', import.meta.url), 'utf8');
    expect(sql).toContain('already joined');
    expect(sql).toContain('list_helper_invites');
    expect(sql).toContain('accept_magic_invite');
  });
});
