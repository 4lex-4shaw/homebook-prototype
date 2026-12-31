import { isSigningOut } from './signOutFlag';

const MINE = 'homebook.myFeedback.v1';
const THANKED = 'homebook.thankedFeedback.v1';

export interface ShippedTicket {
  id: string;
  pr?: string;
}

function readList(key: string): string[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) || '[]') as unknown;
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

export function rememberFeedback(id: string) {
  if (isSigningOut()) return;
  const ids = readList(MINE);
  if (ids.includes(id)) return;
  localStorage.setItem(MINE, JSON.stringify([...ids, id]));
}

export function thanksFor(mine: string[], shipped: ShippedTicket[], already: string[]): ShippedTicket[] {
  const seen = new Set(already);
  const owned = new Set(mine);
  return shipped.filter((item) => owned.has(item.id) && !seen.has(item.id));
}

export function markThanked(ids: string[]) {
  if (isSigningOut()) return;
  const current = new Set(readList(THANKED));
  for (const id of ids) current.add(id);
  localStorage.setItem(THANKED, JSON.stringify([...current]));
}

export async function thanksDue(baseUrl: string): Promise<ShippedTicket[]> {
  const mine = readList(MINE);
  if (!mine.length) return [];
  const response = await fetch(`${baseUrl}shipped-tickets.json`, { cache: 'no-store' });
  if (!response.ok) return [];
  const shipped = (await response.json()) as ShippedTicket[];
  if (!Array.isArray(shipped)) return [];
  return thanksFor(mine, shipped, readList(THANKED));
}
