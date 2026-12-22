import { ADDRESS_OWNED_COPY, HOME_CLAIMED_COPY } from './joinHome';
import { friendlyHomeError } from './household';

export const LOST_ACCESS_COPY = 'You no longer have access to this home.';
export const SIGN_IN_TO_JOIN_COPY = 'Sign in to request to join';

/** The phone card is for a home this phone can still keep. Owned-address and claimed stops hide it. */
export function showPhoneCard(input: { ask: boolean; syncPhase: string; syncWarning: string }): boolean {
  if (!input.ask) return false;
  if (input.syncPhase !== 'blocked') return true;
  return input.syncWarning !== ADDRESS_OWNED_COPY && input.syncWarning !== HOME_CLAIMED_COPY;
}

/**
 * A refused backup has no server home (address_owned) or a key this phone cannot open
 * (home_claimed). The local code is not a backup to copy.
 */
export function showRecoveryTools(input: { syncPhase: string; syncWarning: string }): boolean {
  if (input.syncPhase !== 'blocked') return true;
  return input.syncWarning !== ADDRESS_OWNED_COPY && input.syncWarning !== HOME_CLAIMED_COPY;
}

/** When the status line and the notice are the same sentence, keep the notice only. */
export function backupSyncLines(input: { syncLabel: string; syncPhase: string; syncWarning: string }): { status: string; notice: string } {
  if (input.syncPhase === 'blocked' && input.syncWarning && input.syncLabel === input.syncWarning) {
    return { status: '', notice: input.syncWarning };
  }
  return { status: input.syncLabel, notice: input.syncWarning };
}

export type SyncFailureKind = 'address_owned' | 'home_claimed' | 'access_ended' | 'retry';

export interface SyncFailure {
  kind: SyncFailureKind;
  retry: boolean;
  clear: boolean;
  message: string;
}

/** Decide what a home sync error should do. Raw server text and the friendly sentence both match. */
export function classifySyncFailure(message: string, role?: string): SyncFailure {
  const text = message.toLowerCase();
  if (text.includes('address_owned') || text.includes('someone already manages this address')) {
    return { kind: 'address_owned', retry: false, clear: false, message: ADDRESS_OWNED_COPY };
  }
  if (text.includes('home_claimed') || text.includes('this home now belongs to an account')) {
    return { kind: 'home_claimed', retry: false, clear: false, message: HOME_CLAIMED_COPY };
  }
  if (text.includes('not a member') || text.includes('home not found') || (role === 'co_owner' && text.includes('not allowed'))) {
    return { kind: 'access_ended', retry: false, clear: true, message: LOST_ACCESS_COPY };
  }
  return { kind: 'retry', retry: true, clear: false, message: friendlyHomeError(message) };
}
