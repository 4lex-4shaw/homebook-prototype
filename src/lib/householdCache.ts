import { HOME_CLIENT_ID, HOME_STORAGE_KEY, STATE_VERSION, emptyHomeState } from '../data/load';
import { clearSeenAccountHomes } from './homeNotice';
import { VENDOR_PASS_KEY } from './vendorPass';
import type { Tombstone } from './household';
import { isDurablePhotoSrc, persistableSrc } from './media';
import { ensurePhase4State } from './phase4State';
import { migrateAppointments } from './visit';
import { ensureHomeRepo } from './myHome';
import type { State } from './types';

export const MODE_KEY = 'homebook.mode';
export const META_KEY = 'homebook.home.meta.v1';
export const PROVIDER_WAIT_KEY = 'homebook.providerWait.v1';
export const OWNER_WAIT_KEY = 'homebook.ownerWait.v1';

export type HouseholdMode = 'choose' | 'demo' | 'home';

export interface HomeMeta {
  key: string;
  homeId: string | null;
  name: string;
  address: string;
  phone: string;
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
  if (mode === 'choose') localStorage.removeItem(MODE_KEY);
  else localStorage.setItem(MODE_KEY, mode);
}

export function readMeta(): HomeMeta | null {
  try {
    const raw = localStorage.getItem(META_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as HomeMeta;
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
  } catch {
    return null;
  }
}

export function writeMeta(meta: HomeMeta) {
  localStorage.setItem(META_KEY, JSON.stringify(meta));
}

export function clearHomeCache() {
  localStorage.removeItem(META_KEY);
  localStorage.removeItem(HOME_STORAGE_KEY);
  localStorage.removeItem(PROVIDER_WAIT_KEY);
  localStorage.removeItem(OWNER_WAIT_KEY);
  localStorage.removeItem(MODE_KEY);
  localStorage.removeItem(VENDOR_PASS_KEY);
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
  return { initial: loadHomeState(), storageKey: HOME_STORAGE_KEY };
}

export function loadHomeState(): State {
  try {
    const raw = localStorage.getItem(HOME_STORAGE_KEY);
    if (!raw) return ensureHomeRepo(emptyHomeState(), false);
    const parsed = JSON.parse(raw) as State;
    if (!parsed || parsed.version !== STATE_VERSION || !Array.isArray(parsed.items)) return ensureHomeRepo(emptyHomeState(), false);
    if (parsed.persona !== 'provider') parsed.persona = 'customer';
    if (!Array.isArray(parsed.providers)) parsed.providers = [];
    if (!Array.isArray(parsed.visits)) parsed.visits = [];
    if (!Array.isArray(parsed.appointments)) parsed.appointments = [];
    if (!Array.isArray(parsed.messages)) parsed.messages = [];
    if (!Array.isArray(parsed.threads)) parsed.threads = [];
    if (!Array.isArray(parsed.notifications)) parsed.notifications = [];
    if (!Array.isArray(parsed.sentPackets)) parsed.sentPackets = [];
    if (!Array.isArray(parsed.dismissedOffers)) parsed.dismissedOffers = [];
    if (!Array.isArray(parsed.voiceNotes)) parsed.voiceNotes = [];
    if (!Array.isArray(parsed.kbProposals)) parsed.kbProposals = [];
    const migrated = ensurePhase4State(migrateAppointments(parsed, HOME_CLIENT_ID), false);
    return ensureHomeRepo({
      ...migrated,
      items: migrated.items.map((item) => ({
        ...item,
        images: item.images.map((image) => ({
          ...image,
          src: persistableSrc(image.src) || (isDurablePhotoSrc(image.src) ? image.src : ''),
        })),
      })),
    }, false);
  } catch {
    return ensureHomeRepo(emptyHomeState(), false);
  }
}
