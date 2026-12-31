import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CONFIRM_EMAIL_COPY,
  EMAIL_RATE_LIMIT_COPY,
  EXISTING_ACCOUNT_COPY,
  RESEND_COOLDOWN_MS,
  AccountAuthError,
  friendlyAuthError,
  isExistingAccountError,
  isExistingConfirmedSignup,
  isUnconfirmedAuthError,
  resendConfirmation,
  resendCooldownRemaining,
  signInAccount,
  signUpAccount,
  verifyRecoveryOtp,
  requestPhoneOtp,
  requestEmailOtp,
  EMAIL_NO_ACCOUNT_COPY,
  PhoneUnpairedError,
  isUnpairedPhoneOtp,
} from './account';
import { PHONE_STORED_NOT_PAIRED_COPY } from './phoneSignIn';
import { authRedirectBase, emailConfirmedAfterExchange, supabase } from './supabaseClient';

const password = 'correct-horse';

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

function logged(): string {
  return vi.mocked(console.error).mock.calls.flat().join(' ');
}

describe('existing confirmed sign-up', () => {
  it('treats a user with no identities as an account that already exists', () => {
    expect(isExistingConfirmedSignup({ identities: [] })).toBe(true);
    expect(isExistingConfirmedSignup({ identities: null })).toBe(true);
    expect(isExistingConfirmedSignup({})).toBe(true);
    expect(isExistingConfirmedSignup(null)).toBe(false);
    expect(isExistingConfirmedSignup(undefined)).toBe(false);
    expect(isExistingConfirmedSignup({ identities: [{ id: 'email' }] })).toBe(false);
  });

  it('signs in when the password matches an existing account', async () => {
    vi.spyOn(supabase.auth, 'signUp').mockResolvedValue({
      data: { user: { identities: [] }, session: null },
      error: null,
    } as never);
    const signIn = vi.spyOn(supabase.auth, 'signInWithPassword').mockResolvedValue({
      data: { user: { id: 'user' }, session: { access_token: 'token' } },
      error: null,
    } as never);

    await expect(signUpAccount(' Ada@Example.com ', password)).resolves.toBe('');
    expect(signIn).toHaveBeenCalledWith({ email: 'Ada@Example.com', password });
    expect(logged()).not.toContain(password);
  });

  it('asks for sign-in when the existing account rejects the password', async () => {
    vi.spyOn(supabase.auth, 'signUp').mockResolvedValue({
      data: { user: {}, session: null },
      error: null,
    } as never);
    vi.spyOn(supabase.auth, 'signInWithPassword').mockResolvedValue({
      data: { user: null, session: null },
      error: { message: 'Invalid login credentials', status: 400, code: 'invalid_credentials' },
    } as never);

    const caught = await signUpAccount('ada@example.com', password).then(
      () => null,
      (error: unknown) => error,
    );
    expect(isExistingAccountError(caught)).toBe(true);
    expect(caught).toBeInstanceOf(AccountAuthError);
    if (caught instanceof Error) expect(caught.message).toBe(EXISTING_ACCOUNT_COPY);
    expect(logged()).toContain('Invalid login credentials');
    expect(logged()).not.toContain(password);
  });

  it('still asks a new account to confirm, and does not try to sign in', async () => {
    const signIn = vi.spyOn(supabase.auth, 'signInWithPassword');
    vi.spyOn(supabase.auth, 'signUp').mockResolvedValue({
      data: { user: { identities: [{ id: 'email' }] }, session: null },
      error: null,
    } as never);

    await expect(signUpAccount('ada@example.com', password)).resolves.toBe(CONFIRM_EMAIL_COPY);
    expect(signIn).not.toHaveBeenCalled();
  });
});

