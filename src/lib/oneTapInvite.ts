import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL, supabase } from './supabaseClient';

export const INVITE_USED_COPY = 'This invite has already been used.';
export const INVITE_ENDED_COPY = 'This invite has ended.';

export interface OneTapAcceptResult {
  homeId: string;
  tokenHash: string | null;
  alreadySignedIn: boolean;
  email: string;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' ? value as Record<string, unknown> : null;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

export function oneTapInviteError(message: string, status?: number): Error & { status?: number; used?: boolean } {
  const error = new Error(message) as Error & { status?: number; used?: boolean };
  error.status = status;
  error.used = status === 410 && message === INVITE_USED_COPY;
  return error;
}

export async function acceptOneTapCoOwner(token: string, contacts?: { email: string; phone: string }): Promise<OneTapAcceptResult> {
  const { data } = await supabase.auth.getSession();
  const access = data.session?.access_token || SUPABASE_PUBLISHABLE_KEY;
  const response = await fetch(`${SUPABASE_URL}/functions/v1/accept-magic-invite`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: SUPABASE_PUBLISHABLE_KEY,
      Authorization: `Bearer ${access}`,
    },
    body: JSON.stringify({
      token,
      ...(contacts ? { email: contacts.email.trim(), phone: contacts.phone.trim() } : {}),
    }),
  });
  const payload = asRecord(await response.json().catch(() => null));
  if (!response.ok || !payload || payload.ok !== true) {
    const message = payload?.status === 'add_email_required'
      ? 'add_email_required'
      : text(payload?.error) || (response.status === 410 ? INVITE_ENDED_COPY : 'The owner invite could not be accepted.');
    throw oneTapInviteError(message, response.status);
  }
  return {
    homeId: text(payload.home_id),
    tokenHash: text(payload.token_hash) || null,
    alreadySignedIn: payload.already_signed_in === true,
    email: text(payload.email),
  };
}

export async function verifyInviteSession(tokenHash: string): Promise<void> {
  const first = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: 'magiclink' });
  if (!first.error) return;
  const second = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: 'email' });
  if (second.error) throw new Error(second.error.message || first.error.message || 'The sign-in session could not be opened.');
}

export async function completeOneTapCoOwnerJoin(token: string, contacts?: { email: string; phone: string }): Promise<string> {
  const accepted = await acceptOneTapCoOwner(token, contacts);
  if (accepted.tokenHash) await verifyInviteSession(accepted.tokenHash);
  if (!accepted.homeId) throw new Error('The home is not on this account yet. Open the invite again.');
  return accepted.homeId;
}
