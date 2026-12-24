import { describe, expect, it } from 'vitest';
import { emptyHomeState } from '../data/load';
import { homeSignature, mergeHousehold, recordsFromState } from './household';
import { emptyOwnerProfile, ownerHandleSummary, preferOwnerProfile, withOwnerHandles } from './ownerHandles';
import { absorbV3Record } from './v3State';

describe('owner wallet handles', () => {
  it('stores Venmo without a leading @ and keeps Zelle as typed', () => {
    const next = withOwnerHandles(emptyHomeState(), { venmo: ' @wallet-owner ', zelle: ' owner@email.test ' }, '2026-12-24T15:00:00.000Z');
    expect(next.ownerProfile?.venmo).toBe('wallet-owner');
    expect(next.ownerProfile?.zelle).toBe('owner@email.test');
    expect(next.ownerProfile?.updatedAt).toBe('2026-12-24T15:00:00.000Z');
    expect(ownerHandleSummary(next.ownerProfile)).toEqual({
      venmo: 'wallet-owner',
      zelle: 'owner@email.test',
      venmoLabel: '@wallet-owner',
      zelleLabel: 'owner@email.test',
    });
  });

  it('packs saved handles into the household owner-profile record', () => {
    const state = withOwnerHandles(emptyHomeState(), { venmo: 'wallet-owner', zelle: 'owner@email.test' }, '2026-12-24T15:00:00.000Z');
    const packed = recordsFromState(state, [], '2026-12-24T15:01:00.000Z');
    const row = packed.records.find((record) => record.id === 'owner-profile');
    expect(row?.payload.recordType).toBe('owner_profile');
    expect(row?.payload.venmo).toBe('wallet-owner');
    expect(row?.payload.zelle).toBe('owner@email.test');
    expect(row?.updated_at).toBe('2026-12-24T15:00:00.000Z');
  });

  it('changes the home signature when handles are saved', () => {
    const before = emptyHomeState();
    const after = withOwnerHandles(before, { venmo: 'wallet-owner', zelle: 'owner@email.test' }, '2026-12-24T15:00:00.000Z');
    expect(homeSignature(before)).not.toBe(homeSignature(after));
  });

  it('keeps a newer local handle save when a stale owner profile arrives', () => {
    const local = withOwnerHandles(emptyHomeState(), { venmo: 'wallet-owner', zelle: 'owner@email.test' }, '2026-12-24T15:05:00.000Z');
    const merged = mergeHousehold(local, [
      {
        kind: 'note',
        id: 'owner-profile',
        payload: {
          ...emptyOwnerProfile(),
          recordType: 'owner_profile',
          venmo: '',
          zelle: '',
          updatedAt: '2026-12-24T15:00:00.000Z',
        },
        updated_at: '2026-12-24T15:00:00.000Z',
        deleted_at: null,
      },
    ]);
    expect(merged.ownerProfile?.venmo).toBe('wallet-owner');
    expect(merged.ownerProfile?.zelle).toBe('owner@email.test');
  });

  it('takes a newer remote owner profile', () => {
    const local = withOwnerHandles(emptyHomeState(), { venmo: 'old-handle', zelle: 'old@email.test' }, '2026-12-24T15:00:00.000Z');
    const incoming = {
      ...emptyOwnerProfile(),
      venmo: 'wallet-owner',
      zelle: 'owner@email.test',
      updatedAt: '2026-12-24T15:05:00.000Z',
    };
    expect(preferOwnerProfile(local.ownerProfile, incoming).venmo).toBe('wallet-owner');
    const absorbed = absorbV3Record(local, { ...incoming, recordType: 'owner_profile' });
    expect(absorbed.ownerProfile?.zelle).toBe('owner@email.test');
  });
});
