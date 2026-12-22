import { createClient } from '@supabase/supabase-js';
import { authReturnUrl } from './honest';
import { inviteTokenFromHash, readPendingInvite } from './pendingInvite';
import { settlePkceCode } from './pkceExchange';

function requiredEnv(name: 'VITE_SUPABASE_URL' | 'VITE_SUPABASE_PUBLISHABLE_KEY'): string {
  const value = import.meta.env[name];
  if (!value) throw new Error(`Missing ${name}. Homebook will not start without it.`);
  return value;
}

const url = requiredEnv('VITE_SUPABASE_URL');
const key = requiredEnv('VITE_SUPABASE_PUBLISHABLE_KEY');

export const SUPABASE_URL = url;
export const SUPABASE_PUBLISHABLE_KEY = key;

export const AUTH_REDIRECT = 'https://4lex-4shaw.github.io/homebook-prototype/';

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

/** The confirmation link can succeed in a browser that does not hold the PKCE verifier. */
export function takeEmailConfirmedNotice(): boolean {
  try {
    const value = sessionStorage.getItem(EMAIL_CONFIRMED_KEY);
    sessionStorage.removeItem(EMAIL_CONFIRMED_KEY);
    return value === '1';
  } catch {
    return false;
  }
}

function rememberEmailConfirmed(): void {
  try {
    sessionStorage.setItem(EMAIL_CONFIRMED_KEY, '1');
  } catch {
    /* Private mode can refuse storage. The sign-in screen still loads. */
  }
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
  const hashPath = url.hash.split('?')[0] || '#/';
  window.history.replaceState({}, '', `${url.pathname}${url.search}${hashPath}`);
}

/** Keep a hash route such as #/invite/<token>. Reset links still go to the reset screen. */
export function urlAfterAuthCode(input: { pathname: string; search: string; hash: string; next: string | null }): string {
  const hash = input.hash.split('?')[0] || '';
  if (hash.startsWith('#/') && hash.length > 2 && input.next !== 'reset') {
    const params = new URLSearchParams(input.search.startsWith('?') ? input.search.slice(1) : input.search);
    params.delete('code');
    const query = params.toString();
    return `${input.pathname}${query ? `?${query}` : ''}${hash}`;
  }
  const pending = inviteTokenFromHash(input.hash) || readPendingInvite();
  if (pending && input.next !== 'reset') {
    const params = new URLSearchParams(input.search.startsWith('?') ? input.search.slice(1) : input.search);
    params.delete('code');
    params.delete('next');
    const query = params.toString();
    return `${input.pathname}${query ? `?${query}` : ''}#/invite/${pending}`;
  }
  return authReturnUrl({ pathname: input.pathname, search: input.search, next: input.next });
}

function finishConfirmedLanding(): void {
  rememberEmailConfirmed();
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

/** Pull a confirmation link's session in before the hash router rewrites the URL. */
export async function completeAuthRedirect(): Promise<void> {
  const search = new URLSearchParams(window.location.search);
  const code = search.get('code');
  const next = search.get('next');
  const hash = window.location.hash.replace(/^#/, '');
  const tokenSource = hash.includes('#access_token=')
    ? hash.slice(hash.indexOf('#access_token=') + 1)
    : hash.includes('access_token=')
      ? hash.replace(/^\//, '')
      : '';
  const hashParams = new URLSearchParams(tokenSource);
  const accessToken = hashParams.get('access_token');
  const refreshToken = hashParams.get('refresh_token');
  if (!code && !(accessToken && refreshToken)) return;
  try {
    if (code) {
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
        clearAuthCode();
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
