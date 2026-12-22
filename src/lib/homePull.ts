import { readMeta } from './householdCache';
import { homePull, memberPull, providerPull } from './householdRemote';
import type { RemoteRecord } from './household';

/** Latest household rows from the server, or null when this phone cannot pull. */
export async function pullLatestHomeRecords(): Promise<RemoteRecord[] | null> {
  const meta = readMeta();
  if (!meta) return null;
  try {
    if (meta.key) return (await homePull(meta.key)).records;
    if (meta.homeId && meta.role === 'provider') return (await providerPull(meta.homeId)).records;
    if (meta.homeId) return (await memberPull(meta.homeId)).records;
  } catch {
    return null;
  }
  return null;
}
