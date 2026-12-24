import { friendlyAuthError, PHONE_CODES_OFF_COPY, type AuthErrorInfo } from './account';
import { contactKind, otpProblem } from './onboarding';

export { PHONE_CODES_OFF_COPY };
export const MAGIC_LINK_COPY = 'Check your email and tap the sign-in link. If it is not in your inbox, check Spam or Junk.';
export const OTP_ALTERNATE_LABEL = 'Have a 6-digit code instead?';
export const SMS_INVITE_LEDE = 'This link already arrived by text. Open the home packet, or add your email for a one-tap sign-in link. No text code is required.';

export function contactIsPhone(contact: string): boolean {
  const trimmed = contact.trim();
  if (!trimmed || trimmed.includes('@') || trimmed.startsWith('qr-')) return false;
  return contactKind(trimmed) === 'phone';
}

export function phoneProviderDisabled(error: AuthErrorInfo): boolean {
  const code = (error.code ?? '').toLowerCase();
  const message = (error.message ?? '').toLowerCase();
  return code === 'phone_provider_disabled'
    || message.includes('unsupported phone provider')
    || message.includes('phone_provider_disabled');
}

/** Auth failures stay visible. A disabled phone provider falls back to email sign-in copy. */
export function inviteAuthError(error: AuthErrorInfo): string {
  if (phoneProviderDisabled(error)) return PHONE_CODES_OFF_COPY;
  return friendlyAuthError(error);
}

export type SmsInviteAction =
  | { kind: 'packet' }
  | { kind: 'email-link'; email: string }
  | { kind: 'email-code'; email: string; code: string }
  | { kind: 'invalid'; message: string };

/**
 * An SMS invite never requests a phone OTP. The text already delivered this link.
 * Sign-in, when wanted, is an email magic link or an optional email code.
 */
export function smsInviteAction(input: { intent: 'packet' | 'email' | 'code'; email: string; code: string }): SmsInviteAction {
  if (input.intent === 'packet') return { kind: 'packet' };
  const email = input.email.trim();
  if (contactKind(email) !== 'email') {
    return { kind: 'invalid', message: 'Enter an email address for the sign-in link.' };
  }
  if (input.intent === 'code') {
    const problem = otpProblem(input.code);
    if (problem) return { kind: 'invalid', message: problem };
    return { kind: 'email-code', email, code: input.code.replace(/\s+/g, '') };
  }
  return { kind: 'email-link', email };
}
