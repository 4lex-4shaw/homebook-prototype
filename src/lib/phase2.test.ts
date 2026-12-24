import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { householdRole, canManageHousehold, canTransferOrDelete, helperScope, coOwnerSeesPrivateNotes, coOwnerSeesVault } from './coOwner';
import { inviteIsOpen, inviteProblem, makeMagicInvite, demoInvite } from './magicInvite';
import { contactKind, homeNameFromAddress, nextOnboardingStep, oneStepHomeProblem, otpProblem } from './onboarding';
import { roleHelperScope, roleManagesHome, roleSeesPrivateNotes, roleSeesVault } from './permissions';
import { dismissQuickSetup, emptyQuickSetup, hideQuickSetupForJoinedHome, quickSetupComplete, quickSetupItems, readQuickSetup, writeQuickSetup } from './quickSetup';
import { leakedHomeFields, publicPassView, demoPass, makeVendorPass, passWindowProblem } from './vendorPass';
import type { KbItem, Provider, Visit } from './types';

const memory = () => {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  };
};

describe('passwordless onboarding state', () => {
  it('moves from welcome to a code, then a home, then Today', () => {
    expect(contactKind('alex@example.com')).toBe('email');
    expect(contactKind('917-555-0100')).toBe('phone');
    expect(otpProblem('12')).toBe('Enter the 6-digit code.');
    expect(otpProblem('123456')).toBeNull();
    expect(nextOnboardingStep({ step: 'welcome', channel: 'email', contact: '', signedIn: false, homeReady: false })).toBe('welcome');
    expect(nextOnboardingStep({ step: 'code', channel: 'email', contact: 'alex@example.com', signedIn: false, homeReady: false })).toBe('code');
    expect(nextOnboardingStep({ step: 'home', channel: 'email', contact: 'alex@example.com', signedIn: true, homeReady: false })).toBe('home');
    expect(nextOnboardingStep({ step: 'today', channel: 'email', contact: 'alex@example.com', signedIn: true, homeReady: true })).toBe('today');
    expect(oneStepHomeProblem('412 West 22nd Street')).toBe('Add a city.');
    expect(oneStepHomeProblem('412 West 22nd Street, New York, NY 10011')).toBeNull();
    expect(homeNameFromAddress('412 West 22nd Street, Apt 4B')).toBe('412 West 22nd Street');
  });

  it('tracks and dismisses the three Quick Setup items', () => {
    const storage = memory();
    writeQuickSetup(emptyQuickSetup(), storage);
    const items = quickSetupItems({ hasEntry: false, hasHelper: false, hasNote: false });
    expect(items.map((item) => item.title)).toEqual(['Add Entry & Wi-Fi', 'Invite First Helper', 'Add First Room Note']);
    expect(quickSetupComplete(items)).toBe(false);
    dismissQuickSetup(storage);
    expect(readQuickSetup(storage).dismissed).toBe(true);
    expect(hideQuickSetupForJoinedHome({
      demo: false,
      joinedExistingHome: true,
      dismissed: false,
      complete: false,
      visitedCount: 0,
    })).toBe(true);
  });
});

describe('magic invite token flow', () => {
  it('builds an open invite and rejects a short contact', () => {
    expect(inviteProblem({ name: 'M', role: 'cleaner', language: 'es', contact: 'maria@example.com', channel: 'email' })).toBe('Add their name.');
    expect(inviteProblem({ name: 'Maria Alvarez', role: 'cleaner', language: 'es', contact: '9175550100', channel: 'email' })).toBe('Enter an email address, not a phone number.');
    expect(inviteProblem({ name: 'Maria Alvarez', role: 'cleaner', language: 'es', contact: 'maria@example.com', channel: 'whatsapp' })).toBe('Enter a phone number, not an email.');
    const invite = makeMagicInvite({
      homeName: 'Chelsea apartment',
      address: '412 West 22nd Street',
      helperName: 'Maria Alvarez',
      role: 'Cleaner',
      language: 'es',
      contact: 'maria@example.com',
      now: Date.parse('2026-12-21T00:00:00.000Z'),
      token: 'abc123',
    });
    expect(invite.token).toBe('abc123');
    expect(invite.language).toBe('es');
    expect(inviteIsOpen(invite, Date.parse('2026-12-22T00:00:00.000Z'))).toBe(true);
    expect(inviteIsOpen(invite, Date.parse('2027-02-01T00:00:00.000Z'))).toBe(false);
    expect(demoInvite('demo-helper-maria')?.language).toBe('es');
    expect(demoInvite('demo-helper-expired') && inviteIsOpen(demoInvite('demo-helper-expired')!, Date.parse('2026-12-21T00:00:00.000Z'))).toBe(false);
  });
});

