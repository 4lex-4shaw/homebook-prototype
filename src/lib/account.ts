import { friendlyHomeError } from './household';
import { EMAIL_NO_ACCOUNT_COPY, PHONE_CODE_SENT_COPY, PHONE_LINK_EMAIL_COPY, PHONE_LOOKUP_LIMIT_COPY, PHONE_NO_ACCOUNT_COPY, PHONE_STORED_NOT_PAIRED_COPY, type PhoneOtpChannel } from './phoneSignIn';
import { authRedirectBase, supabase } from './supabaseClient';

export const MIN_PASSWORD_LENGTH = 8;
export const CONFIRM_EMAIL_COPY = 'Check your email to confirm the account, then sign in. If it is not in your inbox, check Spam or Junk.';
export const EMAIL_CONFIRMED_COPY = 'Email confirmed. Sign in with your password, or request a new sign-in link.';
export const RESET_EMAIL_COPY = 'Check your email for a password reset link. If it is not in your inbox, check Spam or Junk.';
export const RECOVERY_CODE_FAILED_COPY = 'That restore code did not work. Request a new email and enter the new code in this app.';
export const SIGN_IN_EMAIL_COPY = 'Use an email address, or switch to phone sign-in.';
export { EMAIL_NO_ACCOUNT_COPY, PHONE_CODE_SENT_COPY, PHONE_LINK_EMAIL_COPY, PHONE_NO_ACCOUNT_COPY, PHONE_STORED_NOT_PAIRED_COPY };
export const EXISTING_ACCOUNT_COPY = 'This email already has an account. Sign in, or use Forgot password.';
export const EMAIL_RATE_LIMIT_COPY = 'Too many confirmation emails were sent recently. Please try again in a little while.';
export const RESEND_SENT_COPY = 'Confirmation email sent.';
export const SAME_PASSWORD_COPY = 'Choose a different password.';
export const PHONE_CODES_OFF_COPY = 'Text codes are turned off for this project. Open the home packet from this link, or enter your email for a sign-in link.';
export const WEAK_PASSWORD_COPY = 'That password is too easy to guess. Choose another.';
export const RESEND_COOLDOWN_MS = 60_000;

const COMMON_PASSWORDS = new Set([
  'password',
  'password1',
  'password123',
  '12345678',
  '123456789',
  'qwertyui',
  'qwerty123',
  'letmein1',
  'changeme',
  'welcome1',
  'admin123',
  'abcd1234',
]);

