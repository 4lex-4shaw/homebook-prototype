import { afterEach, describe, expect, it, vi } from 'vitest';
import { resetPkceExchange, settlePkceCode } from './pkceExchange';
import { completeAuthRedirect, DETECT_SESSION_IN_URL, supabase, urlAfterAuthCode } from './supabaseClient';

afterEach(() => {
  resetPkceExchange();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('single-flight PKCE exchange', () => {
  it('reads the session once and does not exchange again when detectSessionInUrl is on', async () => {
    const exchange = vi.fn(async () => ({ session: true, error: null }));
    let reads = 0;
    const readSession = vi.fn(async () => {
      reads += 1;
      await new Promise((resolve) => setTimeout(resolve, 10));
      return { session: true, error: null };
    });
    const input = {
      code: 'pkce-code',
      detectSessionInUrl: true,
      readSession,
      exchange,
    };
    const [first, second] = await Promise.all([settlePkceCode(input), settlePkceCode(input)]);
    expect(first.session).toBe(true);
    expect(second.session).toBe(true);
    expect(exchange).not.toHaveBeenCalled();
    expect(readSession).toHaveBeenCalledTimes(1);
    expect(reads).toBe(1);
  });

  it('keeps an invite hash and strips the auth code', () => {
    expect(urlAfterAuthCode({
      pathname: '/homebook-prototype/',
      search: '?code=pkce-code',
      hash: '#/invite/abc',
      next: null,
    })).toBe('/homebook-prototype/#/invite/abc');
  });

  it('strips the session an invite email adds after the invite', () => {
    expect(urlAfterAuthCode({
      pathname: '/homebook-prototype/',
      search: '',
      hash: '#/invite/abc#access_token=secret&refresh_token=secret&type=invite',
      next: null,
    })).toBe('/homebook-prototype/#/invite/abc');
  });

  it('does not post grant_type=pkce a second time from the auth bootstrap', async () => {
    expect(DETECT_SESSION_IN_URL).toBe(true);
    const exchange = vi.spyOn(supabase.auth, 'exchangeCodeForSession');
    vi.spyOn(supabase.auth, 'initialize').mockResolvedValue({ error: null });
    vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
      data: { session: { access_token: 'token' } },
      error: null,
    } as never);
    const replaceState = vi.fn();
    vi.stubGlobal('window', {
      location: {
        href: 'https://4lex-4shaw.github.io/homebook-prototype/?code=pkce-code#/invite/abc',
        search: '?code=pkce-code',
        hash: '#/invite/abc',
        pathname: '/homebook-prototype/',
      },
      history: { replaceState },
    });
    vi.stubGlobal('sessionStorage', {
      getItem: () => null,
      setItem: () => undefined,
      removeItem: () => undefined,
    });
    await completeAuthRedirect();
    await completeAuthRedirect();
    expect(exchange).not.toHaveBeenCalled();
    expect(replaceState).toHaveBeenCalled();
    const landed = String(replaceState.mock.calls.at(-1)?.[2] ?? '');
    expect(landed).toBe('/homebook-prototype/#/invite/abc');
    expect(landed).not.toContain('code=');
  });
});
