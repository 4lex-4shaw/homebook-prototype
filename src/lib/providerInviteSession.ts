import { profileFromUnknown, type ProviderAccountLookup, type ProviderAccountProfile } from './providerIdentity';
import { randomToken } from './magicInvite';
import type { ProviderDraft } from './providers';
import { draftFromProviderAccount } from './providerIdentity';
import { signupContactsProblem } from './signupContacts';
import { isSigningOut } from './signOutFlag';

export const PROVIDER_INVITE_TTL_MS = 15 * 60 * 1000;
export const PROVIDER_INVITE_SESSION_KEY = 'homebook.providerInviteSessions.v1';
export const PROVIDER_INVITE_EVENT = 'homebook:provider-invite-session';

export type ProviderInviteStatus = 'open' | 'captured' | 'consumed' | 'expired';

export interface ProviderInviteSession {
  token: string;
  homeId: string;
  homeName: string;
  status: ProviderInviteStatus;
  createdAt: string;
  expiresAt: string;
  capturedAt?: string;
  profile?: ProviderAccountProfile;
}

export function providerInviteUrl(
  token: string,
  origin = typeof window === 'undefined' ? 'https://4lex-4shaw.github.io/homebook-prototype/' : `${window.location.origin}${window.location.pathname}`,
): string {
  const base = origin.endsWith('/') ? origin : `${origin}/`;
  return `${base}#/provider-invite/${encodeURIComponent(token.trim().toLowerCase())}`;
}

export function sessionIsOpen(session: Pick<ProviderInviteSession, 'status' | 'expiresAt'>, now = Date.now()): boolean {
  return session.status === 'open' && Date.parse(session.expiresAt) > now;
}

export function remainingInviteMs(expiresAt: string, now = Date.now()): number {
  return Math.max(0, Date.parse(expiresAt) - now);
}

export function formatInviteCountdown(expiresAt: string, now = Date.now()): string {
  const ms = remainingInviteMs(expiresAt, now);
  const total = Math.ceil(ms / 1000);
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${seconds.toString().padStart(2, '0')}`;
}

export function shareProfileWithoutRate(profile: ProviderAccountProfile | Record<string, unknown> | undefined): ProviderAccountProfile {
  const next = profileFromUnknown(profile ?? {});
  delete next.rate;
  return next;
}

export function draftFromInviteProfile(
  profile: ProviderAccountProfile,
  current?: Partial<ProviderDraft>,
): ProviderDraft {
  const lookup: ProviderAccountLookup = {
    shareCode: 'invite-session',
    phone: profile.phone ?? '',
    email: profile.email ?? '',
    profile: shareProfileWithoutRate(profile),
  };
  const draft = draftFromProviderAccount(lookup, current);
  delete draft.rate;
  return draft;
}

// TODO(NATIVE_APP_MIGRATION): LOCAL_CACHE_OPTIMIZATION — Provider invite handshake sessions are cached in localStorage or memory. Native app should keep the handshake on the server session.
function storageOrMemory(): Pick<Storage, 'getItem' | 'setItem'> {
  try {
    if (typeof localStorage !== 'undefined') return localStorage;
  } catch {
    /* Node tests can lack localStorage. */
  }
  return memoryStorage;
}

const memory = new Map<string, string>();

export function clearProviderInviteMemory(): void {
  memory.clear();
}
const memoryStorage: Pick<Storage, 'getItem' | 'setItem'> = {
  getItem: (key) => memory.get(key) ?? null,
  setItem: (key, value) => {
    memory.set(key, value);
  },
};

function readSessions(storage: Pick<Storage, 'getItem'> = storageOrMemory()): ProviderInviteSession[] {
  try {
    const raw = storage.getItem(PROVIDER_INVITE_SESSION_KEY);
    const parsed = raw ? JSON.parse(raw) as unknown : [];
    return Array.isArray(parsed) ? parsed.filter((row): row is ProviderInviteSession => Boolean(row && typeof row === 'object' && typeof (row as ProviderInviteSession).token === 'string')) : [];
  } catch {
    return [];
  }
}

function writeSessions(rows: ProviderInviteSession[], storage: Pick<Storage, 'setItem'> = storageOrMemory()): void {
  if (isSigningOut()) return;
  storage.setItem(PROVIDER_INVITE_SESSION_KEY, JSON.stringify(rows.slice(-40)));
  try {
    window.dispatchEvent(new Event(PROVIDER_INVITE_EVENT));
  } catch {
    /* Tests and SSR can skip the event. */
  }
}

function normalizeSession(session: ProviderInviteSession, now = Date.now()): ProviderInviteSession {
  if (session.status === 'open' && Date.parse(session.expiresAt) <= now) {
    return { ...session, status: 'expired' };
  }
  return session;
}

export function createLocalProviderInviteSession(input: {
  homeId: string;
  homeName: string;
  now?: number;
  token?: string;
}): ProviderInviteSession {
  const now = input.now ?? Date.now();
  const session: ProviderInviteSession = {
    token: (input.token ?? randomToken(18)).toLowerCase(),
    homeId: input.homeId,
    homeName: input.homeName || 'Home',
    status: 'open',
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + PROVIDER_INVITE_TTL_MS).toISOString(),
  };
  const next = readSessions().filter((row) => !(row.homeId === session.homeId && row.status === 'open')).map((row) => normalizeSession(row, now));
  writeSessions([...next, session]);
  return session;
}

export function readLocalProviderInviteSession(token: string, now = Date.now()): ProviderInviteSession | null {
  const needle = token.trim().toLowerCase();
  const rows = readSessions();
  const current = rows.find((row) => row.token === needle);
  if (!current) return null;
  const normalized = normalizeSession(current, now);
  if (normalized.status !== current.status) {
    writeSessions(rows.map((row) => (row.token === needle ? normalized : row)));
  }
  return normalized;
}

export function captureLocalProviderInviteSession(
  token: string,
  profile: ProviderAccountProfile,
  now = Date.now(),
): ProviderInviteSession {
  const current = readLocalProviderInviteSession(token, now);
  if (!current) throw new Error('invalid invite');
  if (current.status === 'expired' || Date.parse(current.expiresAt) <= now) {
    throw new Error('This invite QR has expired.');
  }
  if (current.status !== 'open') throw new Error('This invite QR was already used.');
  const shared = shareProfileWithoutRate(profile);
  if (!shared.name?.trim()) throw new Error('Add your name on your Provider profile, then scan again.');
  const contactIssue = signupContactsProblem({ email: shared.email ?? '', phone: shared.phone ?? '' });
  if (contactIssue) {
    throw new Error('Add both a valid email address and a valid phone number on your Provider profile, then scan again.');
  }
  const captured: ProviderInviteSession = {
    ...current,
    status: 'captured',
    capturedAt: new Date(now).toISOString(),
    profile: shared,
  };
  writeSessions(readSessions().map((row) => (row.token === captured.token ? captured : normalizeSession(row, now))));
  return captured;
}

export function consumeLocalProviderInviteSession(token: string, now = Date.now()): ProviderInviteSession | null {
  const current = readLocalProviderInviteSession(token, now);
  if (!current) return null;
  if (current.status !== 'captured') return current;
  const consumed = { ...current, status: 'consumed' as const };
  writeSessions(readSessions().map((row) => (row.token === consumed.token ? consumed : row)));
  return consumed;
}