export function passwordProblem(password: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) return `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
  if (COMMON_PASSWORDS.has(password.toLowerCase())) return WEAK_PASSWORD_COPY;
  return null;
}

export interface AuthErrorInfo {
  message?: string;
  status?: number;
  code?: string | null;
}

export class AccountAuthError extends Error {
  readonly unconfirmed: boolean;
  readonly existingAccount: boolean;

  constructor(message: string, flags?: { unconfirmed?: boolean; existingAccount?: boolean }) {
    super(message);
    this.name = 'AccountAuthError';
    this.unconfirmed = flags?.unconfirmed ?? false;
    this.existingAccount = flags?.existingAccount ?? false;
  }
}

export function isUnconfirmedAuthError(error: unknown): boolean {
  return error instanceof AccountAuthError && error.unconfirmed;
}

export function isExistingAccountError(error: unknown): boolean {
  return error instanceof AccountAuthError && error.existingAccount;
}

/** A confirmed account comes back from sign-up as a user with no identities and no session. */
export function isExistingConfirmedSignup(
  user: { identities?: readonly unknown[] | null } | null | undefined,
): boolean {
  if (!user) return false;
  return !user.identities || user.identities.length === 0;
}

export function resendCooldownRemaining(sentAt: number | null, now: number): number {
  if (sentAt == null) return 0;
  const left = RESEND_COOLDOWN_MS - (now - sentAt);
  return left > 0 ? left : 0;
}

function logAuthFailure(error: AuthErrorInfo): void {
  console.error('auth', error.status ?? '', error.code ?? '', error.message ?? '');
}

export function friendlyAuthError(error: AuthErrorInfo): string {
  const message = error.message ?? '';
  const code = error.code ?? '';
  logAuthFailure(error);
  if (
    code === 'over_email_send_rate_limit' ||
    /email rate limit exceeded/i.test(message) ||
    (error.status === 429 && /email rate limit/i.test(message))
  ) {
    return EMAIL_RATE_LIMIT_COPY;
  }
  if (/only request this after/i.test(message)) {
    return 'Wait a minute before requesting another email, then try again.';
  }
  if (error.status === 429 || code === 'over_request_rate_limit' || code === 'over_sms_send_rate_limit' || /rate limit/i.test(message)) {
    return 'Too many attempts. Please try again in a little while.';
  }
  if (code === 'email_not_confirmed' || /email not confirmed/i.test(message)) {
    return 'Confirm your email, then sign in.';
  }
  if (code === 'invalid_credentials' || /invalid login credentials/i.test(message)) {
    return 'That email and password did not match.';
  }
  if (code === 'user_already_exists' || code === 'email_exists' || /already registered/i.test(message)) {
    return EXISTING_ACCOUNT_COPY;
  }
  if (code === 'weak_password' || /password should be at least/i.test(message) || /password is too short/i.test(message)) {
    return `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
  }
  if (code === 'email_address_invalid' || /invalid email/i.test(message) || /unable to validate email/i.test(message)) {
    return 'That email doesn’t look right.';
  }
  if (code === 'email_address_not_authorized') return 'That email cannot receive mail from this project yet.';
  if (code === 'signup_disabled' || code === 'email_provider_disabled' || /signups not allowed/i.test(message)) {
    return 'New accounts are not available right now.';
  }
  if (code === 'phone_provider_disabled' || /unsupported phone provider/i.test(message)) {
    return PHONE_CODES_OFF_COPY;
  }
  if (code === 'otp_expired' || code === 'flow_state_expired' || /email link is invalid|has expired/i.test(message)) {
    return 'That code or link has expired. Request a new one.';
  }
  if (/linked to an existing Homebook account/i.test(message) || /sign in with email, then add this phone/i.test(message)) {
    return PHONE_LINK_EMAIL_COPY;
  }
  if (code === 'otp_disabled' || /signups not allowed for otp/i.test(message)) {
    return PHONE_NO_ACCOUNT_COPY;
  }
  if (code === 'phone_exists' || /phone.*(already|registered|exists)/i.test(message)) {
    return 'That phone is already used for sign-in on another Homebook account. Sign in with that account, or use a different number.';
  }
  if (code === 'same_password' || /should be different from the old password/i.test(message)) {
    return SAME_PASSWORD_COPY;
  }
  if (code === 'session_not_found' || /auth session missing/i.test(message)) return 'Sign in, then try again.';
  if (/failed to fetch|network request failed|load failed/i.test(message)) {
    return 'Could not reach the account service. Check your connection and try again.';
  }
  return 'That did not work. Please try again.';
}

function authFailure(error: AuthErrorInfo): AccountAuthError {
  const unconfirmed = (error.code ?? '') === 'email_not_confirmed' || /email not confirmed/i.test(error.message ?? '');
  return new AccountAuthError(friendlyAuthError(error), { unconfirmed });
}

export interface AccountHome {
  id: string;
  name: string;
  address: string;
  phone?: string | null;
  role: 'customer' | 'provider' | 'co_owner';
  sp_id?: string | null;
  /** False for an approved household member. Absent on older responses. */
  is_owner?: boolean;
  recovery_key: string | null;
}

export async function sessionEmail(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.user.email ?? null;
}

/** True when this device has a signed-in account, including phone-only sessions with no email. */
export async function sessionSignedIn(): Promise<boolean> {
  const { data } = await supabase.auth.getSession();
  return Boolean(data.session?.user?.id);
}

export async function sessionUserId(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.user.id ?? null;
}

export async function signInAccount(email: string, password: string): Promise<void> {
  const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
  if (error) throw authFailure(error);
}

export function isMissingOtpAccount(error: AuthErrorInfo): boolean {
  const code = (error.code ?? '').toLowerCase();
  const message = error.message ?? '';
  return code === 'otp_disabled'
    || code === 'user_not_found'
    || /signups not allowed for otp/i.test(message)
    || /user not found/i.test(message);
}

/** Phone sign-in treats an unpaired number from Auth error codes only. */
export function isUnpairedPhoneOtp(error: AuthErrorInfo): boolean {
  const code = (error.code ?? '').toLowerCase();
  return code === 'otp_disabled' || code === 'user_not_found' || code === 'signup_disabled';
}

export class PhoneUnpairedError extends Error {
  readonly stored: boolean;
  constructor(stored: boolean) {
    super(stored ? PHONE_STORED_NOT_PAIRED_COPY : PHONE_NO_ACCOUNT_COPY);
    this.name = 'PhoneUnpairedError';
    this.stored = stored;
  }
}

