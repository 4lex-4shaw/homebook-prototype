import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { shouldShowAccountFirstRun, type AccountOnboardingStatus } from './accountOnboarding';
import { hideQuickSetupForJoinedHome, quickSetupComplete, quickSetupItems } from './quickSetup';

const fresh: AccountOnboardingStatus = {
  completed: false,
  hasMembership: false,
  hasProviderProfile: false,
  established: false,
  passkeyPromptDismissed: false,
  passkeySetupSkipped: false,
  passkeyRegistered: false,
  source: 'server',
};

describe('returning users skip first-run setup', () => {
  it('hides the checklist after logout when the server says onboarding is done', () => {
    expect(shouldShowAccountFirstRun({
      demo: false,
      joinedExistingHome: false,
      localDismissed: false,
      localComplete: false,
      status: { ...fresh, completed: true, hasMembership: true, established: true },
    })).toBe(false);
  });

  it('still shows the checklist once for a new owner whose server marker is empty', () => {
    expect(shouldShowAccountFirstRun({
      demo: false,
      joinedExistingHome: false,
      localDismissed: false,
      localComplete: false,
      status: { ...fresh, hasMembership: true, established: true },
    })).toBe(true);
  });

  it('does not treat a cleared localStorage flag as a new account when homes already exist', () => {
    expect(shouldShowAccountFirstRun({
      demo: false,
      joinedExistingHome: false,
      localDismissed: false,
      localComplete: false,
      status: {
        completed: true,
        hasMembership: true,
        hasProviderProfile: false,
        established: true,
        passkeyPromptDismissed: false,
        passkeySetupSkipped: false,
        passkeyRegistered: false,
        source: 'fallback',
      },
    })).toBe(false);
    expect(hideQuickSetupForJoinedHome({
      demo: false,
      joinedExistingHome: false,
      dismissed: false,
      complete: false,
      visitedCount: 0,
      establishedAccount: true,
      firstHomeSession: false,
    })).toBe(true);
  });

  it('lets a brand-new home created in this session see the checklist before the marker exists', () => {
    expect(shouldShowAccountFirstRun({
      demo: false,
      joinedExistingHome: false,
      localDismissed: false,
      localComplete: false,
      firstHomeSession: true,
      status: {
        completed: false,
        hasMembership: true,
        hasProviderProfile: false,
        established: true,
        passkeyPromptDismissed: false,
        passkeySetupSkipped: false,
        passkeyRegistered: false,
        source: 'fallback',
      },
    })).toBe(true);
  });

  it('hides the checklist for invited owners joining a home that is already set up', () => {
    expect(shouldShowAccountFirstRun({
      demo: false,
      joinedExistingHome: true,
      localDismissed: false,
      localComplete: false,
      status: fresh,
    })).toBe(false);
  });

  it('hides the checklist after every item is done, even if the local visit list is empty', () => {
    const items = quickSetupItems({ hasEntry: true, hasHelper: true, hasNote: true });
    expect(quickSetupComplete(items)).toBe(true);
    expect(hideQuickSetupForJoinedHome({
      demo: false,
      joinedExistingHome: false,
      dismissed: false,
      complete: true,
      visitedCount: 0,
    })).toBe(true);
  });

  it('stores completion on the server and backfills existing memberships', () => {
    const sql = readFileSync(new URL('../../supabase/migrations/20261231180000_account_onboarding.sql', import.meta.url), 'utf8');
    const card = readFileSync(new URL('../components/QuickSetup.tsx', import.meta.url), 'utf8');
    const cleanup = readFileSync(new URL('./sessionCleanup.ts', import.meta.url), 'utf8');
    const welcome = readFileSync(new URL('../pages/welcome.tsx', import.meta.url), 'utf8');
    expect(sql).toContain('create table if not exists household.account_onboarding');
    expect(sql).toContain('grant select on table household.account_onboarding to authenticated');
    expect(sql).toContain('account_onboarding_self_select');
    expect(sql).toContain('replica identity full');
    expect(sql).toContain('alter publication supabase_realtime add table household.account_onboarding');
    expect(sql).toContain('from household.memberships');
    expect(sql).toContain('from household.provider_memberships');
    expect(sql).toContain('from household.provider_accounts');
    expect(sql).toContain('join auth.users u on u.id = existing.user_id');
    expect(sql).toContain('references auth.users (id) on delete cascade');
    expect(sql).toContain('public.my_account_onboarding');
    expect(sql).toContain('public.complete_account_onboarding');
    expect(sql).toContain('grant execute on function public.my_account_onboarding() to authenticated, service_role');
    expect(sql).not.toContain('Do not apply it live');
    expect(card).toContain('completeAccountOnboarding');
    expect(card).toContain('loadAccountOnboarding');
    expect(card).toContain('watchAccountOnboarding');
    expect(cleanup).toContain('resetAccountOnboardingMemory');
    expect(welcome).toContain('loadAccountOnboarding');
    expect(welcome).toContain('PhoneSignInPanel');
    expect(welcome).toContain('needsAccountEmail');
  });

  it('stores Face ID prompt dismissal on the same per-account onboarding row', () => {
    const sql = readFileSync(new URL('../../supabase/migrations/20270101160000_passkey_prompt_dismissed.sql', import.meta.url), 'utf8');
    expect(sql).toContain('passkey_prompt_dismissed_at');
    expect(sql).toContain('account_onboarding_self_insert');
    expect(sql).toContain('account_onboarding_self_update');
    expect(sql).toContain('public.dismiss_passkey_prompt');
    expect(sql).toContain('passkey_setup_skipped_at');
    expect(sql).toContain('passkey_registered_at');
    expect(sql).toContain('public.skip_passkey_setup');
    expect(sql).toContain('public.mark_passkey_registered');
    expect(sql).toContain('grant execute on function public.dismiss_passkey_prompt() to authenticated, service_role');
    expect(sql).toContain('user_id = (select auth.uid())');
    const onboarding = readFileSync(new URL('./accountOnboarding.ts', import.meta.url), 'utf8');
    expect(onboarding).toContain("throw new Error(result.error?.message || 'Could not save that choice.')");
    expect(onboarding).not.toContain('passkeyPromptDismissed: true');
  });
});
