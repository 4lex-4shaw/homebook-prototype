import { createClient } from '@supabase/supabase-js';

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
    const hash = next === 'reset' ? '#/reset-password' : next === 'invite' ? '#/?next=invite' : '#/';
    const path = `${window.location.pathname}${window.location.search.replace(/([?&])code=[^&]*&?/, '$1').replace(/[?&]$/, '')}${hash}`;
    window.history.replaceState({}, '', path);
  } catch {
    /* The email link can confirm the account even when this page cannot finish the session. */
  }
}