export function isPhoneUnpairedError(error: unknown): error is PhoneUnpairedError {
  return error instanceof PhoneUnpairedError;
}

export async function requestEmailOtp(
  email: string,
  redirectTo = authRedirectBase(),
  metadata?: { phone?: string; email?: string },
  createUser = true,
): Promise<void> {
  const { error } = await supabase.auth.signInWithOtp({
    email: email.trim(),
    options: {
      emailRedirectTo: redirectTo,
      shouldCreateUser: createUser,
      ...(metadata ? { data: metadata } : {}),
    },
  });
  if (error) {
    if (!createUser && isMissingOtpAccount(error)) throw new AccountAuthError(EMAIL_NO_ACCOUNT_COPY);
    throw authFailure(error);
  }
}

export async function verifyEmailOtp(email: string, token: string): Promise<void> {
  const { error } = await supabase.auth.verifyOtp({ email: email.trim(), token: token.trim(), type: 'email' });
  if (error) throw authFailure(error);
}

/** Finish a restore email inside this app. The 6-digit token does not need the browser that opened a link. */
export async function verifyRecoveryOtp(email: string, token: string): Promise<void> {
  const digits = token.replace(/\s+/g, '');
  const recovery = await supabase.auth.verifyOtp({ email: email.trim(), token: digits, type: 'recovery' });
  if (!recovery.error && recovery.data.session) return;
  const signIn = await supabase.auth.verifyOtp({ email: email.trim(), token: digits, type: 'email' });
  if (!signIn.error && signIn.data.session) return;
  throw authFailure(recovery.error ?? signIn.error ?? { message: RECOVERY_CODE_FAILED_COPY });
}

export async function rememberOtpChannel(phone: string, channel: PhoneOtpChannel): Promise<void> {
  const { error } = await supabase.rpc('remember_otp_channel', { p_phone: phone.trim(), p_channel: channel });
  if (error) {
    /* The hook falls back to SMS if the hint cannot be stored. */
  }
}

export async function phoneEntryStatus(phone: string): Promise<{ paired: boolean; stored: boolean; limited: boolean }> {
  const { data, error } = await supabase.rpc('phone_entry_status', { p_phone: phone.trim() });
  if (error || !data || typeof data !== 'object') return { paired: false, stored: false, limited: false };
  const row = data as { paired?: unknown; stored?: unknown; limited?: unknown };
  return { paired: row.paired === true, stored: row.stored === true, limited: row.limited === true };
}

export async function requestPhoneOtp(phone: string, options?: { createUser?: boolean; channel?: PhoneOtpChannel }): Promise<void> {
  const createUser = options?.createUser === true;
  const channel = options?.channel === 'whatsapp' ? 'whatsapp' : 'sms';
  await rememberOtpChannel(phone, channel);
  const { error } = await supabase.auth.signInWithOtp({
    phone: phone.trim(),
    options: { shouldCreateUser: createUser, channel },
  });
  if (error) {
    if (!createUser && isUnpairedPhoneOtp(error)) {
      const status = await phoneEntryStatus(phone);
      if (status.limited) throw new AccountAuthError(PHONE_LOOKUP_LIMIT_COPY);
      throw new PhoneUnpairedError(status.stored);
    }
    throw authFailure(error);
  }
}

export async function verifyPhoneOtp(phone: string, token: string): Promise<void> {
  const { error } = await supabase.auth.verifyOtp({ phone: phone.trim(), token: token.trim(), type: 'sms' });
  if (error) throw authFailure(error);
}

export async function sessionAuthPhone(): Promise<string> {
  const { data } = await supabase.auth.getSession();
  const user = data.session?.user;
  if (!user?.phone || !user.phone_confirmed_at) return '';
  return user.phone.trim();
}

/** Phone signup leaves only a phone identity. Email, magic link, OTP, and password signups keep a non-phone identity even when the email is still unconfirmed. */
export function sessionIsPhoneAccount(user: { identities?: readonly { provider?: string | null }[] | null } | null | undefined): boolean {
  const identities = user?.identities;
  if (!identities || identities.length === 0) return false;
  return identities.every((row) => (row.provider ?? '') === 'phone');
}

export async function sessionPhoneAccount(): Promise<boolean> {
  try {
    const { data } = await supabase.auth.getSession();
    const user = data.session?.user;
    if (!user) return false;
    if (Array.isArray(user.identities) && user.identities.length > 0) return sessionIsPhoneAccount(user);
    if (typeof supabase.auth.getUser !== 'function') return false;
    const fresh = await supabase.auth.getUser();
    return sessionIsPhoneAccount(fresh.data.user);
  } catch {
    return false;
  }
}

