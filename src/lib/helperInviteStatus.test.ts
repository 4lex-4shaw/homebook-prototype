import { describe, expect, it } from 'vitest';
import { dedupeHelperInvites, inviteContactKey, pendingInvitesForOpenHelpers, providerHasAcceptedInvite } from './helperInviteStatus';
import { uniqueNotes } from './homeNotes';
import type { KbItem } from './types';

describe('helper invite status', () => {
  it('normalizes email and phone contacts', () => {
    expect(inviteContactKey(' Pat@Example.COM ')).toBe('pat@example.com');
    expect(inviteContactKey('(917) 555-0101')).toBe('9175550101');
  });

  it('lists each pending helper once and hides helpers who already accepted', () => {
    const rows = [
      { id: '1', name: 'Pat', contact: 'pat@example.com', role: 'Cleaner', createdAt: '2026-12-23T00:00:00.000Z' },
      { id: '2', name: 'Pat', contact: 'PAT@example.com', role: 'Cleaner', createdAt: '2026-12-23T01:00:00.000Z' },
      { id: '3', name: 'Dana', contact: 'dana@example.com', role: 'Walker', createdAt: '2026-12-23T02:00:00.000Z' },
    ];
    expect(dedupeHelperInvites(rows).map((row) => row.id)).toEqual(['1', '3']);
    expect(pendingInvitesForOpenHelpers(rows, { contacts: new Set(['dana@example.com']), spIds: new Set() }).map((row) => row.name)).toEqual(['Pat']);
    expect(providerHasAcceptedInvite({ id: 'sp-dana', email: 'dana@example.com' }, { contacts: new Set(['dana@example.com']), spIds: new Set() })).toBe(true);
  });
});

describe('unique visit packet notes', () => {
  it('keeps one copy when the same instruction is stored twice', () => {
    const note = (id: string): KbItem => ({
      id,
      title: 'please do the kitchen first',
      body: 'please do the kitchen first',
      category: 'kitchen',
      audienceMode: 'override',
      audience: ['all'],
      images: [],
      createdAt: '2026-12-23T00:00:00.000Z',
    });
    expect(uniqueNotes([note('a'), note('b')], true).map((item) => item.id)).toEqual(['a']);
  });
});
