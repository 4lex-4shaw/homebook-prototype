import { contactKind, otpProblem } from './onboarding';
import { cleanPhone, phoneDigits } from './providers';

export const DEFAULT_COUNTRY_CODE = '+1';
export const PHONE_CODE_SENT_COPY = 'If this number can receive texts, we sent a 6-digit code.';
export const PHONE_LINK_EMAIL_COPY = 'This number is linked to an existing Homebook account. Sign in with email, then add this phone in Account settings.';
export const PHONE_NO_ACCOUNT_COPY = 'No account uses this number for sign-in yet. Sign in with your email, then verify this phone in Account settings.';
export const PHONE_STORED_NOT_PAIRED_COPY = 'This number is saved on an existing Homebook account but isn\'t set up for sign-in yet. Sign in with that account\'s email, then verify this phone in Account settings.';
export const TEXT_ME_LABEL = 'Text me';
export const WHATSAPP_ME_LABEL = 'WhatsApp';
export const USE_DIFFERENT_NUMBER_LABEL = 'Use a different number';
export const EMAIL_SIGN_IN_SECONDARY = 'Sign in with email';
export const PHONE_ALREADY_HAS_ACCOUNT_COPY = 'This number already has an account';
export const SIGN_IN_INSTEAD_LABEL = 'Sign in instead';
export const PHONE_LOOKUP_LIMIT_COPY = 'Too many attempts. Please try again in a little while.';

export type PhoneOtpChannel = 'sms' | 'whatsapp';

export const PHONE_NOT_VERIFIED_COPY = 'Not verified for sign-in';
export const SIGN_IN_PHONE_EMPTY_COPY = 'Add a phone to sign in by text';
export const PHONE_SIGN_IN_LABEL = 'Text a code to my phone';
export const EMAIL_SIGN_IN_LABEL = 'Use email instead';
export const CREATE_ACCOUNT_LINK = 'New to Homebook? Create an account';
export const ADD_PHONE_PROMPT_COPY = 'Add a verified phone so you can sign in with a text code next time.';
export const EMAIL_NO_ACCOUNT_COPY = 'No account uses this email yet. Create an account if you are new to Homebook.';

export const COUNTRY_CODES = [
  { code: '+1', label: 'United States / Canada (+1)' },
  { code: '+44', label: 'United Kingdom (+44)' },
  { code: '+61', label: 'Australia (+61)' },
  { code: '+353', label: 'Ireland (+353)' },
  { code: '+52', label: 'Mexico (+52)' },
  { code: '+33', label: 'France (+33)' },
  { code: '+49', label: 'Germany (+49)' },
  { code: '+91', label: 'India (+91)' },
] as const;

export function nationalPhoneDigits(value: string): string {
  return phoneDigits(value);
}

export function composeE164(countryCode: string, national: string): string | null {
  const trimmed = cleanPhone(national);
  if (!trimmed) return null;
  if (trimmed.startsWith('+')) {
    const digits = phoneDigits(trimmed);
    if (digits.length < 10 || digits.length > 15) return null;
    return `+${digits}`;
  }
  const country = countryCode.startsWith('+') ? countryCode : `+${countryCode.replace(/\D/g, '')}`;
  let digits = phoneDigits(trimmed);
  if (country === '+1' && digits.length === 11 && digits.startsWith('1')) digits = digits.slice(1);
  if (country === '+1' && digits.length !== 10) return null;
  if (digits.length < 7 || digits.length > 15) return null;
  const combined = `${country}${digits}`.replace(/\D/g, '');
  if (combined.length < 10 || combined.length > 15) return null;
  return `+${combined}`;
}

export function phoneSignInProblem(countryCode: string, national: string): string | null {
  if (!composeE164(countryCode, national)) return 'Enter a valid phone number.';
  return null;
}

export function phoneOtpProblem(code: string): string | null {
  return otpProblem(code);
}

export function looksLikePhoneContact(value: string): boolean {
  return contactKind(value) === 'phone';
}

export function phoneCodeSentCopy(phone: string): string {
  return `Enter the code we sent to ${formatDisplayPhone(phone)}`;
}

export function formatDisplayPhone(value: string): string {
  const digits = phoneDigits(value);
  const national = digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : digits;
  if (national.length === 10) return `(${national.slice(0, 3)}) ${national.slice(3, 6)}-${national.slice(6)}`;
  return cleanPhone(value) || value;
}

export function signInPhoneStatusCopy(verifiedPhone: string): string {
  if (!verifiedPhone.trim()) return SIGN_IN_PHONE_EMPTY_COPY;
  return `Sign-in phone: ${formatDisplayPhone(verifiedPhone)} · Verified`;
}
