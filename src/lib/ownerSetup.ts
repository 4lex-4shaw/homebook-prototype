import { myOwnerSetupPending } from './inviteRemote';

let pendingOwnerSetup = false;
let nextSequenceDelayMs = 2000;
const pendingListeners = new Set<(pending: boolean) => void>();

export function ownerSetupHeld(): boolean {
  return pendingOwnerSetup;
}

export function rememberOwnerSetupPending(pending: boolean): void {
  pendingOwnerSetup = pending;
  for (const listener of pendingListeners) listener(pending);
}

export function subscribeOwnerSetupPending(listener: (pending: boolean) => void): () => void {
  pendingListeners.add(listener);
  return () => {
    pendingListeners.delete(listener);
  };
}

function routeSegments(pathname: string): string[] {
  return pathname.split('?')[0]?.split('#')[0]?.split('/').filter(Boolean) ?? [];
}

/** Match whole route segments so /invite does not exempt /invite-person. */
export function ownerSetupPathExempt(pathname: string): boolean {
  const parts = routeSegments(pathname.trim() || '/');
  const root = parts[0] ?? '';
  if (root === 'invite') return parts.length === 1 || parts.length === 2;
  if (root === 'provider-invite') return parts.length === 1 || parts.length === 2;
  if (root === 'i') return parts.length === 2;
  if (root === 'yes' || root === 'recover') return parts.length === 2;
  return parts.length === 1 && (
    root === 'scan'
    || root === 'reset-password'
    || root === 'set-password'
    || root === 'restore-handoff'
    || root === 'privacy'
    || root === 'terms'
  );
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

export function ownerSetupRetryDelayMs(): number {
  return nextSequenceDelayMs;
}

export function noteOwnerSetupRetryFailure(): number {
  const delay = nextSequenceDelayMs;
  nextSequenceDelayMs = Math.min(nextSequenceDelayMs * 2, 60_000);
  return delay;
}

export function resetOwnerSetupRetryDelay(): void {
  nextSequenceDelayMs = 2000;
}

/** Retry a failed pending-setup read. A failure must not be treated as "not pending". */
export async function refreshOwnerSetupPending(options: { attempts?: number; baseDelayMs?: number } = {}): Promise<boolean> {
  const attempts = options.attempts ?? 5;
  const baseDelayMs = options.baseDelayMs ?? 200;
  let lastError: unknown;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      const pending = await myOwnerSetupPending();
      rememberOwnerSetupPending(pending);
      resetOwnerSetupRetryDelay();
      return pending;
    } catch (caught) {
      lastError = caught;
      if (attempt < attempts - 1) await wait(baseDelayMs * (2 ** attempt));
    }
  }
  if (pendingOwnerSetup) return true;
  throw lastError instanceof Error ? lastError : new Error('Could not check owner setup.');
}

export function shouldHoldOwnerSetup(input: {
  pending: boolean;
  mode: string;
  demo?: boolean;
}): boolean {
  return Boolean(input.pending) && !input.demo && input.mode !== 'demo';
}

export function shouldRouteToOwnerHomeCreation(input: {
  pending: boolean;
  mode: string;
  demo?: boolean;
  pathname?: string;
}): boolean {
  if (!shouldHoldOwnerSetup(input)) return false;
  if (input.pathname && ownerSetupPathExempt(input.pathname)) return false;
  return true;
}
