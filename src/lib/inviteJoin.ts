export const CLAIMED_INVITES_KEY = 'homebook.claimedInvites.v1';
const CLAIMED_LIMIT = 20;

type ReadStorage = Pick<Storage, 'getItem'>;
type WriteStorage = Pick<Storage, 'getItem' | 'setItem'>;

interface ClaimedInvite {
  token: string;
  homeId: string;
}

function readClaimed(storage: ReadStorage): ClaimedInvite[] {
  try {
    const parsed = JSON.parse(storage.getItem(CLAIMED_INVITES_KEY) ?? '[]') as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((row): row is ClaimedInvite => Boolean(row)
      && typeof (row as ClaimedInvite).token === 'string'
      && typeof (row as ClaimedInvite).homeId === 'string');
  } catch {
    return [];
  }
}

function writeClaimed(rows: ClaimedInvite[], storage: WriteStorage): void {
  try {
    storage.setItem(CLAIMED_INVITES_KEY, JSON.stringify(rows.slice(0, CLAIMED_LIMIT)));
  } catch {
    /* Private mode can refuse storage. The invite is looked up again next time. */
  }
}

/** The home this browser or Home Screen app already joined with the invite, or an empty string. */
export function claimedInviteHome(token: string, storage: ReadStorage = localStorage): string {
  if (!token) return '';
  return readClaimed(storage).find((row) => row.token === token)?.homeId ?? '';
}

export function rememberClaimedInvite(token: string, homeId: string, storage: WriteStorage = localStorage): void {
  if (!token || !homeId) return;
  writeClaimed([{ token, homeId }, ...readClaimed(storage).filter((row) => row.token !== token)], storage);
}

export function forgetClaimedInvite(token: string, storage: WriteStorage = localStorage): void {
  writeClaimed(readClaimed(storage).filter((row) => row.token !== token), storage);
}

const joining = new Map<string, Promise<void>>();
let joinedToken = '';

/**
 * Opening a home remounts every route, including the invite page that asked for it.
 * This state outlives the page, so the new copy sees the finished join instead of starting another.
 */
export function joinInviteOnce(token: string, join: () => Promise<void>): Promise<void> {
  const running = joining.get(token);
  if (running) return running;
  const started = join().finally(() => joining.delete(token));
  joining.set(token, started);
  return started;
}

export function markInviteJoined(token: string): void {
  joinedToken = token;
}

/** True only for a join made since this page loaded. */
export function inviteJustJoined(token: string): boolean {
  return Boolean(token) && joinedToken === token;
}
