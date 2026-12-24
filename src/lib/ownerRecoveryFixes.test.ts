import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RESET_EMAIL_COPY, SIGN_IN_EMAIL_COPY } from './account';
import { MAGIC_LINK_COPY } from './inviteSignIn';
import {
  AUTH_LINK_BROWSER_COPY,
  AUTH_LINK_EXPIRED_COPY,
  LIVE_AUTH_REDIRECT,
  RESET_LINK_FAILED_COPY,
  authRedirectBase,
  authRedirectErrorCopy,
  authRedirectParams,
  urlAfterAuthCode,
} from './supabaseClient';

describe('owner recovery after logout', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('returns auth emails to the origin that requested them', () => {
    expect(authRedirectBase('http://127.0.0.1:5173', '/homebook-prototype/')).toBe(
      'http://127.0.0.1:5173/homebook-prototype/',
    );
    expect(authRedirectBase('https://4lex-4shaw.github.io', '/homebook-prototype/')).toBe(LIVE_AUTH_REDIRECT);
    expect(authRedirectBase('', '/homebook-prototype/')).toBe(LIVE_AUTH_REDIRECT);
  });

  it('reads expired-link errors from the query or the hash', () => {
    const params = authRedirectParams(
      '?error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired&signup=owner',
      '#error=access_denied&error_code=otp_expired',
    );
    expect(params.get('error_code')).toBe('otp_expired');
    expect(authRedirectErrorCopy({
      error: params.get('error'),
      errorCode: params.get('error_code'),
      errorDescription: params.get('error_description'),
    })).toBe(AUTH_LINK_EXPIRED_COPY);
  });

  it('sends a failed reset exchange to the reset screen instead of the splash', () => {
    vi.stubGlobal('localStorage', { getItem: () => null });
    expect(urlAfterAuthCode({
      pathname: '/homebook-prototype/',
      search: '?code=pkce-code&next=reset',
      hash: '#/',
      next: 'reset',
    })).toBe('/homebook-prototype/?next=reset#/reset-password');
    expect(RESET_LINK_FAILED_COPY).toContain('Homebook app');
    expect(AUTH_LINK_BROWSER_COPY).toContain('Spam or Junk');
  });

  it('asks for email only, keeps Forgot password on sign-in, and tells people to check Spam', () => {
    const welcome = readFileSync(new URL('../pages/welcome.tsx', import.meta.url), 'utf8');
    const reset = readFileSync(new URL('../pages/onboarding.tsx', import.meta.url), 'utf8');
    expect(welcome).toContain('SIGN_IN_EMAIL_COPY');
    expect(welcome).toContain('Forgot password');
    expect(welcome).toContain('RESTORE_EMAIL_COPY');
    expect(welcome).toContain('takeAuthNotice');
    expect(welcome).not.toContain('SMS ✓');
    expect(welcome).not.toContain('Mobile Phone or Email');
    expect(welcome).not.toContain('OR PHONE / EMAIL');
    expect(reset).toContain('Reset link did not finish');
    expect(SIGN_IN_EMAIL_COPY).toContain('email');
    expect(RESET_EMAIL_COPY).toContain('Spam or Junk');
    expect(MAGIC_LINK_COPY).toContain('Spam or Junk');
  });
});
