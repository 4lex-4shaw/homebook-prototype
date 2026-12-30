import { clearPendingProviderInviteIf, readPendingProviderInvite } from './pendingProviderInvite';
import { providerInviteSessionHasEnded } from './providerInviteSessionRemote';

const peekedTokens = new Set<string>();

/** Peek a saved QR token once per token per session. Skip when nothing is saved. */
export async function clearEndedSavedProviderInvite(): Promise<void> {
  const token = readPendingProviderInvite();
  if (!token || peekedTokens.has(token)) return;
  peekedTokens.add(token);
  const ended = await providerInviteSessionHasEnded(token).catch(() => false);
  if (ended) clearPendingProviderInviteIf(token);
}

export function resetPeekedProviderInvites(): void {
  peekedTokens.clear();
}
