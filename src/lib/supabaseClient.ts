import { createClient } from '@supabase/supabase-js';
import { authReturnUrl } from './honest';

function requiredEnv(name: 'VITE_SUPABASE_URL' | 'VITE_SUPABASE_PUBLISHABLE_KEY'): string {
  const value = import.meta.env[name];
  if (!value) throw new Error(`Missing ${name}. Homebook will not start without it.`);
  return value;
}

const url = requiredEnv('VITE_SUPABASE_URL');
const key = requiredEnv('VITE_SUPABASE_PUBLISHABLE_KEY');

export const AUTH_REDIRECT = 'https://4lex-4shaw.github.io/homebook-prototype/';

export const supabase = createClient(url, key, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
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

/** Pull a confirmation link's session in before the hash router rewrites the URL. */
export async function completeAuthRedirect(): Promise<void> {
  const search = new URLSearchParams(window.location.search);
  const code = search.get('code');
  const hash = window.location.hash.replace(/^#/, '');
  const hashParams = new URLSearchParams(hash.includes('access_token=') ? hash.replace(/^\//, '') : '');
  const accessToken = hashParams.get('access_token');
  const refreshToken = hashParams.get('refresh_token');
  try {
    if (code) await supabase.auth.exchangeCodeForSession(code);
    else if (accessToken && refreshToken) await supabase.auth.setSession({ access_token: accessToken, refresh_token: refreshToken });
    else return;
    const next = new URLSearchParams(window.location.search).get('next');
    const path = authReturnUrl({ pathname: window.location.pathname, search: window.location.search, next });
    window.history.replaceState({}, '', path);
  } catch {
    if (!code && !(accessToken && refreshToken)) return;
    rememberEmailConfirmed();
    const url = new URL(window.location.href);
    url.searchParams.delete('code');
    const hashPath = url.hash.split('?')[0] || '#/';
    window.history.replaceState({}, '', `${url.pathname}${url.search}${hashPath}`);
  }
}