describe('auth error mapping', () => {
  it('replaces an email send rate limit with a plain sentence and keeps the raw text in the console', () => {
    const raw = 'Email rate limit exceeded';
    expect(
      friendlyAuthError({ status: 429, code: 'over_email_send_rate_limit', message: raw }),
    ).toBe('Too many confirmation emails were sent recently. Please try again in a little while.');
    expect(friendlyAuthError({ message: 'email rate limit exceeded' })).toBe(EMAIL_RATE_LIMIT_COPY);
    expect(friendlyAuthError({ status: 429, code: 'over_email_send_rate_limit', message: 'try later' })).toBe(EMAIL_RATE_LIMIT_COPY);
    expect(logged()).toContain(raw);
    expect(logged()).toContain('email rate limit exceeded');
    expect(logged()).not.toContain(password);
  });

  it('maps other auth failures without showing the server text', () => {
    expect(friendlyAuthError({ status: 429, code: 'over_request_rate_limit', message: 'Request rate limit reached' })).toBe(
      'Too many attempts. Please try again in a little while.',
    );
    expect(friendlyAuthError({ code: 'email_not_confirmed', message: 'Email not confirmed' })).toBe('Confirm your email, then sign in.');
    expect(friendlyAuthError({ status: 400, code: 'phone_provider_disabled', message: 'Unsupported phone provider' })).toBe(
      'Text codes are turned off for this project. Open the home packet from this link, or enter your email for a sign-in link.',
    );
    expect(friendlyAuthError({ code: 'invalid_credentials', message: 'Invalid login credentials' })).toBe(
      'That email and password did not match.',
    );
    expect(friendlyAuthError({ code: 'user_already_exists', message: 'User already registered' })).toBe(EXISTING_ACCOUNT_COPY);
    expect(friendlyAuthError({ message: 'pq: duplicate key', code: 'unexpected_failure', status: 500 })).toBe(
      'That did not work. Please try again.',
    );
    const loggedText = logged();
    expect(loggedText).toContain('Request rate limit reached');
    expect(loggedText).toContain('Email not confirmed');
    expect(loggedText).toContain('pq: duplicate key');
    expect(friendlyAuthError({ message: 'pq: duplicate key' })).not.toContain('duplicate key');
  });

  it('marks an unconfirmed email so sign-in can offer a resend', async () => {
    vi.spyOn(supabase.auth, 'signInWithPassword').mockResolvedValue({
      data: { user: null, session: null },
      error: { message: 'Email not confirmed', status: 400, code: 'email_not_confirmed' },
    } as never);

    const caught = await signInAccount('ada@example.com', password).then(
      () => null,
      (error: unknown) => error,
    );
    expect(isUnconfirmedAuthError(caught)).toBe(true);
    if (caught instanceof Error) {
      expect(caught.message).toBe('Confirm your email, then sign in.');
      expect(caught.message).not.toContain('Email not confirmed');
    }
    expect(logged()).toContain('Email not confirmed');
    expect(logged()).not.toContain(password);
  });

  it('resends a signup confirmation and maps a 429', async () => {
    const resend = vi.spyOn(supabase.auth, 'resend').mockResolvedValue({ data: {}, error: null } as never);
    await resendConfirmation('  ada@example.com ');
    expect(resend).toHaveBeenCalledWith({
      type: 'signup',
      email: 'ada@example.com',
      options: { emailRedirectTo: authRedirectBase() },
    });

    resend.mockResolvedValue({
      data: {},
      error: { message: 'Email rate limit exceeded', status: 429, code: 'over_email_send_rate_limit' },
    } as never);
    await expect(resendConfirmation('ada@example.com')).rejects.toThrow(EMAIL_RATE_LIMIT_COPY);
    expect(logged()).toContain('Email rate limit exceeded');
    expect(logged()).not.toContain(password);
  });
});

describe('resend cooldown', () => {
  it('waits 60 seconds after a confirmation email is sent', () => {
    expect(RESEND_COOLDOWN_MS).toBe(60_000);
    const sentAt = 1_000_000;
    expect(resendCooldownRemaining(null, sentAt)).toBe(0);
    expect(resendCooldownRemaining(sentAt, sentAt)).toBe(60_000);
    expect(resendCooldownRemaining(sentAt, sentAt + 59_999)).toBe(1);
    expect(resendCooldownRemaining(sentAt, sentAt + 60_000)).toBe(0);
    expect(resendCooldownRemaining(sentAt, sentAt + 90_000)).toBe(0);
  });
});

