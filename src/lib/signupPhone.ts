import { savedCustomerPhone } from './customerPhone';
import { cleanPhone, phoneDigits, phoneProblem } from './providers';
import { clearStaleDeletedUserSession, deletedAuthUserError } from './staleSession';
import { supabase } from './supabaseClient';

const PHONE_KEY = 'homebook.signupPhone';

export const SIGNUP_PHONE_COPY = 'Add your phone number.';
export const INVITE_NEEDS_PHONE_COPY = 'Add your phone number to send this invite. The invite was not sent.';

export function signupPhoneProblem(value: string): string | null {
  const phone = cleanPhone(value);
  if (!phone) return SIGNUP_PHONE_COPY;
  const digits = phoneDigits(phone);
  if (phone.length > 40 || digits.length > 15) return 'That phone number looks too long.';
  if (digits.length < 10) return 'That phone number looks short. Use at least 10 digits.';
  return phoneProblem(phone);
}

export function rememberSignupPhone(value: string): string {
  const phone = cleanPhone(value);
  const problem = signupPhoneProblem(phone);
  if (problem) throw new Error(problem);
  try {
// TODO(NATIVE_APP_MIGRATION): LOCAL_CACHE_OPTIMIZATION — Signup phone is cached locally across the auth redirect. Native app should keep onboarding fields in the account session.
    localStorage.setItem(PHONE_KEY, phone);
  } catch {
    /* Private mode can refuse storage. The in-memory caller still has the number. */
  }
  return phone;
}

export function readSignupPhone(): string {
  try {
    const phone = cleanPhone(localStorage.getItem(PHONE_KEY) ?? '');
    return savedCustomerPhone(phone) ? phone : '';
  } catch {
    return '';
  }
}

export function clearSignupPhone(): void {
  try {
    localStorage.removeItem(PHONE_KEY);
  } catch {
    /* Private mode can refuse storage. */
  }
}

export function phoneFromUserMetadata(metadata: Record<string, unknown> | null | undefined): string {
  const raw = metadata?.phone;
  if (typeof raw !== 'string') return '';
  const phone = cleanPhone(raw);
  return savedCustomerPhone(phone) ? phone : '';
}

export function knownAccountPhone(input: {
  homePhone?: string | null;
  metadata?: Record<string, unknown> | null;
} = {}): string {
  if (savedCustomerPhone(input.homePhone)) return cleanPhone(input.homePhone ?? '');
  const pending = readSignupPhone();
  if (pending) return pending;
  return phoneFromUserMetadata(input.metadata);
}

/** Save the number on this device and on the signed-in account as soon as a session exists. */
export async function persistAccountPhone(value: string): Promise<string> {
  const phone = rememberSignupPhone(value);
  const { data } = await supabase.auth.getSession();
  if (!data.session) return phone;
  const verified = data.session.user?.phone_confirmed_at ? cleanPhone(data.session.user.phone ?? '') : '';
  if (verified && savedCustomerPhone(verified) && phoneDigits(verified) !== phoneDigits(phone)) {
    return verified;
  }
  const current = data.session.user?.user_metadata?.phone;
  if (typeof current === 'string' && phoneDigits(current) === phoneDigits(phone)) return phone;
  const { error } = await supabase.auth.updateUser({ data: { phone } });
  if (error) {
    if (deletedAuthUserError(error)) {
      await clearStaleDeletedUserSession();
      return phone;
    }
    throw new Error(error.message || 'The phone number could not be saved.');
  }
  return phone;
}

export async function sessionAccountPhone(): Promise<string> {
  try {
    const { data } = await supabase.auth.getSession();
    const authPhone = typeof data.session?.user.phone === 'string' ? cleanPhone(data.session.user.phone) : '';
    if (savedCustomerPhone(authPhone)) return authPhone;
    return knownAccountPhone({ metadata: data.session?.user.user_metadata ?? null });
  } catch {
    return readSignupPhone();
  }
}
