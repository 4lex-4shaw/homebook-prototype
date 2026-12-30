import { myOwnerSetupPending } from './inviteRemote';

let pendingOwnerSetup = false;

const EXEMPT_PREFIXES = [
  '/invite',
  '/provider-invite',
  '/i/',
  '/scan',
  '/yes',
  '/reset-password',
  '/set-password',
  '/recover',
  '/restore-handoff',
];

export function ownerSetupHeld(): boolean {
  return pendingOwnerSetup;
}

export function rememberOwnerSetupPending(pending: boolean): void {
  pendingOwnerSetup = pending;
}

export function ownerSetupPathExempt(pathname: string): boolean {
  const path = pathname.trim() || '/';
  return EXEMPT_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`) || path.startsWith(prefix));
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/** Retry a failed pending-setup read. A failure must not be treated as "not pending". */
export async function refreshOwnerSetupPending(options: { attempts?: number; baseDelayMs?: number } = {}): Promise<boolean> {
  const attempts = options.attempts ?? 5;
  const baseDelayMs = options.baseDelayMs ?? 200;
  let lastError: unknown;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      const pending = await myOwnerSetupPending();
      pendingOwnerSetup = pending;
      return pending;
    } catch (caught) {
      lastError = caught;
      if (attempt < attempts - 1) await wait(baseDelayMs * (2 ** attempt));
    }
  }
  if (pendingOwnerSetup) return true;
  throw lastError instanceof Error ? lastError : new Error('Could not check owner setup.');
}

export function shouldRouteToOwnerHomeCreation(input: {
  pending: boolean;
  mode: string;
  demo?: boolean;
  pathname?: string;
}): boolean {
  if (!input.pending || input.demo || input.mode === 'demo') return false;
  if (input.pathname && ownerSetupPathExempt(input.pathname)) return false;
  return true;
}
