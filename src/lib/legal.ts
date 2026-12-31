export const LEGAL_LAST_UPDATED = 'December 31, 2026';
export const LEGAL_CONTACT_EMAIL = 'alex.forshaw@gmail.com';
export const LEGAL_OPERATOR = 'Joseph Forshaw (Alex Forshaw)';
export const LEGAL_LOCATION = 'New York, NY';
export const LEGAL_SITE_ORIGIN = 'https://4lex-4shaw.github.io/homebook-prototype';

export const SMS_CODE_CONSENT =
  'By continuing you agree to receive a one-time code by text. Msg & data rates may apply. Reply STOP to opt out. See Terms and Privacy.';
export const SMS_INVITE_CONSENT =
  'By continuing you agree that Homebook may send an invitation text to this number. Msg & data rates may apply. Reply STOP to opt out. See Terms and Privacy.';

export function legalHashHref(page: 'privacy' | 'terms'): string {
  const base = import.meta.env.BASE_URL || '/';
  return `${base}#/${page}`;
}

export function legalStaticHref(page: 'privacy' | 'terms'): string {
  const base = import.meta.env.BASE_URL || '/';
  return `${base}${page}.html`;
}
