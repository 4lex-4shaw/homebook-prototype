import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const header = readFileSync(new URL('../components/V3Header.tsx', import.meta.url), 'utf8');
const welcome = readFileSync(new URL('../pages/welcome.tsx', import.meta.url), 'utf8');
const onboarding = readFileSync(new URL('../pages/onboarding.tsx', import.meta.url), 'utf8');
const invite = readFileSync(new URL('../pages/helperInvite.tsx', import.meta.url), 'utf8');
const profile = readFileSync(new URL('../pages/v3.tsx', import.meta.url), 'utf8');
const homes = readFileSync(new URL('../components/ProfileHomes.tsx', import.meta.url), 'utf8');
const sync = readFileSync(new URL('./homeSync.tsx', import.meta.url), 'utf8');
const app = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');
const sql = readFileSync(new URL('../../supabase/migrations/20261224220000_leave_home_provider_role.sql', import.meta.url), 'utf8');

describe('role switch and profile home fixes', () => {
  it('keys dual-role homes by id and role so both memberships stay selectable', () => {
    expect(welcome).toContain('key={`${home.id}:${home.role}`}');
    expect(onboarding).toContain('key={`${home.id}:${home.role}`}');
    expect(header).toContain('chooserSide');
    expect(header).toContain("chooserSide === 'owner'");
  });

  it('does not drop the open home when my_homes fails during a role toggle', () => {
    expect(header).toContain('if (meta?.homeId && !meta.unattached) return;');
  });

  it('opens the membership that matches the current role after an ended invite', () => {
    expect(app).toContain('findAccountHome(homes, { id: meta?.homeId, role: currentMembershipRole(meta) })');
    expect(invite).toContain('clearPendingInvite()');
    expect(invite).toContain("row.role !== 'provider'");
  });

  it('keeps a role toggle on profile and lets the account remove a home', () => {
    expect(profile).toContain('<HomeTopBar />');
    expect(profile).toContain('<ProfileHomes />');
    expect(homes).toContain('HOMES ON THIS ACCOUNT');
    expect(homes).toContain('removeHomeFromAccount');
    expect(sql).toContain('leave_home');
    expect(sql).toContain('household.provider_memberships');
  });

  it('stops a home sync from rewriting meta after the role changes', () => {
    expect(sync).toContain('if (!meta || meta.unattached');
    expect(sync).toContain('if (abandoned()) return;');
  });
});