export async function sessionVerifiedEmail(): Promise<string> {
  const { data } = await supabase.auth.getSession();
  const user = data.session?.user;
  const email = (user?.email ?? '').trim();
  if (!email || email.toLowerCase().endsWith('@invite.homebook.local')) return '';
  if (!user?.email_confirmed_at) return '';
  return email;
}

export async function requestAccountEmail(email: string): Promise<void> {
  const { error } = await supabase.auth.updateUser({ email: email.trim() });
  if (error) throw authFailure(error);
}

export async function requestPhoneChange(phone: string, channel: PhoneOtpChannel = 'sms'): Promise<void> {
  await rememberOtpChannel(phone, channel);
  const { error } = await supabase.auth.updateUser({ phone: phone.trim() });
  if (error) throw authFailure(error);
}

export async function verifyPhoneChange(phone: string, token: string): Promise<void> {
  const { error } = await supabase.auth.verifyOtp({
    phone: phone.trim(),
    token: token.trim(),
    type: 'phone_change',
  });
  if (error) throw authFailure(error);
}

export async function signInWithProvider(provider: 'apple' | 'google', redirectTo = authRedirectBase()): Promise<void> {
  const { error } = await supabase.auth.signInWithOAuth({
    provider,
    options: { redirectTo },
  });
  if (error) throw authFailure(error);
}

export async function signUpAccount(email: string, password: string): Promise<string> {
  const problem = passwordProblem(password);
  if (problem) throw new Error(problem);
  const trimmed = email.trim();
  const { data, error } = await supabase.auth.signUp({
    email: trimmed,
    password,
    options: { emailRedirectTo: authRedirectBase() },
  });
  if (error) throw authFailure(error);
  if (isExistingConfirmedSignup(data.user)) {
    try {
      const signedIn = await supabase.auth.signInWithPassword({ email: trimmed, password });
      if (!signedIn.error) return '';
      logAuthFailure(signedIn.error);
    } catch (caught) {
      logAuthFailure({ message: caught instanceof Error ? caught.message : '' });
    }
    throw new AccountAuthError(EXISTING_ACCOUNT_COPY, { existingAccount: true });
  }
  if (!data.session) return CONFIRM_EMAIL_COPY;
  return '';
}

export async function resendConfirmation(email: string): Promise<void> {
  const { error } = await supabase.auth.resend({
    type: 'signup',
    email: email.trim(),
    options: { emailRedirectTo: authRedirectBase() },
  });
  if (error) throw authFailure(error);
}

export async function requestPasswordReset(email: string): Promise<void> {
  const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
    redirectTo: `${authRedirectBase()}?next=reset`,
  });
  if (error) throw authFailure(error);
}

export async function updatePassword(password: string): Promise<void> {
  const problem = passwordProblem(password);
  if (problem) throw new Error(problem);
  const { error } = await supabase.auth.updateUser({ password });
  if (error) throw authFailure(error);
}

export async function signOutAccount(scope: 'local' | 'global' = 'local'): Promise<{ warning?: string }> {
  const { performSignOut } = await import('./sessionCleanup');
  try {
    return await performSignOut(scope);
  } catch (caught) {
    const info = caught && typeof caught === 'object' ? caught as AuthErrorInfo : { message: caught instanceof Error ? caught.message : '' };
    throw authFailure(info);
  }
}

export const HOMES_LIST_RETRY_COPY = 'Could not load the homes on this account. Try again.';
export const ACCOUNT_HOMES_CACHE_MS = 30_000;
export const ACCOUNT_HOMES_FAILURE_MS = 30_000;
export const ACCOUNT_HOMES_BACKOFF_MAX_MS = 5 * 60_000;

// TODO(NATIVE_APP_MIGRATION): LOCAL_CACHE_OPTIMIZATION — In-memory homes list cache avoids repeat my_homes calls. Native app should keep an account-level server subscription.
let homesCache: { at: number; homes: AccountHome[] } | null = null;
let homesFailure: { at: number; error: Error; waitMs: number; tries: number } | null = null;
let homesInflight: Promise<AccountHome[]> | null = null;

export function homesFailureWaitMs(tries: number): number {
  const wait = ACCOUNT_HOMES_FAILURE_MS * 2 ** Math.max(0, tries - 1);
  return Math.min(ACCOUNT_HOMES_BACKOFF_MAX_MS, wait);
}

