import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const invoke = vi.fn();
const rpc = vi.fn();
const getSession = vi.fn();

vi.mock('./supabaseClient', () => ({
  supabase: {
    functions: { invoke: (...args: unknown[]) => invoke(...args) },
    rpc: (...args: unknown[]) => rpc(...args),
    auth: { getSession: (...args: unknown[]) => getSession(...args) },
  },
}));

vi.mock('./householdCache', () => ({
  readMeta: () => ({ homeId: 'home-1', key: 'k', name: 'Chelsea apartment', address: '412 West 22nd Street', phone: '', profileUpdatedAt: '', tombstones: [] }),
}));

import { createLiveMagicInvite, inviteLiveCoOwner, listLiveCoOwnerInvites, lookupMagicInvite, revokeLiveCoOwnerInvite } from './inviteRemote';
import { CO_OWNER_KEY, writeCoOwners, readCoOwners } from './coOwner';
import { findMagicInvite } from './magicInvite';

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
    removeItem: (key: string) => {
      data.delete(key);
    },
    clear: () => data.clear(),
  };
}

describe('live magic invites', () => {
  beforeEach(() => {
    invoke.mockReset();
    rpc.mockReset();
    getSession.mockReset();
    getSession.mockResolvedValue({ data: { session: { user: { id: 'user-1' } } } });
    vi.stubGlobal('localStorage', memoryStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('invokes magic-invite for an email helper and records that the email was sent', async () => {
    invoke.mockResolvedValue({
      data: { ok: true, token: 'tok-email', url: 'https://example.test/#/invite/tok-email', emailed: true },
      error: null,
    });
    const result = await createLiveMagicInvite({
      homeName: 'Chelsea apartment',
      address: '412 West 22nd Street',
      helperName: 'Maria Alvarez',
      role: 'Cleaner',
      language: 'es',
      contact: 'maria@example.com',
    });
    expect(invoke).toHaveBeenCalledWith('magic-invite', {
      body: {
        homeId: 'home-1',
        homeName: 'Chelsea apartment',
        helperName: 'Maria Alvarez',
        role: 'Cleaner',
        language: 'es',
        contact: 'maria@example.com',
        channel: 'email',
      },
    });
    expect(result.emailed).toBe(true);
    expect(result.invite.token).toBe('tok-email');
    expect(findMagicInvite('tok-email')?.contact).toBe('maria@example.com');
  });

  it('invokes magic-invite for an SMS helper and keeps the signed token', async () => {
    invoke.mockResolvedValue({
      data: { ok: true, token: 'tok-sms', url: 'https://example.test/#/invite/tok-sms', emailed: false, channel: 'sms', texted: true, sms_sid: 'SM123' },
      error: null,
    });
    const result = await createLiveMagicInvite({
      homeName: 'Chelsea apartment',
      address: '412 West 22nd Street',
      helperName: 'Jordan Hale',
      role: 'Dog walker',
      language: 'en',
      contact: '9175550100',
    });
    expect(invoke).toHaveBeenCalledWith('magic-invite', expect.objectContaining({
      body: expect.objectContaining({ contact: '9175550100', channel: 'sms', homeName: 'Chelsea apartment' }),
    }));
    expect(result.emailed).toBe(false);
    expect(result.texted).toBe(true);
    expect(result.smsSid).toBe('SM123');
    expect(result.invite.token).toBe('tok-sms');
  });

  it('opens a live invite from another device through open_magic_invite', async () => {
    rpc.mockImplementation(async (name: string) => {
      if (name === 'open_magic_invite') {
        return {
          data: {
            status: 'open',
            helper_name: 'Maria Alvarez',
            role_label: 'Cleaner',
            language: 'es',
            home_name: 'Chelsea apartment',
            address: '412 West 22nd Street',
            contact: 'maria@example.com',
            created_at: '2026-12-21T00:00:00.000Z',
            expires_at: '2027-01-04T00:00:00.000Z',
          },
          error: null,
        };
      }
      return { data: null, error: { message: 'missing' } };
    });
    const invite = await lookupMagicInvite('cross-device-token');
    expect(rpc).toHaveBeenCalledWith('open_magic_invite', { p_token: 'cross-device-token' });
    expect(invite?.helperName).toBe('Maria Alvarez');
    expect(invite?.contact).toBe('maria@example.com');
    expect(findMagicInvite('cross-device-token')?.homeName).toBe('Chelsea apartment');
  });

  it('sends a co-owner email through magic-invite instead of the raw invite_co_owner RPC', async () => {
    invoke.mockResolvedValue({
      data: {
        ok: true,
        emailed: true,
        token: 'co-token',
        url: 'https://example.test/#/invite/co-token',
      },
      error: null,
    });
    const result = await inviteLiveCoOwner({ name: 'Jamie Chen', contact: ' Jamie@Example.com ' });
    expect(rpc).not.toHaveBeenCalled();
    expect(invoke).toHaveBeenCalledWith('magic-invite', {
      body: {
        homeId: 'home-1',
        homeName: '',
        helperName: 'Jamie Chen',
        name: 'Jamie Chen',
        role: 'co_owner',
        kind: 'co_owner',
        language: 'en',
        contact: 'Jamie@Example.com',
        channel: 'email',
      },
    });
    expect(result).toMatchObject({
      token: 'co-token',
      url: 'https://example.test/#/invite/co-token',
      emailed: true,
      emailError: '',
    });
  });

  it('sends a co-owner SMS through magic-invite so Twilio can text the phone', async () => {
    invoke.mockResolvedValue({
      data: {
        ok: true,
        emailed: false,
        texted: true,
        sms_sid: 'SM-co',
        token: 'co-sms',
        url: 'https://example.test/#/invite/co-sms',
      },
      error: null,
    });
    const result = await inviteLiveCoOwner({ name: 'Riley Chen', contact: '5083082958', homeName: 'Chelsea apartment' });
    expect(rpc).not.toHaveBeenCalled();
    expect(invoke).toHaveBeenCalledWith('magic-invite', {
      body: {
        homeId: 'home-1',
        homeName: 'Chelsea apartment',
        helperName: 'Riley Chen',
        name: 'Riley Chen',
        role: 'co_owner',
        kind: 'co_owner',
        language: 'en',
        contact: '5083082958',
        channel: 'sms',
      },
    });
    expect(result).toMatchObject({
      token: 'co-sms',
      texted: true,
      smsSid: 'SM-co',
      smsError: '',
    });
  });

  it('lists live co-owner invites and clears stale localStorage rows', async () => {
    writeCoOwners([
      { id: 'stale', name: 'Gone', contact: 'gone@example.com', status: 'pending', createdAt: '2026-12-01T00:00:00.000Z' },
    ]);
    rpc.mockResolvedValue({
      data: [{ id: 'live-2', name: 'Riley Chen', contact: 'riley@example.com', created_at: '2026-12-21T15:00:00.000Z', expires_at: '2027-01-04T15:00:00.000Z' }],
      error: null,
    });
    const rows = await listLiveCoOwnerInvites();
    expect(rpc).toHaveBeenCalledWith('list_co_owner_invites', { p_home_id: 'home-1' });
    expect(rows[0]?.name).toBe('Riley Chen');
    expect(readCoOwners()).toEqual([]);
    expect(localStorage.getItem(CO_OWNER_KEY)).toBeNull();
  });

  it('revokes a live co-owner invite by id', async () => {
    rpc.mockResolvedValue({ data: { ok: true }, error: null });
    await revokeLiveCoOwnerInvite('live-2');
    expect(rpc).toHaveBeenCalledWith('revoke_co_owner_invite', { p_invite_id: 'live-2' });
  });
});
