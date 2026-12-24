import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { HomeRequestError } from './householdRemote';
import {
  ownRequestLine,
  quietJoinError,
  RECIPIENT_IS_PROVIDER_COPY,
  shouldListJoinRequests,
  TRANSFER_EMAIL_COPY,
  TRANSFER_REFUSED_COPY,
  TRANSFER_SELF_COPY,
  transferErrorMessage,
  transferProblem,
} from './joinHome';
import { droppedCachedHome, lostAccessRestored, noticeAfterAccountList, TRANSFERRED_COPY } from './homeNotice';
import { backupSyncLines, classifySyncFailure, LOST_ACCESS_COPY, showPhoneCard, showRecoveryTools, SIGN_IN_TO_JOIN_COPY } from './syncFailure';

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
    expect(shouldListJoinRequests({ signedIn: true, role: 'customer', homeId: 'home-1', isOwner: false })).toBe(false);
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
    expect(transferErrorMessage('invalid email')).toBe(TRANSFER_EMAIL_COPY);
    expect(transferErrorMessage('already_owner')).toBe(TRANSFER_SELF_COPY);
    expect(transferErrorMessage('23514')).toBe(TRANSFER_EMAIL_COPY);
    const leaked = 'Failing row contains (9b1c, d651c80a, a@, pending)';
    expect(transferErrorMessage(leaked)).toBe(TRANSFER_EMAIL_COPY);
    expect(transferErrorMessage(leaked)).not.toMatch(/d651c80a|a@/);
    expect(transferProblem('a@', 'owner@example.com')).toBe(TRANSFER_EMAIL_COPY);
    expect(transferProblem('Owner@Example.com', 'owner@example.com')).toBe(TRANSFER_SELF_COPY);
    expect(transferProblem('friend@example.com', 'owner@example.com')).toBeNull();
  });

  it('shows the address the requester submitted', () => {
    expect(ownRequestLine({
      status: 'pending',
      note: 'I live here',
      address: '5 Test Way, New York, NY 10001',
    })).toBe('5 Test Way, New York, NY 10001 · pending · I live here');
    expect(ownRequestLine({ status: 'denied', address: '4 Test Way, New York, NY 10001' })).toBe('4 Test Way, New York, NY 10001 · denied');
  });

  it('keeps the home until the recipient accepts, and still notices when it later leaves the account', () => {
    expect(TRANSFERRED_COPY).toBe('You transferred this home.');
    const backup = readFileSync(new URL('../pages/onboarding.tsx', import.meta.url), 'utf8');
    const welcome = readFileSync(new URL('../pages/welcome.tsx', import.meta.url), 'utf8');
    expect(backup).toContain('Send transfer request');
    expect(backup).toContain('Cancel transfer');
    expect(welcome).toContain('acceptHomeTransfer');
    expect(backup).not.toContain('leaveHome(TRANSFERRED_COPY)');
    expect(welcome).toContain('ownRequestLine');
    expect(welcome).toContain('data-testid="home-notice"');
    expect(droppedCachedHome({ cachedHomeId: 'home-1', seenIds: ['home-1'], currentIds: [] })).toBe(true);
    expect(droppedCachedHome({ cachedHomeId: 'home-1', seenIds: [], currentIds: [] })).toBe(false);
    expect(droppedCachedHome({ cachedHomeId: 'home-1', seenIds: ['home-1'], currentIds: ['home-1'] })).toBe(false);
    expect(noticeAfterAccountList({
      cachedHomeId: 'home-1',
      seenIds: ['home-1'],
      currentIds: [],
      existingNotice: null,
    })).toBe(LOST_ACCESS_COPY);
    expect(noticeAfterAccountList({
      cachedHomeId: 'home-1',
      seenIds: ['home-1'],
      currentIds: [],
      existingNotice: TRANSFERRED_COPY,
    })).toBe(TRANSFERRED_COPY);
    expect(lostAccessRestored(['home-1'], ['home-1'], LOST_ACCESS_COPY)).toBe(true);
    expect(lostAccessRestored([], ['home-1'], LOST_ACCESS_COPY)).toBe(false);
    expect(noticeAfterAccountList({
      cachedHomeId: null,
      seenIds: ['home-1'],
      currentIds: ['home-1'],
      existingNotice: LOST_ACCESS_COPY,
    })).toBe(null);
  });

  it('skips the join-request list until the account still includes this home', () => {
    expect(shouldListJoinRequests({
      signedIn: true,
      role: 'customer',
      homeId: 'home-1',
      ownedHomeIds: [],
    })).toBe(false);
    expect(shouldListJoinRequests({
      signedIn: true,
      role: 'customer',
      homeId: 'home-1',
      ownedHomeIds: ['home-1'],
    })).toBe(true);
    const home = readFileSync(new URL('../pages/home.tsx', import.meta.url), 'utf8');
    expect(home).toContain('listAccountHomes');
    expect(home).toContain('ownedHomeIds');
  });

  it('shows the owned-address sentence once and hides a recovery code the server never created', () => {
    const owned = 'Someone already manages this address.';
    const lines = backupSyncLines({ syncLabel: owned, syncPhase: 'blocked', syncWarning: owned });
    expect(lines.status).toBe('');
    expect(lines.notice).toBe(owned);
    expect([lines.status, lines.notice].filter(Boolean)).toEqual([owned]);
    expect(showRecoveryTools({ syncPhase: 'blocked', syncWarning: owned })).toBe(false);
    const claimed = 'This home now belongs to an account. Sign in to that account or request to join.';
    expect(showRecoveryTools({ syncPhase: 'blocked', syncWarning: claimed })).toBe(false);
    expect(showRecoveryTools({ syncPhase: 'backed-up', syncWarning: '' })).toBe(true);
    const separate = backupSyncLines({ syncLabel: 'Backed up', syncPhase: 'backed-up', syncWarning: 'A very long note stayed on this phone. Photos stay on this phone too.' });
    expect(separate.status).toBe('Backed up');
    expect(separate.notice).toMatch(/long note/);
    const backup = readFileSync(new URL('../pages/onboarding.tsx', import.meta.url), 'utf8');
    expect(backup).toContain('backupSyncLines');
    expect(backup).not.toContain('data-testid="recovery-code"');
  });

  it('hides the phone card when the address is owned or the home is claimed', () => {
    expect(showPhoneCard({ ask: true, syncPhase: 'blocked', syncWarning: 'Someone already manages this address.' })).toBe(false);
    expect(showPhoneCard({ ask: true, syncPhase: 'blocked', syncWarning: 'This home now belongs to an account. Sign in to that account or request to join.' })).toBe(false);
    expect(showPhoneCard({ ask: true, syncPhase: 'backed-up', syncWarning: '' })).toBe(true);
    expect(showPhoneCard({ ask: false, syncPhase: 'backed-up', syncWarning: '' })).toBe(false);
  });

  it('keeps retrying an ordinary backup failure', () => {
    const failure = classifySyncFailure('fetch failed');
    expect(failure.kind).toBe('retry');
    expect(failure.retry).toBe(true);
    expect(failure.clear).toBe(false);
    expect(failure.message).toMatch(/Could not reach the backup/);
  });
});