describe('vendor web pass scoping', () => {
  it('shows only selected notes while the window is open', () => {
    const pass = makeVendorPass({
      token: 'live',
      homeName: 'Chelsea apartment',
      vendorName: 'Luis Ortega',
      purpose: 'Kitchen sink',
      startsAt: '2026-12-21T13:00:00.000Z',
      endsAt: '2026-12-21T17:00:00.000Z',
      entryNotes: [{ id: 'door', title: 'Street door', body: 'Ring 4B.' }],
      taskNote: { id: 'sink', title: 'Kitchen sink', body: 'Leak under the sink.' },
    });
    const view = publicPassView(pass, Date.parse('2026-12-21T14:00:00.000Z'));
    expect(view.status).toBe('active');
    if (view.status === 'active') {
      expect(view.pass.entryNotes).toHaveLength(1);
      expect(view.pass.taskNote?.title).toBe('Kitchen sink');
      expect(JSON.stringify(view.pass)).not.toContain('recovery');
      expect(leakedHomeFields(view)).toEqual([]);
    }
  });

  it('hides every home field after expiry or revoke', () => {
    const expired = publicPassView(demoPass('demo-plumber-expired'), Date.parse('2026-12-21T14:00:00.000Z'));
    expect(expired).toEqual({ status: 'expired', reason: 'expired' });
    const revoked = publicPassView(demoPass('demo-plumber-revoked'), Date.now());
    expect(revoked.status).toBe('expired');
    expect(JSON.stringify(revoked)).not.toContain('1948');
    expect(JSON.stringify(revoked)).not.toContain('marigold');
    expect(passWindowProblem('2026-12-21T17:00:00.000Z', '2026-12-21T13:00:00.000Z')).toBe('The end time needs to be after the start.');
  });
});

describe('co-owner and helper permission boundaries', () => {
  const maria = { id: 'sp-maria', name: 'Maria', kind: 'cleaner' } as Provider;
  const privateNote: KbItem = {
    id: 'kb-private',
    title: 'Owner only',
    body: 'Spare cards are in the desk.',
    category: 'general',
    audienceMode: 'override',
    audience: [],
    providerIds: [],
    images: [],
    createdAt: '2026-01-01T00:00:00.000Z',
  };
  const visit: Visit = {
    id: 'visit-1',
    spId: 'sp-maria',
    clientId: 'self',
    start: '2026-12-21T14:00:00.000Z',
    end: '2026-12-21T16:00:00.000Z',
    status: 'scheduled',
    paymentStatus: 'unpaid',
    amount: 80,
  };

  it('gives co-owners household control and keeps helpers scoped', () => {
    expect(householdRole({ role: 'co_owner' })).toBe('co_owner');
    expect(canManageHousehold('co_owner')).toBe(true);
    expect(canTransferOrDelete('co_owner')).toBe(true);
    expect(canTransferOrDelete('owner')).toBe(true);
    expect(helperScope('helper')).toBe('own-visits');
    expect(coOwnerSeesPrivateNotes('co_owner')).toBe(true);
    expect(coOwnerSeesVault('co_owner')).toBe(true);
    expect(roleManagesHome('co_owner')).toBe(true);
    expect(roleSeesPrivateNotes('co_owner', privateNote)).toBe(true);
    expect(roleSeesPrivateNotes('helper', privateNote, maria)).toBe(false);
    expect(roleSeesVault('co_owner', 'sp-maria', [visit])).toBe(true);
    expect(roleSeesVault('helper', 'sp-maria', [visit], Date.parse('2026-12-21T10:00:00.000Z'))).toBe(false);
    expect(roleHelperScope('helper')).toBe('own-visits');
  });
});

describe('phase 2 migration', () => {
  const sql = readFileSync(new URL('../../supabase/migrations/20261221120000_phase2_invites_passes_co_owners.sql', import.meta.url), 'utf8');
  const openSql = readFileSync(new URL('../../supabase/migrations/20261221210000_open_magic_invite.sql', import.meta.url), 'utf8');

  it('adds co-owner writes, hashed invite tokens, and a scoped public pass', () => {
    expect(sql).toContain("'co_owner'");
    expect(sql).toContain('caller_is_home_admin');
    expect(sql).toContain('household.magic_invites');
    expect(sql).toContain('household.vendor_passes');
    expect(sql).toContain('open_vendor_pass');
    expect(sql).toContain("return jsonb_build_object('status', 'expired')");
    expect(sql).toContain('member_push');
    expect(sql).toContain('enable row level security');
    expect(sql).not.toContain('service_role');
  });

  it('lets another phone open a live invite token without signing in first', () => {
    expect(openSql).toContain('open_magic_invite');
    expect(openSql).toContain('grant execute on function public.open_magic_invite(text) to anon, authenticated');
    expect(openSql).toContain("'contact', v_row.contact");
  });
});
