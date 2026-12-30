import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { emptyHomeState } from '../data/load';
import { mergeHousehold, recordsFromState, recordsNeedPush } from './household';
import { inviteSentence } from './homeMessages';
import { forgetHelperInvitesForProvider, makeMagicInvite, readMagicInvites, saveMagicInvite } from './magicInvite';
import { consolidateProviderSchedule } from './providerIdentity';
import { isListedProvider } from './providers';
import type { Provider } from './types';

const MIGRATION = readFileSync(new URL('../../supabase/migrations/20261225200000_provider_removal_home_scope.sql', import.meta.url), 'utf8');

function gail(overrides: Partial<Provider> = {}): Provider {
  return {
    id: 'sp-gail',
    name: 'Gail',
    kind: 'cleaner',
    service: 'Cleaner',
    bio: '',
    rate: 0,
    durationMin: 60,
    venmo: '',
    zelle: '',
    phone: '2125550101',
    email: 'gail@example.com',
    active: true,
    bookable: true,
    color: '#1f4d3c',
    slotTemplates: [],
    updatedAt: '2026-12-25T17:59:21.000Z',
    ...overrides,
  };
}

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  };
}

describe('provider removal home scope', () => {
  it('revokes membership and invites for one home_id only', () => {
    expect(MIGRATION).toContain('create table if not exists household.provider_access_revocations');
    expect(MIGRATION).toContain('primary key (home_id, sp_id)');
    expect(MIGRATION).toContain('perform household.drop_provider_home_access(v_home, p_sp_id)');
    expect(MIGRATION).toContain('perform household.drop_provider_home_access(p_home_id, p_sp_id)');
    expect(MIGRATION).toContain('where home_id = p_home_id and role = \'provider\' and sp_id = p_sp_id');
    expect(MIGRATION).toContain('delete from household.provider_memberships\n  where home_id = p_home_id and sp_id = p_sp_id');
    expect(MIGRATION).not.toMatch(/delete from household\.memberships\s+where role = 'provider' and sp_id/);
    expect(MIGRATION).toContain('household.provider_lacks_home_access');
    expect(MIGRATION).toContain('if household.provider_lacks_home_access(p_home_id, p_sp_id) then');
    expect(MIGRATION).toContain('return jsonb_build_object(\'ok\', true, \'linked\', false)');
    expect(MIGRATION).toContain('already_member');
    expect(MIGRATION).toContain('v_existing_at >= v_updated');
    expect(MIGRATION).toContain('alter publication supabase_realtime add table household.records');
  });

  it('lets a co-owner merge pick up a removed provider and not resurrect them from a stale push payload', () => {
    const local = emptyHomeState();
    local.providers = [gail()];
    const removedAt = '2026-12-25T18:07:30.000Z';
    const remote = [{
      kind: 'provider' as const,
      id: 'sp-gail',
      payload: { ...gail({ active: false, removedAt, updatedAt: removedAt }) },
      updated_at: removedAt,
      deleted_at: null,
    }];
    const merged = mergeHousehold(local, remote);
    expect(merged.providers[0]?.removedAt).toBe(removedAt);
    expect(merged.providers[0]?.active).toBe(false);
    expect(isListedProvider(merged.providers[0]!)).toBe(false);

    const stalePush = recordsFromState(local, [], '2026-12-25T18:08:00.000Z');
    expect(recordsNeedPush(stalePush.records, remote)).toBe(true);
    const afterPull = recordsFromState(merged, [], '2026-12-25T18:08:00.000Z');
    expect(afterPull.records[0]?.payload).toMatchObject({ removedAt, active: false });
    expect(recordsNeedPush(afterPull.records, remote)).toBe(false);
  });

  it('does not treat a removed provider as still having access when re-inviting', () => {
    expect(inviteSentence('Gail', 'gail@example.com', { ok: true, status: 'already_member', error: '', account: 'existing' }))
      .toMatch(/already has access/);
    const home = readFileSync(new URL('./homeMessages.ts', import.meta.url), 'utf8');
    expect(home).toContain('was removed from this home');
    expect(home).toContain('if (!provider.removedAt && !provider.leftAt && !provider.directoryHidden && provider.active !== false)');
    const helper = readFileSync(new URL('./helperInviteStatus.ts', import.meta.url), 'utf8');
    expect(helper).toContain('if (provider.removedAt || provider.leftAt || provider.directoryHidden || provider.active === false) return false');
    expect(helper).toContain('if (gate.member) return true');
    expect(helper).toContain('magicInviteHasEnded');
  });

  it('clears local helper invites for the removed provider on this home only', () => {
    const storage = memoryStorage();
    saveMagicInvite(makeMagicInvite({
      homeName: '130 Fulton St',
      address: '130 Fulton St, 6A',
      helperName: 'Gail',
      role: 'Cleaner',
      language: 'en',
      contact: 'gail@example.com',
      spId: 'sp-gail',
      token: 'tok-gail',
    }), storage);
    saveMagicInvite(makeMagicInvite({
      homeName: '130 Fulton St',
      address: '130 Fulton St, 6A',
      helperName: 'Remy',
      role: 'Cleaner',
      language: 'en',
      contact: 'remy@example.com',
      spId: 'sp-remy',
      token: 'tok-remy',
    }), storage);
    forgetHelperInvitesForProvider({ id: 'sp-gail', email: 'gail@example.com', phone: '2125550101' }, storage);
    expect(readMagicInvites(storage).map((row) => row.spId)).toEqual(['sp-remy']);
  });

  it('keeps the same provider on Home B after Home A drops off the consolidated schedule', () => {
    const jobs = consolidateProviderSchedule([
      {
        homeId: 'home-chelsea',
        homeName: 'Chelsea Apt 4B',
        homeAddress: '412 West 22nd Street, Apt 4B',
        spId: 'sp-gail-chelsea',
        visits: [{ id: 'v-chelsea', spId: 'sp-gail-chelsea', start: '2026-12-26T16:00:00.000Z', end: '2026-12-26T17:00:00.000Z', status: 'scheduled', title: 'Walk' }],
        appointments: [],
      },
    ], 'home-chelsea');
    expect(jobs.map((job) => job.homeId)).toEqual(['home-chelsea']);
    expect(jobs.some((job) => job.homeId === 'home-fulton')).toBe(false);
    expect(MIGRATION).toContain('where not household.provider_lacks_home_access(roles.home_id, roles.sp_id)');
    expect(MIGRATION).toContain('or (\n            m.sp_id is not null\n            and not household.provider_lacks_home_access(m.home_id, m.sp_id)\n          )');
  });
});
