// Pure planning for one-tap co-owner invite acceptance.
// No Deno.serve or service-role access, so unit tests can import this file.

export const SYNTHETIC_INVITE_EMAIL_DOMAIN = 'invite.homebook.local';
export const INVITE_USED_ERROR = 'This invite has already been used.';
export const INVITE_ENDED_ERROR = 'This invite has ended.';

export interface InviteRow {
  id: string;
  home_id: string;
  helper_name: string;
  role_label: string;
  contact: string;
  expires_at: string;
  accepted_at: string | null;
  accepted_by: string | null;
  revoked_at: string | null;
  home_name: string;
}

export interface MembershipRow {
  role: string;
  is_owner: boolean;
}

export function contactLooksLikeEmail(contact: string): boolean {
  return contact.trim().includes('@');
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/;

export function signupEmailProblem(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return 'Add your email address.';
  if (!EMAIL_RE.test(trimmed)) return 'That email doesn’t look right.';
  return null;
}

export function signupPhoneProblem(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return 'Add your phone number.';
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 10) return 'That phone number looks short. Use at least 10 digits.';
  if (digits.length > 15 || trimmed.length > 40) return 'That phone number looks too long.';
  return null;
}

export function signupContactsProblem(input: { email?: string; phone?: string }): string | null {
  return signupEmailProblem(input.email ?? '') ?? signupPhoneProblem(input.phone ?? '');
}

export function syntheticCoOwnerEmail(inviteId: string): string {
  const id = inviteId.trim().toLowerCase();
  return `coowner-${id}@${SYNTHETIC_INVITE_EMAIL_DOMAIN}`;
}

export function isSyntheticInviteEmail(email: string | null | undefined): boolean {
  return (email ?? '').trim().toLowerCase().endsWith(`@${SYNTHETIC_INVITE_EMAIL_DOMAIN}`);
}

export function inviteEmailForContact(contact: string, inviteId: string): string {
  if (contactLooksLikeEmail(contact)) return contact.trim().toLowerCase();
  return syntheticCoOwnerEmail(inviteId);
}

export function normalizedPhoneDigits(contact: string): string {
  return contact.replace(/\D/g, '');
}

export async function inviteTokenHash(token: string): Promise<string> {
  const bytes = new TextEncoder().encode(token);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((value) => value.toString(16).padStart(2, '0')).join('');
}

export function inviteIsLiveCoOwner(row: InviteRow | null, now = Date.now()): boolean {
  if (!row) return false;
  if (row.role_label !== 'co_owner') return false;
  if (row.revoked_at) return false;
  const expires = Date.parse(row.expires_at);
  return Number.isFinite(expires) && expires > now;
}

export function alreadyAcceptedDecision(input: {
  acceptedAt: string | null;
  acceptedBy: string | null;
  callerId: string | null;
  membership: MembershipRow | null;
}): 'continue' | 'already_signed_in' | 'used' {
  if (!input.acceptedAt) return 'continue';
  if (input.callerId && input.acceptedBy && input.callerId === input.acceptedBy) return 'already_signed_in';
  if (input.callerId && input.membership?.role === 'co_owner') return 'already_signed_in';
  return 'used';
}

export function membershipWrite(existing: MembershipRow | null): 'insert' | 'promote' | 'preserve_owner' {
  if (!existing) return 'insert';
  if (existing.role === 'customer' && existing.is_owner) return 'preserve_owner';
  return 'promote';
}

export function readInviteRow(value: unknown): InviteRow | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Record<string, unknown>;
  if (typeof row.id !== 'string' || typeof row.home_id !== 'string') return null;
  return {
    id: row.id,
    home_id: row.home_id,
    helper_name: typeof row.helper_name === 'string' ? row.helper_name : 'Owner',
    role_label: typeof row.role_label === 'string' ? row.role_label : '',
    contact: typeof row.contact === 'string' ? row.contact : '',
    expires_at: typeof row.expires_at === 'string' ? row.expires_at : '',
    accepted_at: typeof row.accepted_at === 'string' ? row.accepted_at : null,
    accepted_by: typeof row.accepted_by === 'string' ? row.accepted_by : null,
    revoked_at: typeof row.revoked_at === 'string' ? row.revoked_at : null,
    home_name: typeof row.home_name === 'string' && row.home_name.trim() ? row.home_name : 'Home',
  };
}

export function readMembership(value: unknown): MembershipRow | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Record<string, unknown>;
  if (typeof row.role !== 'string') return null;
  return { role: row.role, is_owner: row.is_owner === true };
}
