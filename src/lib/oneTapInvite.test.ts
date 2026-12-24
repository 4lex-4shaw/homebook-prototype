import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import {
  alreadyAcceptedDecision,
  inviteEmailForContact,
  inviteIsLiveCoOwner,
  inviteTokenHash,
  isSyntheticInviteEmail,
  membershipWrite,
  syntheticCoOwnerEmail,
} from '../../supabase/functions/accept-magic-invite/plan';

const verifyOtp = vi.fn();
const getSession = vi.fn();
const fetchMock = vi.fn();

vi.mock('./supabaseClient', () => ({
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_PUBLISHABLE_KEY: 'publishable-key',
  supabase: {
    auth: {
      verifyOtp: (...args: unknown[]) => verifyOtp(...args),
      getSession: (...args: unknown[]) => getSession(...args),
    },
  },
}));

import { acceptOneTapCoOwner, completeOneTapCoOwnerJoin, INVITE_USED_COPY } from './oneTapInvite';
import { coOwnerDisplayContact, coOwnerFromRemote, isOwnHomeScreenInvite, isSyntheticInviteEmail as hideSynthetic, visibleCoOwnerEmail } from './coOwner';

describe('accept-magic-invite plan', () => {
  it('hashes invite tokens the same way as household.token_hash', async () => {
    const token = 'ana-whatsapp-invite-token';
    const expected = createHash('sha256').update(token, 'utf8').digest('hex');
    await expect(inviteTokenHash(token)).resolves.toBe(expected);
  });

  it('builds a deterministic synthetic email from the invite id', () => {
    expect(syntheticCoOwnerEmail('Inv-123')).toBe('coowner-inv-123@invite.homebook.local');
    expect(inviteEmailForContact('5083082958', 'inv-9')).toBe('coowner-inv-9@invite.homebook.local');
    expect(inviteEmailForContact('Ana@Example.com', 'inv-9')).toBe('ana@example.com');
    expect(isSyntheticInviteEmail('coowner-inv-9@invite.homebook.local')).toBe(true);
  });

  it('rejects a used one-tap link for anyone who is not the accepting co-owner', () => {
    expect(alreadyAcceptedDecision({
      acceptedAt: '2026-12-22T01:00:00.000Z',
      acceptedBy: 'user-ana',
      callerId: null,
      membership: null,
    })).toBe('used');
    expect(alreadyAcceptedDecision({
      acceptedAt: '2026-12-22T01:00:00.000Z',
      acceptedBy: 'user-ana',
      callerId: 'user-other',
      membership: null,
    })).toBe('used');
    expect(alreadyAcceptedDecision({
      acceptedAt: '2026-12-22T01:00:00.000Z',
      acceptedBy: 'user-ana',
      callerId: 'user-ana',
      membership: null,
    })).toBe('already_signed_in');
    expect(alreadyAcceptedDecision({
      acceptedAt: '2026-12-22T01:00:00.000Z',
      acceptedBy: 'user-ana',
      callerId: 'user-ana-2',
      membership: { role: 'co_owner', is_owner: false },
    })).toBe('already_signed_in');
  });

  it('keeps a live co-owner invite open and preserves the primary owner', () => {
    expect(inviteIsLiveCoOwner({
      id: 'inv-1',
      home_id: 'home-1',
      helper_name: 'Ana Forshaw',
      role_label: 'co_owner',
      contact: '5083082958',
      expires_at: '2027-01-05T00:00:00.000Z',
      accepted_at: null,
      accepted_by: null,
      revoked_at: null,
      home_name: 'Chelsea apartment',
    }, Date.parse('2026-12-22T00:00:00.000Z'))).toBe(true);
    expect(membershipWrite({ role: 'customer', is_owner: true })).toBe('preserve_owner');
    expect(membershipWrite(null)).toBe('insert');
  });
});

describe('one-tap frontend landing', () => {
  beforeEach(() => {
    verifyOtp.mockReset();
    getSession.mockReset();
    fetchMock.mockReset();
    getSession.mockResolvedValue({ data: { session: null } });
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('calls accept-magic-invite automatically and verifies the returned token hash', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ ok: true, status: 'accepted', home_id: 'home-1', role: 'co_owner', email: 'coowner-inv-1@invite.homebook.local', token_hash: 'otp-hash' }),
    });
    verifyOtp.mockResolvedValue({ data: { session: { user: { id: 'user-ana' } } }, error: null });
    await expect(completeOneTapCoOwnerJoin('live-co-owner-token')).resolves.toBe('home-1');
    expect(fetchMock).toHaveBeenCalledWith('https://example.supabase.co/functions/v1/accept-magic-invite', expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({ token: 'live-co-owner-token' }),
    }));
    expect(verifyOtp).toHaveBeenCalledWith({ token_hash: 'otp-hash', type: 'magiclink' });
  });

  it('rejects an already-used invite for another visitor', async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 410,
      json: async () => ({ ok: false, error: INVITE_USED_COPY }),
    });
    await expect(acceptOneTapCoOwner('used-token')).rejects.toThrow(INVITE_USED_COPY);
    expect(verifyOtp).not.toHaveBeenCalled();
  });
});

