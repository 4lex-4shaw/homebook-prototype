export interface PkceAttempt {
  session: boolean;
  error: { message?: string; code?: string } | null;
}

let inflight: { code: string; promise: Promise<PkceAttempt> } | null = null;

export function pkceExchangeInFlight(): boolean {
  return Boolean(inflight);
}

export function resetPkceExchange(): void {
  inflight = null;
}

/**
 * One settlement per auth code.
 * With detectSessionInUrl, supabase-js already posts grant_type=pkce during
 * client startup. A second exchangeCodeForSession sends an empty verifier and
 * returns HTTP 400.
 */
export function settlePkceCode(input: {
  code: string;
  detectSessionInUrl: boolean;
  readSession: () => Promise<PkceAttempt>;
  exchange: (code: string) => Promise<PkceAttempt>;
}): Promise<PkceAttempt> {
  if (inflight?.code === input.code) return inflight.promise;
  const run = input.detectSessionInUrl ? input.readSession() : input.exchange(input.code);
  const promise = run.catch((caught: unknown) => ({
    session: false,
    error: { message: caught instanceof Error ? caught.message : 'exchange failed' },
  }));
  inflight = { code: input.code, promise };
  return promise;
}
