import { HOME_CLIENT_ID, HOME_STORAGE_KEY, STATE_VERSION, emptyHomeState } from '../data/load';
import { clearSeenAccountHomes } from './homeNotice';
import { VENDOR_PASS_KEY } from './vendorPass';
import type { Tombstone } from './household';
import { isDurablePhotoSrc, persistableSrc } from './media';
import { ensurePhase4State } from './phase4State';
import { migrateAppointments } from './visit';
import { ensureHomeRepo } from './myHome';
import { normalizeHomeState } from './homeStateGuard';
import type { State } from './types';
import { isSigningOut } from './signOutFlag';

// TODO(NATIVE_APP_MIGRATION): LOCAL_CACHE_OPTIMIZATION — Home mode, meta, tombstones, and per-home State live in localStorage as the offline source of truth. Native app should keep this in a server-backed store with a durable local replica.
export const MODE_KEY = 'homebook.mode';
export const META_KEY = 'homebook.home.meta.v1';
export const PROVIDER_WAIT_KEY = 'homebook.providerWait.v1';
export const OWNER_WAIT_KEY = 'homebook.ownerWait.v1';
/** The last open home on each side, kept so a role switch can return to it without the network. */
export const SIDE_META_KEY = 'homebook.sideMeta.v1';

export type HouseholdMode = 'choose' | 'demo' | 'home';

export interface HomeMeta {
  key: string;
  homeId: string | null;
  name: string;
  address: string;
  phone: string;
  /** IANA zone returned by the home pull. */
  timezone?: string;
  profileUpdatedAt: string;
  tombstones: Tombstone[];
  /** Customer homes sync with the recovery key. Provider homes sync by membership. */
  role?: 'customer' | 'provider' | 'co_owner';
  /** False when this account was approved and does not hold the recovery key. */
  isOwner?: boolean;
  coOwner?: boolean;
  spId?: string | null;
  /** True when this signed-in account is viewing a role it does not yet hold on a home. */
  unattached?: boolean;
// TODO(NATIVE_APP_MIGRATION): LOCAL_CACHE_OPTIMIZATION — lastPullAt is a local heuristic used to keep unsynced cache rows. Native sync should use server revision tokens instead of a device clock.
  /** ISO time of the last successful pull for this home. Used to drop stale cache rows. */
  lastPullAt?: string;
}

export function membershipRole(meta: Pick<HomeMeta, 'role' | 'coOwner'> | null | undefined): 'customer' | 'provider' | 'co_owner' {
  if (meta?.role === 'provider') return 'provider';
  if (meta?.role === 'co_owner' || meta?.coOwner) return 'co_owner';
  return 'customer';
}

/** Per-home cache key so switching homes cannot leak providers or notes across addresses. */
export function homeStateStorageKey(meta: Pick<HomeMeta, 'homeId' | 'role' | 'coOwner'> | null | undefined = readMeta()): string {
  if (!meta?.homeId) return HOME_STORAGE_KEY;
  return `${HOME_STORAGE_KEY}:${meta.homeId}:${membershipRole(meta)}`;
}

export function usesMemberSync(meta: Pick<HomeMeta, 'key' | 'homeId' | 'role' | 'coOwner' | 'isOwner'> | null | undefined): boolean {
  if (!meta || meta.role === 'provider') return false;
  if (meta.role === 'co_owner' || meta.coOwner) return Boolean(meta.homeId);
  if (meta.isOwner === false) return Boolean(meta.homeId);
  return !meta.key && Boolean(meta.homeId);
}

export function metaCanOpen(meta: HomeMeta): boolean {
  if (meta.unattached && (meta.role === 'provider' || meta.role === 'customer' || !meta.role)) return true;
  if (meta.key) return true;
  if (meta.role === 'provider' && meta.homeId) return true;
  if (meta.role === 'co_owner' && meta.homeId) return true;
  return meta.role === 'customer' && meta.isOwner === false && Boolean(meta.homeId);
}

export function readMode(): HouseholdMode {
  try {
    const mode = localStorage.getItem(MODE_KEY);
    if (mode === 'demo') return 'demo';
    const meta = readMeta();
    if (mode === 'home' && meta && metaCanOpen(meta)) return 'home';
  } catch {
    /* private mode can throw */
  }
  return 'choose';
}

export function writeMode(mode: HouseholdMode) {
  if (isSigningOut()) return;
  if (mode === 'choose') localStorage.removeItem(MODE_KEY);
  else localStorage.setItem(MODE_KEY, mode);
}

