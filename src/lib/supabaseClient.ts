import { createClient } from '@supabase/supabase-js';
import { authReturnUrl } from './honest';
import { inviteTokenFromHash, isInvitePath, readPendingInvite } from './pendingInvite';
import { settlePkceCode } from './pkceExchange';
import { shouldOfferAppHandoff } from './restoreAccount';
import { authStorageKey, clearHeldAuthCode, holdAuthCodeWithoutVerifier, readHeldAuthCode } from './restoreHold';

function requiredEnv(name: 'VITE_SUPABASE_URL' | 'VITE_SUPABASE_PUBLISHABLE_KEY'): string {
  const value = import.meta.env[name];
  if (!value) throw new Error(`Missing ${name}. Homebook will not start without it.`);
  return value;
}

const url = requiredEnv('VITE_SUPABASE_URL');
const key = requiredEnv('VITE_SUPABASE_PUBLISHABLE_KEY');

export const SUPABASE_URL = url;
export const SUPABASE_PUBLISHABLE_KEY = key;

export const LIVE_AUTH_REDIRECT = 'https://4lex-4shaw.github.io/homebook-prototype/';

/** Return email links to the origin that requested them, including local and preview builds. */
export function authRedirectBase(
  origin = typeof window === 'undefined' ? '' : window.location.origin,
  base = import.meta.env.BASE_URL || '/homebook-prototype/',
): string {
  if (!origin || origin === 'null') return LIVE_AUTH_REDIRECT;
  const path = base.endsWith('/') ? base : `${base}/`;
  return `${origin}${path}`;
}

export const AUTH_REDIRECT = authRedirectBase();

if (typeof window !== 'undefined') {
  holdAuthCodeWithoutVerifier({
    href: window.location.href,
    supabaseUrl: url,
    storage: window.localStorage,
    session: window.sessionStorage,
    replaceUrl: (next) => window.history.replaceState({}, '', next),
  });
}

/** The client exchanges ?code= once during startup. Do not exchange it again. */
export const DETECT_SESSION_IN_URL = true;

export const supabase = createClient(url, key, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: DETECT_SESSION_IN_URL,
    flowType: 'pkce',
  },
});

const EMAIL_CONFIRMED_KEY = 'homebook.emailConfirmed';
const AUTH_NOTICE_KEY = 'homebook.authNotice';
let cachedAuthNotice: string | null = null;
let cachedEmailConfirmed: boolean | null = null;

export const AUTH_LINK_BROWSER_COPY =
  'That email link could not finish signing you in on this browser. Request a new link from this page and open it here. Check Spam or Junk if the message is not in your inbox.';
export const RESET_LINK_FAILED_COPY =
  'That reset link could not finish in this browser. Open the Homebook app and paste the restore ticket from the browser page. Check Spam or Junk if the message is not in your inbox.';
export const AUTH_LINK_EXPIRED_COPY = 'That link has expired. Request a new one.';

/** The confirmation link can succeed in a browser that does not hold the PKCE verifier. */
export function takeEmailConfirmedNotice(): boolean {
  if (cachedEmailConfirmed != null) return cachedEmailConfirmed;
  try {
    const value = sessionStorage.getItem(EMAIL_CONFIRMED_KEY);
    sessionStorage.removeItem(EMAIL_CONFIRMED_KEY);
    cachedEmailConfirmed = value === '1';
    return cachedEmailConfirmed;
  } catch {
    cachedEmailConfirmed = false;
    return false;
  }
}

function rememberEmailConfirmed(): void {
  cachedEmailConfirmed = true;
  try {
    sessionStorage.setItem(EMAIL_CONFIRMED_KEY, '1');
  } catch {
    /* Private mode can refuse storage. The sign-in screen still loads. */
  }
}

export function rememberAuthNotice(message: string): void {
  cachedAuthNotice = message;
  try {
    sessionStorage.setItem(AUTH_NOTICE_KEY, message);
  } catch {
    /* Private mode can refuse storage. The sign-in screen still loads. */
  }
}

export function takeAuthNotice(): string {
  if (cachedAuthNotice != null) return cachedAuthNotice;
  try {
    const value = sessionStorage.getItem(AUTH_NOTICE_KEY) ?? '';
    sessionStorage.removeItem(AUTH_NOTICE_KEY);
    cachedAuthNotice = value;
    return value;
  } catch {
    cachedAuthNotice = '';
    return '';
  }
}

export function authRedirectParams(search: string, hash: string): URLSearchParams {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const rawHash = hash.startsWith('#') ? hash.slice(1) : hash;
  const hashQuery = rawHash.includes('?')
    ? rawHash.slice(rawHash.indexOf('?') + 1)
    : rawHash.includes('=') && !rawHash.startsWith('/')
      ? rawHash
      : '';
  const fromHash = new URLSearchParams(hashQuery);
  fromHash.forEach((value, key) => {
    if (!params.has(key)) params.set(key, value);
  });
  return params;
}

