import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { HomeRequestError } from './householdRemote';
import {
  ownRequestLine,
  quietJoinError,
  RECIPIENT_IS_PROVIDER_COPY,
  shouldListJoinRequests,
  TRANSFER_REFUSED_COPY,
  transferErrorMessage,
} from './joinHome';
import { classifySyncFailure, LOST_ACCESS_COPY, SIGN_IN_TO_JOIN_COPY } from './syncFailure';

describe('address claim follow-up', () => {
  it('stops retrying when a signed-out start hits an owned address', () => {
    const raw = new HomeRequestError('address_owned');
    const failure = classifySyncFailure(raw.serverMessage);
    expect(raw.message).toBe('Someone already manages this address.');
    expect(failure.retry).toBe(false);
    expect(failure.clear).toBe(false);
    expect(failure.message).toBe('Someone already manages this address.');
    expect(classifySyncFailure(raw.message).message).not.toMatch(/Could not reach the backup/);
    expect(SIGN_IN_TO_JOIN_COPY).toBe('Sign in to request to join');
    const home = readFileSync(new URL('../pages/home.tsx', import.meta.url), 'utf8');
    expect(home).toContain('SIGN_IN_TO_JOIN_COPY');
  });

  it('stops retrying when a claimed home answers home_claimed', () => {
    const raw = new HomeRequestError('home_claimed');
    const failure = classifySyncFailure(raw.serverMessage);
    expect(raw.message).toMatch(/This home now belongs to an account/);
    expect(failure.retry).toBe(false);
    expect(failure.clear).toBe(false);
    expect(failure.message).toMatch(/This home now belongs to an account/);
    expect(classifySyncFailure(failure.message).kind).toBe('home_claimed');
  });

  it('clears the phone when the server says the home or membership is gone', () => {
    for (const message of ['home not found', 'not a member']) {
      const failure = classifySyncFailure(message);
      expect(failure.kind).toBe('access_ended');
      expect(failure.retry).toBe(false);
      expect(failure.clear).toBe(true);
      expect(failure.message).toBe(LOST_ACCESS_COPY);
    }
    expect(classifySyncFailure('confirmation not found').kind).toBe('retry');
    const home = readFileSync(new URL('../pages/home.tsx', import.meta.url), 'utf8');
    expect(home).toContain('LOST_ACCESS_COPY');
    const backup = readFileSync(new URL('../pages/onboarding.tsx', import.meta.url), 'utf8');
    expect(backup).toContain('LOST_ACCESS_COPY');
  });

  it('lists join requests only for a signed-in owner and stays quiet when refused', () => {
    expect(shouldListJoinRequests({ signedIn: false, role: 'customer', homeId: 'home-1' })).toBe(false);
    expect(shouldListJoinRequests({ signedIn: true, role: 'provider', homeId: 'home-1' })).toBe(false);
    expect(shouldListJoinRequests({ signedIn: true, role: 'customer', homeId: null })).toBe(false);
    expect(shouldListJoinRequests({ signedIn: true, role: 'customer', homeId: 'home-1' })).toBe(true);
    expect(quietJoinError('not allowed')).toBe(true);
    expect(quietJoinError('Only the home owner can do that.')).toBe(true);
    expect(quietJoinError('sign in first')).toBe(true);
    expect(quietJoinError('request not found')).toBe(false);
  });

  it('uses one refusal for an unknown email and a separate refusal for a provider', () => {
    expect(transferErrorMessage('account not found')).toBe(TRANSFER_REFUSED_COPY);
    expect(transferErrorMessage('not allowed')).toBe(TRANSFER_REFUSED_COPY);
    expect(transferErrorMessage('account not found')).toBe(transferErrorMessage('not allowed'));
    expect(transferErrorMessage('recipient_is_provider')).toBe(RECIPIENT_IS_PROVIDER_COPY);
    expect(RECIPIENT_IS_PROVIDER_COPY).not.toBe(TRANSFER_REFUSED_COPY);
  });

  it('shows the address the requester submitted', () => {
    expect(ownRequestLine({
      status: 'pending',
      note: 'I live here',
      address: '5 Test Way, New York, NY 10001',
    })).toBe('5 Test Way, New York, NY 10001 · pending · I live here');
    expect(ownRequestLine({ status: 'denied', address: '4 Test Way, New York, NY 10001' })).toBe('4 Test Way, New York, NY 10001 · denied');
  });

  it('keeps retrying an ordinary backup failure', () => {
    const failure = classifySyncFailure('fetch failed');
    expect(failure.kind).toBe('retry');
    expect(failure.retry).toBe(true);
    expect(failure.clear).toBe(false);
    expect(failure.message).toMatch(/Could not reach the backup/);
  });
});