export function readMeta(): HomeMeta | null {
  try {
    const raw = localStorage.getItem(META_KEY);
    return raw ? normalizeMeta(JSON.parse(raw) as HomeMeta) : null;
  } catch {
    return null;
  }
}

function normalizeMeta(parsed: HomeMeta | null | undefined): HomeMeta | null {
  if (!parsed || !Array.isArray(parsed.tombstones)) return null;
  if (typeof parsed.key !== 'string') parsed.key = '';
  if (parsed.unattached) {
    parsed.unattached = true;
    if (typeof parsed.phone !== 'string') parsed.phone = '';
    if (parsed.role === 'provider') {
      parsed.isOwner = false;
      parsed.homeId = parsed.homeId ?? null;
      parsed.spId = parsed.spId ?? null;
      return parsed;
    }
    parsed.role = 'customer';
    parsed.isOwner = true;
    parsed.homeId = null;
    parsed.spId = null;
    return parsed;
  }
  if (parsed.role === 'co_owner') {
    parsed.isOwner = false;
    parsed.coOwner = true;
  } else if (parsed.isOwner !== false) {
    parsed.isOwner = parsed.role === 'provider' ? false : true;
  }
  if (!parsed.key && parsed.role !== 'provider' && parsed.role !== 'co_owner' && parsed.isOwner !== false) return null;
  if (!parsed.key && (parsed.isOwner === false || parsed.role === 'co_owner') && !parsed.homeId) return null;
  if (typeof parsed.phone !== 'string') parsed.phone = '';
  if (parsed.role !== 'provider' && parsed.role !== 'co_owner') parsed.role = 'customer';
  return parsed;
}

export function writeMeta(meta: HomeMeta) {
  if (isSigningOut()) return;
  localStorage.setItem(META_KEY, JSON.stringify(meta));
}

type SavedSide = 'owner' | 'provider';

function readSideMetas(): Partial<Record<SavedSide, HomeMeta>> {
  try {
    const parsed = JSON.parse(localStorage.getItem(SIDE_META_KEY) ?? '{}') as Partial<Record<SavedSide, HomeMeta>>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

/** Keep the home that is about to close, including its recovery key and unsent deletes. */
export function rememberSideMeta(meta: HomeMeta | null = readMeta()): void {
  if (isSigningOut()) return;
  if (!meta || meta.unattached) return;
  const side: SavedSide = meta.role === 'provider' ? 'provider' : 'owner';
  try {
    localStorage.setItem(SIDE_META_KEY, JSON.stringify({ ...readSideMetas(), [side]: meta }));
  } catch {
    /* A full phone can refuse this write. The switch still works from the account's home list. */
  }
}

export function readSideMeta(side: SavedSide): HomeMeta | null {
  const meta = normalizeMeta(readSideMetas()[side]);
  if (!meta || meta.unattached || !metaCanOpen(meta)) return null;
  return (meta.role === 'provider' ? 'provider' : 'owner') === side ? meta : null;
}

/** Drop a home this account has lost, on one side or on both, so a switch cannot reopen it from this device. */
export function forgetSideMeta(homeId: string, sides: SavedSide[] = ['owner', 'provider']): void {
  if (isSigningOut()) return;
  const saved = readSideMetas();
  const lost = sides.filter((side) => saved[side]?.homeId === homeId);
  if (!lost.length) return;
  for (const side of lost) delete saved[side];
  localStorage.setItem(SIDE_META_KEY, JSON.stringify(saved));
}

export function clearHomeCache() {
  localStorage.removeItem(META_KEY);
  localStorage.removeItem(SIDE_META_KEY);
  localStorage.removeItem(HOME_STORAGE_KEY);
  localStorage.removeItem(PROVIDER_WAIT_KEY);
  localStorage.removeItem(OWNER_WAIT_KEY);
  localStorage.removeItem(MODE_KEY);
  localStorage.removeItem(VENDOR_PASS_KEY);
  if (typeof localStorage.key === 'function' && typeof localStorage.length === 'number') {
    const doomed: string[] = [];
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index);
      if (key && key.startsWith(`${HOME_STORAGE_KEY}:`)) doomed.push(key);
    }
    for (const key of doomed) localStorage.removeItem(key);
  }
}