export function authRedirectErrorCopy(input: {
  error?: string | null;
  errorCode?: string | null;
  errorDescription?: string | null;
}): string | null {
  const text = `${input.error ?? ''} ${input.errorCode ?? ''} ${input.errorDescription ?? ''}`.toLowerCase();
  if (!text.trim()) return null;
  if (text.includes('otp_expired') || text.includes('expired') || text.includes('invalid')) {
    return AUTH_LINK_EXPIRED_COPY;
  }
  return AUTH_LINK_BROWSER_COPY;
}

export interface AuthExchangeError {
  message?: string;
  code?: string;
}

/**
 * supabase-js returns `{ error }` for a missing PKCE verifier. It does not throw.
 * The verify endpoint has already confirmed the email, so this browser should say so.
 */
export function emailConfirmedAfterExchange(input: {
  next: string | null;
  error: AuthExchangeError | null;
  hasSession: boolean;
}): boolean {
  if (input.hasSession && !input.error) return false;
  if (input.next === 'reset' || input.next === 'invite') return false;
  const text = `${input.error?.code ?? ''} ${input.error?.message ?? ''}`.toLowerCase();
  return text.includes('code verifier') || text.includes('code_verifier') || text.includes('pkce') || !input.hasSession;
}

function clearAuthCode(): void {
  const url = new URL(window.location.href);
  url.searchParams.delete('code');
  url.searchParams.delete('token_hash');
  url.searchParams.delete('type');
  url.searchParams.delete('error');
  url.searchParams.delete('error_code');
  url.searchParams.delete('error_description');
  const hashPath = url.hash.split('?')[0] || '#/';
  const cleanHash = hashPath.includes('=') && !hashPath.startsWith('#/') ? '#/' : hashPath;
  window.history.replaceState({}, '', `${url.pathname}${url.search}${cleanHash}`);
}

function landAfterAuthFailure(next: string | null): void {
  if (next === 'reset') rememberAuthNotice(RESET_LINK_FAILED_COPY);
  else rememberAuthNotice(AUTH_LINK_BROWSER_COPY);
  const path = urlAfterAuthCode({
    pathname: window.location.pathname,
    search: window.location.search,
    hash: window.location.hash,
    next,
  });
  window.history.replaceState({}, '', path);
}

