import { clearPendingProviderInviteIf, readPendingProviderInvite } from './pendingProviderInvite';
import { peekProviderInviteCheck, type ProviderInvitePeekResult } from './providerInviteSessionRemote';

const inflight = new Map<string, Promise<ProviderInvitePeekResult>>();
const cached = new Map<string, ProviderInvitePeekResult>();
const retryAfter = new Map<string, number>();
const retryDelay = new Map<string, number>();

function freshResult(result: ProviderInvitePeekResult, now = Date.now()): ProviderInvitePeekResult {
  if (result.valid && result.expiresAt != null && now >= result.expiresAt) {
    return { ...result, valid: false, ended: true };
  }
  return result;
}

function noteNetworkFailure(token: string): void {
  const delay = retryDelay.get(token) ?? 1000;
  retryDelay.set(token, Math.min(delay * 2, 60_000));
  retryAfter.set(token, Date.now() + delay);
}

/** Peek a saved QR token, sharing one in-flight request per token. */
export async function peekSavedProviderInvite(token = readPendingProviderInvite()): Promise<ProviderInvitePeekResult | null> {
  const next = token.trim().toLowerCase();
  if (!next) return null;

  const cachedResult = cached.get(next);
  if (cachedResult) return freshResult(cachedResult);

  const pending = inflight.get(next);
  if (pending) return freshResult(await pending);

  const waitUntil = retryAfter.get(next) ?? 0;
  if (Date.now() < waitUntil) {
    return {
      token: next,
      valid: false,
      ended: false,
      expiresAt: null,
      checkedAt: Date.now(),
      networkError: true,
    };
  }

  const request = peekProviderInviteCheck(next).then((result) => {
    if (result.networkError) {
      noteNetworkFailure(next);
      return result;
    }
    retryAfter.delete(next);
    retryDelay.delete(next);
    const stored = freshResult(result);
    cached.set(next, stored);
    return stored;
  }).finally(() => {
    inflight.delete(next);
  });
  inflight.set(next, request);
  return freshResult(await request);
}

/** Clear a saved QR token only after a confirmed ended result for that same token. */
export async function clearEndedSavedProviderInvite(): Promise<ProviderInvitePeekResult | null> {
  const token = readPendingProviderInvite();
  if (!token) return null;
  const result = await peekSavedProviderInvite(token);
  if (result?.ended) clearPendingProviderInviteIf(token);
  return result;
}

export function resetPeekedProviderInvites(): void {
  inflight.clear();
  cached.clear();
  retryAfter.clear();
  retryDelay.clear();
}
