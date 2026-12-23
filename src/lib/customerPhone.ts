import { resolvedHomePhone } from './household';
import type { HouseholdMode } from './householdCache';
import { cleanPhone, phoneProblem } from './providers';

/** A saved customer number has 7 to 15 digits. Blank and invalid values do not count. */
export function savedCustomerPhone(phone: string | null | undefined): boolean {
  const cleaned = cleanPhone(phone ?? '');
  return cleaned.length > 0 && phoneProblem(cleaned) === null;
}

export function homeCanPullPhone(meta: { key?: string; homeId?: string | null; role?: string; isOwner?: boolean } | null): boolean {
  if (!meta) return false;
  if (meta.role === 'provider') return Boolean(meta.homeId);
  if (meta.isOwner === false) return Boolean(meta.homeId);
  return Boolean(meta.key);
}

/**
 * A valid local number is known immediately. An empty number on a home that
 * can still pull stays unknown so the prompt does not flash before that pull.
 */
export function customerPhoneKnownOnLoad(input: {
  phone?: string | null;
  mode: HouseholdMode;
  canPull: boolean;
}): boolean {
  if (savedCustomerPhone(input.phone)) return true;
  if (input.mode !== 'home') return true;
  return !input.canPull;
}

/** Show the home-screen ask only after we know this home has no valid number. */
export function showCustomerPhonePrompt(input: { phone?: string | null; known: boolean }): boolean {
  if (savedCustomerPhone(input.phone)) return false;
  return input.known;
}

/**
 * A newer local profile wins, including a number saved while a pull was in flight.
 * A newer remote profile supplies the number. A missing remote key keeps the local one.
 * An empty local number still takes a saved remote number, so a pull can fill this device
 * without waiting on which timestamp is ahead.
 */
export function phoneAfterPull(
  local: { phone?: string | null; profileUpdatedAt?: string },
  remote: { phone?: string | null; updated_at?: string },
): { phone: string; useRemoteProfile: boolean } {
  const remoteAt = Date.parse(remote.updated_at ?? '');
  const localAt = Date.parse(local.profileUpdatedAt ?? '');
  const remoteNewer = Number.isFinite(remoteAt) && !(Number.isFinite(localAt) && localAt >= remoteAt);
  const localPhone = cleanPhone(local.phone ?? '');
  const remotePhone = resolvedHomePhone(remote, localPhone);
  if (remoteNewer) return { phone: remotePhone, useRemoteProfile: true };
  if (!savedCustomerPhone(localPhone) && savedCustomerPhone(remotePhone)) {
    return { phone: remotePhone, useRemoteProfile: false };
  }
  return { phone: localPhone, useRemoteProfile: false };
}

/**
 * Whether this sync should call home_push, and which phone to put on the profile.
 * Notes, providers, visits, appointments, and tombstones still push.
 * A home that holds only a saved phone pushes too, so the number is not stuck on the device.
 * A blank or invalid number is left off the profile, including on the first sync from a fresh device,
 * so it cannot replace a number the server already has.
 */
export function planHomePush(input: {
  hasLocalChanges: boolean;
  local: { phone?: string | null; profileUpdatedAt?: string; name?: string };
  remote: { phone?: string | null; updated_at?: string; name?: string };
}): { push: boolean; phone?: string } {
  const adopted = phoneAfterPull(input.local, input.remote);
  const chosen = savedCustomerPhone(input.local.phone) ? cleanPhone(input.local.phone ?? '') : adopted.phone;
  const phone = savedCustomerPhone(chosen) ? chosen : undefined;
  const localPhone = cleanPhone(input.local.phone ?? '');
  const phoneChanged = savedCustomerPhone(input.local.phone)
    && localPhone !== resolvedHomePhone(input.remote, localPhone);
  const nameChanged = Boolean(input.local.name && input.remote.name && input.local.name !== input.remote.name
    && input.local.profileUpdatedAt && input.remote.updated_at
    && input.local.profileUpdatedAt >= input.remote.updated_at);
  const push = input.hasLocalChanges || phoneChanged || nameChanged;
  return {
    push,
    ...(push && phone ? { phone } : {}),
  };
}

export type HomePushProfile = {
  name: string;
  address: string;
  phone?: string;
  updated_at: string;
};

/**
 * Profile payload for home_push and member_push.
 * Trim the phone and leave a blank or invalid number off so the server
 * cannot store "" and fail homes_phone_check.
 */
export function profileForPush(input: {
  name: string;
  address: string;
  phone?: string | null;
  updated_at: string;
}): HomePushProfile {
  const phone = savedCustomerPhone(input.phone) ? cleanPhone(input.phone ?? '') : undefined;
  return {
    name: input.name,
    address: input.address,
    updated_at: input.updated_at,
    ...(phone ? { phone } : {}),
  };
}
