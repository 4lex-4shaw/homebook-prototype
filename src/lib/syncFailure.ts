import { ADDRESS_OWNED_COPY, HOME_CLAIMED_COPY } from './joinHome';
import { friendlyHomeError } from './household';

export const LOST_ACCESS_COPY = 'You no longer have access to this home.';
export const SIGN_IN_TO_JOIN_COPY = 'Sign in to request to join';

export type SyncFailureKind = 'address_owned' | 'home_claimed' | 'access_ended' | 'retry';

export interface SyncFailure {
  kind: SyncFailureKind;
  retry: boolean;
  clear: boolean;
  message: string;
}

/** Decide what a home sync error should do. Raw server text and the friendly sentence both match. */
export function classifySyncFailure(message: string): SyncFailure {
  const text = message.toLowerCase();
  if (text.includes('address_owned') || text.includes('someone already manages this address')) {
    return { kind: 'address_owned', retry: false, clear: false, message: ADDRESS_OWNED_COPY };
  }
  if (text.includes('home_claimed') || text.includes('this home now belongs to an account')) {
    return { kind: 'home_claimed', retry: false, clear: false, message: HOME_CLAIMED_COPY };
  }
  if (text.includes('not a member') || text.includes('home not found')) {
    return { kind: 'access_ended', retry: false, clear: true, message: LOST_ACCESS_COPY };
  }
  return { kind: 'retry', retry: true, clear: false, message: friendlyHomeError(message) };
}