export function forgetAccountHomesCache(): void {
  homesCache = null;
  homesInflight = null;
  if (homesFailure && Date.now() - homesFailure.at >= homesFailure.waitMs) {
    homesFailure = null;
  }
}

export function resetAccountHomesMemory(): void {
  homesCache = null;
  homesInflight = null;
  homesFailure = null;
}

export function homesListErrorCopy(message: string): string {
  if (/too many requests|too many attempts/i.test(message)) {
    return 'Too many attempts. Wait a bit and try again.';
  }
  return HOMES_LIST_RETRY_COPY;
}

/** Homes still on the account after the open home is gone. Prefer a home this person manages. */
export function nextHomeAfterLoss(homes: AccountHome[], goneId: string | null): AccountHome | undefined {
  const remaining = homes.filter((home) => home.id !== goneId);
  return remaining.find((home) => home.role !== 'provider') ?? remaining[0];
}

async function fetchAccountHomes(): Promise<AccountHome[]> {
  const { data, error } = await supabase.rpc('my_homes');
  if (error) throw new Error(error.message);
  return Array.isArray(data) ? (data as AccountHome[]) : [];
}

export async function listAccountHomes(options?: { fresh?: boolean }): Promise<AccountHome[]> {
  const now = Date.now();
  if (!options?.fresh && homesCache && now - homesCache.at < ACCOUNT_HOMES_CACHE_MS) {
    return homesCache.homes;
  }
  if (homesFailure && now - homesFailure.at < homesFailure.waitMs) {
    throw homesFailure.error;
  }
  if (homesInflight) return homesInflight;
  homesInflight = fetchAccountHomes()
    .then((homes) => {
      homesCache = { at: Date.now(), homes };
      homesFailure = null;
      return homes;
    })
    .catch((caught: unknown) => {
      const error = caught instanceof Error ? caught : new Error(HOMES_LIST_RETRY_COPY);
      const tries = (homesFailure?.tries ?? 0) + 1;
      homesFailure = { at: Date.now(), error, waitMs: homesFailureWaitMs(tries), tries };
      throw error;
    })
    .finally(() => {
      homesInflight = null;
    });
  return homesInflight;
}

export interface AcceptedInvite {
  home_id: string;
  sp_id: string | null;
}

export function pickInvitedProviderHome<T extends { id: string; role: string; sp_id?: string | null }>(
  homes: T[],
  accepted: AcceptedInvite[],
): T | undefined {
  const wanted = new Set(accepted.filter((row) => row.sp_id).map((row) => row.home_id));
  const providers = homes.filter((home) => home.role === 'provider' && home.sp_id);
  return providers.find((home) => wanted.has(home.id)) ?? providers[0];
}

let acceptInvitesInflight: Promise<AcceptedInvite[]> | null = null;
let lastAcceptInvitesAt = 0;
let lastAcceptInvitesResult: AcceptedInvite[] = [];
const ACCEPT_INVITES_MIN_INTERVAL_MS = 1000;

export async function acceptInvites(): Promise<AcceptedInvite[]> {
  if (acceptInvitesInflight) return acceptInvitesInflight;
  if (lastAcceptInvitesAt && Date.now() - lastAcceptInvitesAt < ACCEPT_INVITES_MIN_INTERVAL_MS) {
    return lastAcceptInvitesResult;
  }
  acceptInvitesInflight = (async () => {
    const { data } = await supabase.auth.getSession();
    if (!data.session) return { rows: [] as AcceptedInvite[], recorded: false };
    const result = await supabase.rpc('accept_invites');
    if (result.error || !Array.isArray(result.data)) return { rows: [] as AcceptedInvite[], recorded: false };
    return { rows: result.data as AcceptedInvite[], recorded: true };
  })()
    .then(({ rows, recorded }) => {
      if (recorded) {
        lastAcceptInvitesResult = rows;
        lastAcceptInvitesAt = Date.now();
      }
      return rows;
    })
    .finally(() => {
      acceptInvitesInflight = null;
    });
  return acceptInvitesInflight;
}

export function resetAcceptInvitesGuard(): void {
  acceptInvitesInflight = null;
  lastAcceptInvitesAt = 0;
  lastAcceptInvitesResult = [];
}

export async function claimHome(key: string): Promise<void> {
  const { error } = await supabase.rpc('claim_home', { p_key: key });
  if (error) throw new Error(friendlyHomeError(error.message));
  const { rememberFirstHomeSession } = await import('./accountOnboarding');
  rememberFirstHomeSession();
}
