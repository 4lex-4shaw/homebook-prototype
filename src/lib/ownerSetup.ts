import { myOwnerSetupPending } from './inviteRemote';

let pendingOwnerSetup = false;

export function ownerSetupHeld(): boolean {
  return pendingOwnerSetup;
}

export function rememberOwnerSetupPending(pending: boolean): void {
  pendingOwnerSetup = pending;
}

export async function refreshOwnerSetupPending(): Promise<boolean> {
  const pending = await myOwnerSetupPending().catch(() => pendingOwnerSetup);
  pendingOwnerSetup = pending;
  return pending;
}

export function shouldRouteToOwnerHomeCreation(input: {
  pending: boolean;
  mode: string;
  demo?: boolean;
}): boolean {
  return Boolean(input.pending) && !input.demo && input.mode !== 'demo';
}