/** Keep a hash route such as #/invite/<token>. Reset links still go to the reset screen. */
export function urlAfterAuthCode(input: { pathname: string; search: string; hash: string; next: string | null }): string {
  // An admin invite email appends its session as a second fragment. It must not stay in an address people save or share.
  const route = input.hash.replace(/^#/, '').split(/[?#]/)[0] ?? '';
  const hash = route ? `#${route}` : '';
  if (hash.startsWith('#/') && hash.length > 2 && input.next !== 'reset') {
    const params = new URLSearchParams(input.search.startsWith('?') ? input.search.slice(1) : input.search);
    params.delete('code');
    params.delete('token_hash');
    params.delete('type');
    const query = params.toString();
    return `${input.pathname}${query ? `?${query}` : ''}${hash}`;
  }
  const pending = inviteTokenFromHash(input.hash) || readPendingInvite();
  if (pending && input.next !== 'reset') {
    const params = new URLSearchParams(input.search.startsWith('?') ? input.search.slice(1) : input.search);
    params.delete('code');
    params.delete('token_hash');
    params.delete('type');
    params.delete('next');
    const query = params.toString();
    return `${input.pathname}${query ? `?${query}` : ''}#/invite/${pending}`;
  }
  return authReturnUrl({ pathname: input.pathname, search: input.search, next: input.next });
}

function finishConfirmedLanding(): void {
  rememberEmailConfirmed();
  rememberAuthNotice(AUTH_LINK_BROWSER_COPY);
  clearAuthCode();
}

async function sessionFromClientInit(): Promise<{ session: boolean; error: AuthExchangeError | null }> {
  const auth = supabase.auth as typeof supabase.auth & {
    initialize?: () => Promise<{ error: { message?: string; code?: string } | null }>;
  };
  if (auth.initialize) {
    const ready = await auth.initialize();
    if (ready.error) return { session: false, error: { message: ready.error.message, code: ready.error.code } };
  }
  const { data, error } = await supabase.auth.getSession();
  return {
    session: Boolean(data.session),
    error: error ? { message: error.message, code: error.code } : null,
  };
}

/** An invite email opens its invite, which has its own Home Screen steps. */
function landsOnInvite(): boolean {
  return isInvitePath(window.location.hash.replace(/^#/, ''));
}

/** Pull a confirmation link's session in before the hash router rewrites the URL. */
export async function completeAuthRedirect(): Promise<void> {
  const params = authRedirectParams(window.location.search, window.location.hash);
  const code = params.get('code');
  const next = params.get('next') ?? new URLSearchParams(window.location.search).get('next');
  const tokenHash = params.get('token_hash');
  const otpType = params.get('type');
  const hash = window.location.hash.replace(/^#/, '');
  const tokenSource = hash.includes('#access_token=')
    ? hash.slice(hash.indexOf('#access_token=') + 1)
    : hash.includes('access_token=')
      ? hash.replace(/^\//, '')
      : '';
  const hashParams = new URLSearchParams(tokenSource);
  const accessToken = hashParams.get('access_token') ?? params.get('access_token');
  const refreshToken = hashParams.get('refresh_token') ?? params.get('refresh_token');
  const redirectError = authRedirectErrorCopy({
    error: params.get('error'),
    errorCode: params.get('error_code'),
    errorDescription: params.get('error_description'),
  });
  if (!code && !tokenHash && !(accessToken && refreshToken)) {
    const held = readHeldAuthCode();
    if (held) {
      const verifier = window.localStorage.getItem(`${authStorageKey(SUPABASE_URL)}-code-verifier`);
      if (verifier) {
        const exchanged = await supabase.auth.exchangeCodeForSession(held.code);
        if (!exchanged.error && exchanged.data.session) {
          clearHeldAuthCode();
          if (shouldOfferAppHandoff() && !landsOnInvite()) {
            const nextParams = new URLSearchParams(window.location.search);
            if (held.next) nextParams.set('next', held.next);
            const query = nextParams.toString();
            window.history.replaceState({}, '', `${window.location.pathname}${query ? `?${query}` : ''}#/restore-handoff`);
            return;
          }
          const path = urlAfterAuthCode({
            pathname: window.location.pathname,
            search: window.location.search,
            hash: window.location.hash,
            next: held.next,
          });
          window.history.replaceState({}, '', path);
          return;
        }
      }
      window.history.replaceState({}, '', `${window.location.pathname}${window.location.search}#/restore-handoff`);
      return;
    }
    if (redirectError) {
      rememberAuthNotice(redirectError);
      clearAuthCode();
    }
    return;
  }
  try {
    if (tokenHash && otpType) {
      const verified = await supabase.auth.verifyOtp({
        token_hash: tokenHash,
        type: otpType as 'signup' | 'invite' | 'magiclink' | 'recovery' | 'email_change' | 'email',
      });
      if (verified.error || !verified.data.session) {
        if (next === 'reset') rememberAuthNotice(RESET_LINK_FAILED_COPY);
        else if (emailConfirmedAfterExchange({ next, error: verified.error, hasSession: false })) {
          rememberEmailConfirmed();
          rememberAuthNotice(AUTH_LINK_BROWSER_COPY);
        } else rememberAuthNotice(AUTH_LINK_BROWSER_COPY);
        landAfterAuthFailure(next);
        return;
      }
    } else if (code) {
      const exchanged = await settlePkceCode({
        code,
        detectSessionInUrl: DETECT_SESSION_IN_URL,
        readSession: sessionFromClientInit,
        exchange: async (authCode) => {
          const result = await supabase.auth.exchangeCodeForSession(authCode);
          return {
            session: Boolean(result.data.session),
            error: result.error ? { message: result.error.message, code: result.error.code } : null,
          };
        },
      });
      const hasSession = exchanged.session;
      if (!hasSession || exchanged.error) {
        if (emailConfirmedAfterExchange({ next, error: exchanged.error, hasSession })) rememberEmailConfirmed();
        landAfterAuthFailure(next);
        return;
      }
    } else if (accessToken && refreshToken) {
      const existing = await supabase.auth.getSession();
      if (!existing.data.session) {
        const session = await supabase.auth.setSession({ access_token: accessToken, refresh_token: refreshToken });
        if (session.error || !session.data.session) {
          finishConfirmedLanding();
          return;
        }
      }
    }
    if (shouldOfferAppHandoff() && !landsOnInvite()) {
      const params = new URLSearchParams(window.location.search);
      if (next) params.set('next', next);
      const query = params.toString();
      window.history.replaceState({}, '', `${window.location.pathname}${query ? `?${query}` : ''}#/restore-handoff`);
      return;
    }
    const path = urlAfterAuthCode({
      pathname: window.location.pathname,
      search: window.location.search,
      hash: window.location.hash,
      next,
    });
    window.history.replaceState({}, '', path);
  } catch {
    finishConfirmedLanding();
  }
}
