export const HELD_AUTH_CODE_KEY = 'homebook.heldAuthCode';
export const RESTORE_TICKET_PREFIX = 'hb1.';
export const NATIVE_RESTORE_SCHEME = 'homebook';

export interface HeldAuthCode {
  code: string;
  next: string | null;
}

export type RestoreTicket =
  | { kind: 'pkce'; code: string; next: string | null }
  | { kind: 'session'; access_token: string; refresh_token: string; next: string | null };

// TODO(NATIVE_APP_MIGRATION): LOCAL_CACHE_OPTIMIZATION — Holds auth codes in sessionStorage/localStorage across browser handoff. Native app should complete auth in-process without a storage ticket.
export function authStorageKey(supabaseUrl: string): string {
  return `sb-${new URL(supabaseUrl).hostname.split('.')[0]}-auth-token`;
}

export function readHeldAuthCode(): HeldAuthCode | null {
  try {
    const raw = sessionStorage.getItem(HELD_AUTH_CODE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<HeldAuthCode>;
    if (!parsed.code) return null;
    return { code: parsed.code, next: parsed.next ?? null };
  } catch {
    return null;
  }
}

export function clearHeldAuthCode(): void {
  try {
    sessionStorage.removeItem(HELD_AUTH_CODE_KEY);
  } catch {
    /* Ignore storage failures. */
  }
}

/**
 * Hold the email code before supabase-js starts. A leftover verifier from an
 * earlier sign-in must not be allowed to spend the exchange attempt in this
 * browser. The code stays unused when the verifier does not match.
 */
export function holdAuthCodeWithoutVerifier(input: {
  href: string;
  supabaseUrl: string;
  storage: Pick<Storage, 'getItem'>;
  session: Pick<Storage, 'setItem'>;
  replaceUrl: (next: string) => void;
}): HeldAuthCode | null {
  const url = new URL(input.href);
  const code = url.searchParams.get('code');
  if (!code) return null;
  const held = { code, next: url.searchParams.get('next') };
  try {
    input.session.setItem(HELD_AUTH_CODE_KEY, JSON.stringify(held));
  } catch {
    /* The handoff screen can still use the in-memory result. */
  }
  url.searchParams.delete('code');
  input.replaceUrl(`${url.pathname}${url.search}${url.hash}`);
  return held;
}

function toBase64Url(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let binary = '';
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(value: string): string {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (value.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

export function encodeRestoreTicket(ticket: RestoreTicket): string {
  return `${RESTORE_TICKET_PREFIX}${toBase64Url(JSON.stringify(ticket))}`;
}

export function decodeRestoreTicket(raw: string): RestoreTicket | null {
  const text = raw.trim();
  if (!text.startsWith(RESTORE_TICKET_PREFIX)) return null;
  try {
    const parsed = JSON.parse(fromBase64Url(text.slice(RESTORE_TICKET_PREFIX.length))) as Partial<RestoreTicket>;
    if (parsed.kind === 'pkce' && typeof parsed.code === 'string' && parsed.code) {
      return { kind: 'pkce', code: parsed.code, next: parsed.next ?? null };
    }
    if (
      parsed.kind === 'session'
      && typeof parsed.access_token === 'string'
      && typeof parsed.refresh_token === 'string'
      && parsed.access_token
      && parsed.refresh_token
    ) {
      return {
        kind: 'session',
        access_token: parsed.access_token,
        refresh_token: parsed.refresh_token,
        next: parsed.next ?? null,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function nativeRestoreUrl(ticket: string, next: string | null): string {
  const params = new URLSearchParams({ ticket });
  if (next) params.set('next', next);
  return `${NATIVE_RESTORE_SCHEME}://restore?${params.toString()}`;
}

export function ticketFromNativeUrl(raw: string): { ticket: string; next: string | null } | null {
  try {
    const url = new URL(raw);
    if (url.protocol !== `${NATIVE_RESTORE_SCHEME}:`) return null;
    const ticket = url.searchParams.get('ticket')?.trim() ?? '';
    if (!ticket) return null;
    return { ticket, next: url.searchParams.get('next') };
  } catch {
    return null;
  }
}