export function writeHomeState(state: State, meta: Pick<HomeMeta, 'homeId' | 'role' | 'coOwner'> | null | undefined = readMeta()): void {
  if (isSigningOut()) return;
  const key = homeStateStorageKey(meta);
  const payload = meta?.homeId ? { ...state, cachedHomeId: meta.homeId } : state;
  localStorage.setItem(key, JSON.stringify(payload));
}

/** Sign-out removes the recovery key and the cached home from this device. */
export function clearDeviceHome() {
  clearHomeCache();
  clearSeenAccountHomes();
}

export function rememberTombstones(rows: Tombstone[]) {
  const meta = readMeta();
  if (!meta || !rows.length) return;
  const map = new Map(meta.tombstones.map((row) => [`${row.kind}:${row.id}`, row]));
  for (const row of rows) {
    const key = `${row.kind}:${row.id}`;
    const prev = map.get(key);
    if (!prev || Date.parse(row.updatedAt) >= Date.parse(prev.updatedAt)) map.set(key, row);
  }
  writeMeta({ ...meta, tombstones: [...map.values()] });
}

export function forgetTombstones(rows: Tombstone[]) {
  const meta = readMeta();
  if (!meta || !rows.length) return;
  const drop = new Set(rows.map((row) => `${row.kind}:${row.id}:${row.updatedAt}`));
  writeMeta({ ...meta, tombstones: meta.tombstones.filter((row) => !drop.has(`${row.kind}:${row.id}:${row.updatedAt}`)) });
}

export function emptyRoleWaitState(persona: 'customer' | 'provider'): State {
  return { ...emptyHomeState(), persona, activeSpId: '' };
}

export function loadRoleWaitState(key: string, persona: 'customer' | 'provider'): State {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return emptyRoleWaitState(persona);
    const parsed = JSON.parse(raw) as State;
    if (!parsed || parsed.version !== STATE_VERSION || !Array.isArray(parsed.items)) return emptyRoleWaitState(persona);
    return {
      ...emptyRoleWaitState(persona),
      ...parsed,
      persona,
      activeSpId: persona === 'provider' ? parsed.activeSpId || '' : '',
    };
  } catch {
    return emptyRoleWaitState(persona);
  }
}

export function homeStoreBoot(): { initial: State; storageKey: string } {
  const meta = readMeta();
  if (meta?.unattached && meta.role === 'provider') {
    return { initial: loadRoleWaitState(PROVIDER_WAIT_KEY, 'provider'), storageKey: PROVIDER_WAIT_KEY };
  }
  if (meta?.unattached) {
    return { initial: loadRoleWaitState(OWNER_WAIT_KEY, 'customer'), storageKey: OWNER_WAIT_KEY };
  }
  return { initial: loadHomeState(), storageKey: homeStateStorageKey(meta) };
}

// TODO(NATIVE_APP_MIGRATION): LOCAL_CACHE_OPTIMIZATION — Bootstraps the open home from the last localStorage snapshot before the next pull. Native app should hydrate from the server session cache, then reconcile.
export function loadHomeState(meta: HomeMeta | null = readMeta()): State {
  try {
    const namespaced = homeStateStorageKey(meta);
    const raw = localStorage.getItem(namespaced) ?? (namespaced !== HOME_STORAGE_KEY ? localStorage.getItem(HOME_STORAGE_KEY) : null);
    if (!raw) return ensureHomeRepo(emptyHomeState(), false);
    const parsed = JSON.parse(raw) as State & { cachedHomeId?: string };
    if (parsed.cachedHomeId && meta?.homeId && parsed.cachedHomeId !== meta.homeId) {
      return ensureHomeRepo(emptyHomeState(), false);
    }
    if (!parsed || parsed.version !== STATE_VERSION || !Array.isArray(parsed.items)) return ensureHomeRepo(emptyHomeState(), false);
    const safe = normalizeHomeState(parsed);
    if (meta?.role === 'provider') safe.persona = 'provider';
    else safe.persona = 'customer';
    const migrated = ensurePhase4State(migrateAppointments(safe, HOME_CLIENT_ID), false);
    return ensureHomeRepo({
      ...migrated,
      items: migrated.items.map((item) => ({
        ...item,
        images: (item.images ?? []).map((image) => ({
          ...image,
          src: persistableSrc(image.src) || (isDurablePhotoSrc(image.src) ? image.src : ''),
        })),
      })),
    }, false);
  } catch {
    return ensureHomeRepo(emptyHomeState(), false);
  }
}