describe('phone and email OTP account creation', () => {
  it('signs in by phone without creating a user', async () => {
    vi.spyOn(supabase, 'rpc').mockResolvedValue({ data: null, error: null } as never);
    const otp = vi.spyOn(supabase.auth, 'signInWithOtp').mockResolvedValue({ data: { user: null, session: null }, error: null } as never);
    await requestPhoneOtp('+19174992203', { channel: 'whatsapp' });
    expect(otp).toHaveBeenCalledWith({ phone: '+19174992203', options: { shouldCreateUser: false, channel: 'whatsapp' } });
  });

  it('creates a phone user only when Create account asks for it', async () => {
    vi.spyOn(supabase, 'rpc').mockResolvedValue({ data: null, error: null } as never);
    const otp = vi.spyOn(supabase.auth, 'signInWithOtp').mockResolvedValue({ data: { user: null, session: null }, error: null } as never);
    await requestPhoneOtp('+19174992203', { createUser: true, channel: 'sms' });
    expect(otp).toHaveBeenCalledWith({ phone: '+19174992203', options: { shouldCreateUser: true, channel: 'sms' } });
  });

  it('treats otp_disabled and user_not_found as an unpaired phone, using codes only', async () => {
    expect(isUnpairedPhoneOtp({ code: 'otp_disabled', message: 'anything' })).toBe(true);
    expect(isUnpairedPhoneOtp({ code: 'user_not_found' })).toBe(true);
    expect(isUnpairedPhoneOtp({ code: 'signup_disabled' })).toBe(true);
    expect(isUnpairedPhoneOtp({ message: 'Signups not allowed for otp' })).toBe(false);
    vi.spyOn(supabase, 'rpc').mockImplementation(((name: string) => {
      if (name === 'phone_entry_status') return Promise.resolve({ data: { paired: false, stored: false }, error: null });
      return Promise.resolve({ data: null, error: null });
    }) as never);
    vi.spyOn(supabase.auth, 'signInWithOtp').mockResolvedValue({
      data: { user: null, session: null },
      error: { message: 'Signups not allowed for otp', status: 422, code: 'otp_disabled' },
    } as never);
    await expect(requestPhoneOtp('+19174992203')).rejects.toBeInstanceOf(PhoneUnpairedError);
    await expect(requestPhoneOtp('+19174992203')).rejects.toMatchObject({ stored: false });
  });

  it('marks an unpaired stored phone so the client can offer email sign-in', async () => {
    vi.spyOn(supabase, 'rpc').mockImplementation(((name: string) => {
      if (name === 'phone_entry_status') return Promise.resolve({ data: { paired: false, stored: true }, error: null });
      return Promise.resolve({ data: null, error: null });
    }) as never);
    vi.spyOn(supabase.auth, 'signInWithOtp').mockResolvedValue({
      data: { user: null, session: null },
      error: { message: 'User not found', status: 400, code: 'user_not_found' },
    } as never);
    await expect(requestPhoneOtp('+19174992203')).rejects.toMatchObject({ stored: true, message: PHONE_STORED_NOT_PAIRED_COPY });
    expect(PHONE_STORED_NOT_PAIRED_COPY.toLowerCase()).not.toContain('someone else');
  });

  it('does not create an email account from the Sign in screen', async () => {
    const otp = vi.spyOn(supabase.auth, 'signInWithOtp').mockResolvedValue({ data: { user: null, session: null }, error: null } as never);
    await requestEmailOtp('alex.forshaw@gmail.com', 'https://example.test/', undefined, false);
    expect(otp).toHaveBeenCalledWith({
      email: 'alex.forshaw@gmail.com',
      options: { emailRedirectTo: 'https://example.test/', shouldCreateUser: false },
    });
  });

  it('asks an unknown sign-in email to create an account', async () => {
    vi.spyOn(supabase.auth, 'signInWithOtp').mockResolvedValue({
      data: { user: null, session: null },
      error: { message: 'Signups not allowed for otp', status: 422, code: 'otp_disabled' },
    } as never);
    await expect(requestEmailOtp('new@example.com', 'https://example.test/', undefined, false)).rejects.toThrow(EMAIL_NO_ACCOUNT_COPY);
  });
});

describe('restore code inside the app', () => {
  it('accepts a recovery code, then a sign-in code, without using a browser session', async () => {
    const verify = vi.spyOn(supabase.auth, 'verifyOtp');
    verify.mockResolvedValueOnce({
      data: { user: null, session: null },
      error: { message: 'Token has expired or is invalid', status: 403, code: 'otp_expired' },
    } as never);
    verify.mockResolvedValueOnce({
      data: { user: { id: 'user' }, session: { access_token: 'token' } },
      error: null,
    } as never);

    await expect(verifyRecoveryOtp('  ada@example.com ', '123 456')).resolves.toBeUndefined();
    expect(verify).toHaveBeenNthCalledWith(1, { email: 'ada@example.com', token: '123456', type: 'recovery' });
    expect(verify).toHaveBeenNthCalledWith(2, { email: 'ada@example.com', token: '123456', type: 'email' });
  });
});

describe('confirmation link without the PKCE verifier', () => {
  it('shows Email confirmed when the client returns the verifier error instead of throwing', () => {
    const error = { message: 'invalid request: both auth code and code verifier should be non-empty' };
    expect(emailConfirmedAfterExchange({ next: null, error, hasSession: false })).toBe(true);
    expect(emailConfirmedAfterExchange({ next: null, error: null, hasSession: false })).toBe(true);
    expect(emailConfirmedAfterExchange({ next: null, error: null, hasSession: true })).toBe(false);
    expect(emailConfirmedAfterExchange({ next: 'reset', error, hasSession: false })).toBe(false);
    expect(emailConfirmedAfterExchange({ next: 'invite', error, hasSession: false })).toBe(false);
  });
});
