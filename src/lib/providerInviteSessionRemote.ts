import { readMeta, readMode } from './householdCache';
import { profileFromUnknown } from './providerIdentity';
import {
  captureLocalProviderInviteSession,
  consumeLocalProviderInviteSession,
  createLocalProviderInviteSession,
  readLocalProviderInviteSession,
  sessionIsOpen,
  shareProfileWithoutRate,
  type ProviderInviteSession,
  type ProviderInviteStatus,
} from './providerInviteSession';
import type { ProviderAccountProfile } from './providerIdentity';
import { signupContactsProblem } from './signupContacts';
import { supabase } from './supabaseClient';

function liveHomeId(): string {
  return readMode() === 'home' ? (readMeta()?.homeId ?? '') : '';
}

function asStatus(value: unknown): ProviderInviteStatus {
  return value === 'captured' || value === 'consumed' || value === 'expired' ? value : 'open';
}

function asSession(data: unknown, fallbackHomeName = 'Home'): ProviderInviteSession | null {
  if (!data || typeof data !== 'object') return null;
  const row = data as Record<string, unknown>;
  const token = typeof row.token === 'string' ? row.token : '';
  if (!token) return null;
  const profile = row.profile ? shareProfileWithoutRate(profileFromUnknown(row.profile)) : undefined;
  return {
    token,
    homeId: typeof row.home_id === 'string' ? row.home_id : typeof row.homeId === 'string' ? row.homeId : '',
    homeName: typeof row.home_name === 'string' ? row.home_name : typeof row.homeName === 'string' ? row.homeName : fallbackHomeName,
    status: asStatus(row.status),
    createdAt: typeof row.created_at === 'string' ? row.created_at : new Date().toISOString(),
    expiresAt: typeof row.expires_at === 'string' ? row.expires_at : typeof row.expiresAt === 'string' ? row.expiresAt : '',
    capturedAt: typeof row.captured_at === 'string' ? row.captured_at : undefined,
    profile,
  };
}

export async function createProviderInviteSession(homeName: string): Promise<ProviderInviteSession> {
  const homeId = liveHomeId();
  if (!homeId) {
    return createLocalProviderInviteSession({
      homeId: readMeta()?.homeId || 'local-home',
      homeName,
    });
  }
  const { data, error } = await supabase.rpc('create_provider_invite_session', { p_home_id: homeId });
  if (error) throw new Error(error.message);
  const session = asSession(data, homeName);
  if (!session?.token || !session.expiresAt) throw new Error('The invite QR could not be created.');
  return { ...session, homeName };
}

export interface ProviderInvitePeekResult {
  token: string;
  valid: boolean;
  ended: boolean;
  expiresAt: number | null;
  checkedAt: number;
  networkError: boolean;
}

function endedMessage(message: string): boolean {
  const next = message.toLowerCase();
  return next.includes('invalid') || next.includes('expired') || next.includes('ended') || next.includes('already used');
}

/** Peek a provider QR token. Network errors are not treated as a confirmed valid or ended result. */
export async function peekProviderInviteCheck(token: string): Promise<ProviderInvitePeekResult> {
  const next = token.trim().toLowerCase();
  const checkedAt = Date.now();
  if (!next) {
    return { token: next, valid: false, ended: true, expiresAt: null, checkedAt, networkError: false };
  }
  const local = readLocalProviderInviteSession(next);
  if (local && !sessionIsOpen(local)) {
    return {
      token: next,
      valid: false,
      ended: true,
      expiresAt: Date.parse(local.expiresAt) || null,
      checkedAt,
      networkError: false,
    };
  }
  const { data, error } = await supabase.rpc('peek_provider_invite_session', { p_token: next });
  if (error) {
    if (endedMessage(error.message ?? '')) {
      return { token: next, valid: false, ended: true, expiresAt: null, checkedAt, networkError: false };
    }
    return { token: next, valid: false, ended: false, expiresAt: null, checkedAt, networkError: true };
  }
  const session = asSession({ ...(data as object), token: next }, 'Home');
  if (!session) {
    return { token: next, valid: false, ended: true, expiresAt: null, checkedAt, networkError: false };
  }
  const expiresAt = Date.parse(session.expiresAt);
  const valid = sessionIsOpen(session, checkedAt);
  return {
    token: next,
    valid,
    ended: !valid,
    expiresAt: Number.isFinite(expiresAt) ? expiresAt : null,
    checkedAt,
    networkError: false,
  };
}

/** True when the saved QR token is expired, used, revoked, or missing. Network errors stay false. */
export async function providerInviteSessionHasEnded(token: string): Promise<boolean> {
  const result = await peekProviderInviteCheck(token);
  return result.ended;
}

export async function peekProviderInviteSession(token: string): Promise<ProviderInviteSession> {
  const local = readLocalProviderInviteSession(token);
  if (readMode() !== 'home') {
    if (!local) throw new Error('invalid invite');
    return local;
  }
  const { data, error } = await supabase.rpc('peek_provider_invite_session', { p_token: token });
  if (error) {
    if (local) return local;
    throw new Error(error.message);
  }
  const session = asSession({ ...(data as object), token }, 'Home');
  if (!session) throw new Error('invalid invite');
  return session;
}

export async function getProviderInviteSession(token: string): Promise<ProviderInviteSession> {
  const homeId = liveHomeId();
  if (!homeId) {
    const local = readLocalProviderInviteSession(token);
    if (!local) throw new Error('invalid invite');
    return local;
  }
  const { data, error } = await supabase.rpc('get_provider_invite_session', { p_token: token });
  if (error) throw new Error(error.message);
  const session = asSession(data);
  if (!session) throw new Error('invalid invite');
  return session;
}

export async function captureProviderInviteSession(
  token: string,
  profile: ProviderAccountProfile,
): Promise<ProviderInviteSession> {
  const shared = shareProfileWithoutRate(profile);
  const contactIssue = signupContactsProblem({ email: shared.email ?? '', phone: shared.phone ?? '' });
  if (contactIssue) {
    throw new Error('Add both a valid email address and a valid phone number on your Provider profile, then scan again.');
  }
  if (readMode() !== 'home') {
    return captureLocalProviderInviteSession(token, profile);
  }
  const { data, error } = await supabase.rpc('capture_provider_invite_session', {
    p_token: token,
    p_profile: shareProfileWithoutRate(profile),
  });
  if (error) throw new Error(error.message);
  if (data && typeof data === 'object' && (data as { status?: string }).status === 'add_email_required') {
    throw new Error('add_email_required');
  }
  const session = asSession({ ...(data as object), token });
  if (!session) throw new Error('The profile could not be shared.');
  return session;
}

export async function consumeProviderInviteSession(token: string): Promise<void> {
  if (!liveHomeId()) {
    consumeLocalProviderInviteSession(token);
    return;
  }
  await supabase.rpc('consume_provider_invite_session', { p_token: token });
}
