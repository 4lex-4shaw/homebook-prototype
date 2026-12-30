import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  noteOwnerSetupRetryFailure,
  ownerSetupHeld,
  ownerSetupPathExempt,
  ownerSetupRetryDelayMs,
  refreshOwnerSetupPending,
  rememberOwnerSetupPending,
  resetOwnerSetupRetryDelay,
  shouldHoldOwnerSetup,
  shouldRouteToOwnerHomeCreation,
} from './ownerSetup';

vi.mock('./inviteRemote', () => ({
  myOwnerSetupPending: vi.fn(),
}));

import { myOwnerSetupPending } from './inviteRemote';

describe('owner setup routing', () => {
  afterEach(() => {
    rememberOwnerSetupPending(false);
    resetOwnerSetupRetryDelay();
    vi.mocked(myOwnerSetupPending).mockReset();
  });

  it('routes a saved provider home back to owner home creation while setup is pending', () => {
    expect(shouldRouteToOwnerHomeCreation({ pending: true, mode: 'home' })).toBe(true);
    expect(shouldRouteToOwnerHomeCreation({ pending: true, mode: 'choose' })).toBe(true);
    expect(shouldRouteToOwnerHomeCreation({ pending: false, mode: 'home' })).toBe(false);
    expect(shouldRouteToOwnerHomeCreation({ pending: true, mode: 'demo', demo: true })).toBe(false);
  });

  it('exempts invite, password, and recovery paths from the setup redirect', () => {
    expect(ownerSetupPathExempt('/invite')).toBe(true);
    expect(ownerSetupPathExempt('/invite/abc')).toBe(true);
    expect(ownerSetupPathExempt('/invite-person')).toBe(false);
    expect(ownerSetupPathExempt('/invite-hub')).toBe(false);
    expect(ownerSetupPathExempt('/invite-qr')).toBe(false);
    expect(ownerSetupPathExempt('/provider-invite/abc')).toBe(true);
    expect(ownerSetupPathExempt('/i/abc')).toBe(true);
    expect(ownerSetupPathExempt('/scan')).toBe(true);
    expect(ownerSetupPathExempt('/yes/tok')).toBe(true);
    expect(ownerSetupPathExempt('/reset-password')).toBe(true);
    expect(ownerSetupPathExempt('/set-password')).toBe(true);
    expect(ownerSetupPathExempt('/recover/code')).toBe(true);
    expect(ownerSetupPathExempt('/restore-handoff')).toBe(true);
    expect(shouldRouteToOwnerHomeCreation({ pending: true, mode: 'choose', pathname: '/reset-password' })).toBe(false);
    expect(shouldRouteToOwnerHomeCreation({ pending: true, mode: 'choose', pathname: '/invite-person' })).toBe(true);
    expect(shouldRouteToOwnerHomeCreation({ pending: true, mode: 'choose', pathname: '/' })).toBe(true);
    expect(shouldHoldOwnerSetup({ pending: true, mode: 'home' })).toBe(true);
  });

  it('holds role resume while owner setup is pending', () => {
    rememberOwnerSetupPending(true);
    expect(ownerSetupHeld()).toBe(true);
    rememberOwnerSetupPending(false);
    expect(ownerSetupHeld()).toBe(false);
  });

  it('retries a failed pending-setup read instead of treating it as false', async () => {
    vi.mocked(myOwnerSetupPending)
      .mockRejectedValueOnce(new Error('network'))
      .mockResolvedValueOnce(true);
    await expect(refreshOwnerSetupPending({ attempts: 3, baseDelayMs: 1 })).resolves.toBe(true);
    expect(myOwnerSetupPending).toHaveBeenCalledTimes(2);
  });

  it('backs off exponentially between failed retry sequences and caps near 60s', () => {
    expect(ownerSetupRetryDelayMs()).toBe(2000);
    expect(noteOwnerSetupRetryFailure()).toBe(2000);
    expect(noteOwnerSetupRetryFailure()).toBe(4000);
    expect(noteOwnerSetupRetryFailure()).toBe(8000);
    for (let i = 0; i < 8; i += 1) noteOwnerSetupRetryFailure();
    expect(ownerSetupRetryDelayMs()).toBe(60_000);
    expect(noteOwnerSetupRetryFailure()).toBe(60_000);
  });
});
