import { contactKind } from './onboarding';
import { cleanPhone, phoneDigits } from './providers';
import { persistAccountPhone, signupPhoneProblem } from './signupPhone';
import { clearStaleDeletedUserSession, deletedAuthUserError } from './staleSession';
import { supabase } from './supabaseClient';

export const SIGNUP_EMAIL_COPY = 'Add your email address.';
export const SIGNUP_EMAIL_INVALID_COPY = 'That email doesn’t look right.';
export const SIGNUP_BOTH_COPY = 'Add both your email address and phone number.';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/;

export function signupEmailProblem(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return SIGNUP_EMAIL_COPY;
  if (!EMAIL_RE.test(trimmed) || contactKind(trimmed) !== 'email') return SIGNUP_EMAIL_INVALID_COPY;
  return null;
}

export function signupContactsProblem(input: { email: string; phone: string }): string | null {
  return signupEmailProblem(input.email) ?? signupPhoneProblem(input.phone);
}

export function signupContactsReady(input: { email: string; phone: string }): boolean {
  return signupContactsProblem(input) === null;
}

/** Prefill whichever contact the invite already carried. The invitee still fills the missing one. */
export function prefillSignupContacts(inviteContact: string, current: { email?: string; phone?: string } = {}): { email: string; phone: string } {
  const contact = inviteContact.trim();
  const email = (current.email ?? '').trim() || (contact.includes('@') && !contact.startsWith('qr-') ? contact : '');
  const phone = cleanPhone(current.phone ?? '') || (!contact.includes('@') && !contact.startsWith('qr-') && contactKind(contact) === 'phone' ? contact : '');
  return { email, phone };
}

export function emailFromUserMetadata(metadata: Record<string, unknown> | null | undefined): string {
  const raw = metadata?.email;
  if (typeof raw !== 'string') return '';
  return signupEmailProblem(raw) ? '' : raw.trim();
}

/** Save both contacts on this device and on the signed-in account. */
export async function persistAccountContacts(input: { email: string; phone: string }): Promise<{ email: string; phone: string }> {
  const problem = signupContactsProblem(input);
  if (problem) throw new Error(problem);
  const email = input.email.trim();
  const phone = await persistAccountPhone(input.phone);
  const { data } = await supabase.auth.getSession();
  if (!data.session) return { email, phone };
  const metadata = data.session.user?.user_metadata ?? {};
  const currentEmail = typeof metadata.email === 'string' ? metadata.email.trim() : '';
  const currentPhone = typeof metadata.phone === 'string' ? metadata.phone : '';
  if (currentEmail.toLowerCase() === email.toLowerCase() && phoneDigits(currentPhone) === phoneDigits(phone)) {
    return { email, phone };
  }
  const { error } = await supabase.auth.updateUser({ data: { email, phone } });
  if (error) {
    if (deletedAuthUserError(error)) {
      await clearStaleDeletedUserSession();
      return { email, phone };
    }
    throw new Error(error.message || 'The email and phone number could not be saved.');
  }
  return { email, phone };
}

export async function sessionAccountEmail(): Promise<string> {
  try {
    const { data } = await supabase.auth.getSession();
    const sessionEmail = data.session?.user.email?.trim() ?? '';
    if (sessionEmail && !signupEmailProblem(sessionEmail) && !sessionEmail.toLowerCase().endsWith('@invite.homebook.local')) {
      return sessionEmail;
    }
    return emailFromUserMetadata(data.session?.user.user_metadata ?? null);
  } catch {
    return '';
  }
}
