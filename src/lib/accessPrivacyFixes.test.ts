import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { applyProviderView, redactLockedAccessNotes, stripPrivateVisitFields } from './household';
import { cleanerInvite } from './inviteProfile';
import { classifySyncFailure, LOST_ACCESS_COPY } from './syncFailure';
import { emptyHomeState } from '../data/load';
import type { KbItem, Provider, Visit } from './types';

const helper = {
  id: 'sp-pat',
  name: 'Pat',
  kind: 'cleaner',
} as Provider;

const door: KbItem = {
  id: 'kb-door',
  title: 'Door code',
  body: 'Code 2468',
  category: 'apartment_access',
  audienceMode: 'auto',
  audience: ['all'],
  providerIds: ['all'],
  images: [],
  createdAt: '2026-12-22T00:00:00.000Z',
};

describe('access and privacy fixes', () => {
  it('hides door codes from a helper outside the visit window', () => {
    expect(redactLockedAccessNotes([door], false)[0]?.body).toBe('');
    expect(redactLockedAccessNotes([door], true)[0]?.body).toBe('Code 2468');
    const view = applyProviderView(emptyHomeState(), [{
      kind: 'note',
      id: door.id,
      payload: { ...door },
      updated_at: door.createdAt,
      deleted_at: null,
    }, {
      kind: 'provider',
      id: helper.id,
      payload: { ...helper },
      updated_at: door.createdAt,
      deleted_at: null,
    }], helper, false);
    expect(view.items.find((item) => item.id === door.id)?.body).toBe('');
  });

  it('keeps owner-private provider notes out of invite profiles and visit payloads', () => {
    const profile = cleanerInvite({
      ...helper,
      notes: 'Pays late',
      bio: 'Weekly',
    } as Provider, { name: 'Home', address: '1 Main' });
    expect(profile.notes).toBe('');
    const visit = stripPrivateVisitFields({
      id: 'visit-1',
      confirmProfile: { notes: 'Pays late' },
    } as Visit & { confirmProfile: { notes: string } });
    expect(visit.confirmProfile).toBeUndefined();
  });

  it('clears a removed co-owner cache when member_pull says not allowed', () => {
    expect(classifySyncFailure('not allowed', 'co_owner')).toEqual({
      kind: 'access_ended',
      retry: false,
      clear: true,
      message: LOST_ACCESS_COPY,
    });
    expect(classifySyncFailure('not allowed').kind).toBe('retry');
  });

  it('ships the privacy migration and leave-home RPC', () => {
    const sql = readFileSync(new URL('../../supabase/migrations/20261222191000_provider_privacy_and_leave_home.sql', import.meta.url), 'utf8');
    expect(sql).toContain('helper_in_visit_window');
    expect(sql).toContain("r.payload - 'confirmProfile'");
    expect(sql).toContain('function public.leave_co_owner');
    expect(sql).toContain('Apply after 20261222190200_vendor_pass_list_revoke.sql');
  });
});