describe('synthetic co-owner emails stay hidden', () => {
  it('shows Ana Forshaw and the phone instead of invite.homebook.local', () => {
    const row = coOwnerFromRemote({
      user_id: 'user-ana',
      name: 'Ana Forshaw',
      email: 'coowner-inv-1@invite.homebook.local',
      contact: '5083082958',
      joined_at: '2026-12-22T01:00:00.000Z',
      role: 'co_owner',
    });
    expect(row?.name).toBe('Ana Forshaw');
    expect(row?.email).toBeUndefined();
    expect(coOwnerDisplayContact(row ?? { contact: '5083082958' })).toBe('5083082958');
    expect(visibleCoOwnerEmail('coowner-inv-1@invite.homebook.local')).toBe('');
    expect(hideSynthetic('ana@example.com')).toBe(false);
    expect(coOwnerDisplayContact({ contact: 'coowner-inv-1@invite.homebook.local' })).toBe('');
  });

  it('tells a co-owner’s own Home Screen link apart from an invite to someone new', () => {
    const owners = [{ email: 'ana@example.com' }];
    expect(isOwnHomeScreenInvite({ contact: 'coowner-inv-1@invite.homebook.local' }, owners)).toBe(true);
    expect(isOwnHomeScreenInvite({ contact: 'Ana@example.com' }, owners)).toBe(true);
    expect(isOwnHomeScreenInvite({ contact: 'new@example.com' }, owners)).toBe(false);
    expect(isOwnHomeScreenInvite({ contact: '5083082958' }, owners)).toBe(false);
  });
});

describe('one-tap invite sources', () => {
  const page = readFileSync(new URL('../pages/helperInvite.tsx', import.meta.url), 'utf8');
  const panel = readFileSync(new URL('../components/CoOwnerPanel.tsx', import.meta.url), 'utf8');
  const fn = readFileSync(new URL('../../supabase/functions/accept-magic-invite/index.ts', import.meta.url), 'utf8');
  const sql = readFileSync(new URL('../../supabase/migrations/20261222150000_one_tap_co_owner_accept.sql', import.meta.url), 'utf8');

  it('joins a live co-owner invite on page load with no extra sign-in step', () => {
    expect(page).toContain('completeOneTapCoOwnerJoin');
    expect(page).toContain('co-owner-joining');
    expect(page).toContain('Joining {invite.homeName}');
    expect(page).toContain('invite-retry-co-owner');
    expect(page).toContain('invite-used-sign-in');
    expect(page).not.toContain('co-owner-sign-in-required');
    expect(page).not.toContain('Sign in first, then accept this co-owner invite.');
    expect(page).not.toContain('invite-accept-co-owner');
  });

  it('hides synthetic emails in Share the home and keeps service-only accept RPCs', () => {
    expect(panel).toContain('coOwnerDisplayContact');
    expect(panel).not.toContain('row.email || row.contact');
    expect(fn).toContain('inviteTokenHash(token)');
    expect(fn).toContain("generateLink({ type: 'magiclink'");
    expect(readFileSync(new URL('./oneTapInvite.ts', import.meta.url), 'utf8')).toContain('/functions/v1/accept-magic-invite');
    expect(fn).toContain('service_accept_co_owner_invite');
    expect(fn).toContain('membership?.role === \'co_owner\'');
    expect(sql).toContain('grant execute on function public.service_accept_co_owner_invite(uuid, uuid) to service_role');
    const restore = readFileSync(new URL('../../supabase/migrations/20261224190000_restore_co_owner_invite_membership.sql', import.meta.url), 'utf8');
    expect(restore).toContain('insert into household.memberships');
    expect(restore).toContain('invite used');
    expect(sql).toContain('revoke all on function public.auth_user_id_by_email(text) from public, anon, authenticated');
    expect(sql).toContain("%@invite.homebook.local");
  });
});
