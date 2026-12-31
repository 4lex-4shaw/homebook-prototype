let signingOut = false;
let abort: AbortController | null = typeof AbortController === 'undefined' ? null : new AbortController();
let fetchGuardInstalled = false;

export function isSigningOut(): boolean {
  return signingOut;
}

export function signOutAbortSignal(): AbortSignal | undefined {
  return abort?.signal;
}

export function beginSignOut(): void {
  signingOut = true;
  abort?.abort();
  abort = typeof AbortController === 'undefined' ? null : new AbortController();
  installSignOutFetchGuard();
}

export function cancelSignOut(): void {
  signingOut = false;
  abort = typeof AbortController === 'undefined' ? null : new AbortController();
}

export function resetSignOutFlagForTests(): void {
  cancelSignOut();
}

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

function isLogoutRequest(input: RequestInfo | URL): boolean {
  return requestUrl(input).includes('/auth/v1/logout');
}

function isTokenRefreshRequest(input: RequestInfo | URL): boolean {
  return requestUrl(input).includes('/auth/v1/token');
}

function isAccountRequest(input: RequestInfo | URL): boolean {
  const url = requestUrl(input);
  return url.includes('/auth/v1/')
    || url.includes('/rest/v1/')
    || url.includes('/rpc/')
    || url.includes('/functions/v1/')
    || url.includes('/storage/v1/')
    || url.includes('supabase.co');
}

export function installSignOutFetchGuard(): void {
  if (fetchGuardInstalled || typeof window === 'undefined' || typeof window.fetch !== 'function') return;
  fetchGuardInstalled = true;
  const original = window.fetch.bind(window);
  window.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    const allowedDuringSignOut = isLogoutRequest(input) || isTokenRefreshRequest(input);
    if (signingOut && isAccountRequest(input) && !allowedDuringSignOut) {
      return Promise.reject(new DOMException('The session is signing out.', 'AbortError'));
    }
    const signal = abort?.signal;
    if (!signal || !isAccountRequest(input) || allowedDuringSignOut) return original(input, init);
    if (init?.signal) return original(input, init);
    return original(input, { ...init, signal });
  }) as typeof window.fetch;
}

if (typeof window !== 'undefined') installSignOutFetchGuard();
