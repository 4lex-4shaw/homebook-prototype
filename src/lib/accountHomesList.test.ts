import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ACCOUNT_HOMES_CACHE_MS,
  forgetAccountHomesCache,
  homesListErrorCopy,
  listAccountHomes,
  nextHomeAfterLoss,
  type AccountHome,
} from './account';
import { supabase } from './supabaseClient';

const ownerHome: AccountHome = {
  id: 'c56fe44e-b814-4ffa-8937-c95a383381f8',
  name: '130 Fulton St',
  address: '130 Fulton St, 6A, New York City, NY 10038',
  role: 'customer',
  is_owner: true,
  recovery_key: 'owner-key',
};

beforeEach(() => {
  forgetAccountHomesCache();
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-24T19:41:52.000Z'));
});

afterEach(() => {
  forgetAccountHomesCache();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('account home list', () => {
  it('reuses one my_homes response for a burst of callers', async () => {
    const rpc = vi.spyOn(supabase, 'rpc').mockResolvedValue({ data: [ownerHome], error: null } as never);
    const [first, second] = await Promise.all([listAccountHomes(), listAccountHomes()]);
    expect(first).toEqual([ownerHome]);
    expect(second).toEqual([ownerHome]);
    expect(rpc).toHaveBeenCalledTimes(1);
    await expect(listAccountHomes()).resolves.toEqual([ownerHome]);
    expect(rpc).toHaveBeenCalledTimes(1);
    vi.setSystemTime(Date.now() + ACCOUNT_HOMES_CACHE_MS + 1);
    await expect(listAccountHomes()).resolves.toEqual([ownerHome]);
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it('does not treat a rate-limited list as an empty account', async () => {
    vi.spyOn(supabase, 'rpc').mockResolvedValue({ data: null, error: { message: 'too many requests' } } as never);
    await expect(listAccountHomes()).rejects.toThrow(/too many requests/);
    await expect(listAccountHomes({ fresh: true })).rejects.toThrow(/too many requests/);
    forgetAccountHomesCache();
    await expect(listAccountHomes({ fresh: true })).rejects.toThrow(/too many requests/);
    expect(homesListErrorCopy('too many requests')).toBe('Too many attempts. Wait a bit and try again.');
  });

  it('opens the remaining managed home after the cached home is gone', () => {
    const gone = 'ca2845ea-deleted-home';
    const provider: AccountHome = {
      id: 'provider-home',
      name: 'Client home',
      address: '1 Client St',
      role: 'provider',
      sp_id: 'sp-1',
      recovery_key: null,
    };
    expect(nextHomeAfterLoss([ownerHome, provider], gone)?.id).toBe(ownerHome.id);
    expect(nextHomeAfterLoss([provider], gone)?.id).toBe(provider.id);
    expect(nextHomeAfterLoss([], gone)).toBeUndefined();
  });

  it('never treats a failed home list as lost access or no home', () => {
    const sync = readFileSync(new URL('./homeSync.tsx', import.meta.url), 'utf8');
    const welcome = readFileSync(new URL('../pages/welcome.tsx', import.meta.url), 'utf8');
    const roleSwitch = readFileSync(new URL('../components/RoleSwitch.tsx', import.meta.url), 'utf8');
    const home = readFileSync(new URL('../pages/home.tsx', import.meta.url), 'utf8');
    expect(sync).not.toContain('.catch(() => false)');
    expect(sync).toContain('nextHomeAfterLoss');
    expect(sync).toContain('homesListErrorCopy');
    expect(welcome).not.toContain("catch {\n        if (!stop) setStep('home');");
    expect(welcome).toContain('homes-list-retry');
    expect(welcome).toContain('Could not load your homes');
    expect(roleSwitch).not.toContain('if (!stop) setHomes([])');
    expect(roleSwitch).not.toContain('listAccountHomes().catch(() => homes)');
    expect(home).toContain('nextHomeAfterLoss');
  });
});
