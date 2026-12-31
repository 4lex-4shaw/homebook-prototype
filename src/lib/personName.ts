import { readMeta, readMode } from './householdCache';
import { isSigningOut } from './signOutFlag';
import { supabase } from './supabaseClient';

export function isPrimaryOwnerAccount(): boolean {
  const meta = readMeta();
  if (!meta || meta.role === 'provider' || meta.role === 'co_owner' || meta.coOwner) return false;
  return Boolean(meta.key) || meta.isOwner === true || meta.role === 'customer';
}

const KEY = 'homebook.personName.v1';
let cachedUserId = '';
let loaded = false;

function storageKey(userId: string, homeId: string): string {
  return `${KEY}:${userId}:${homeId}`;
}

async function currentUserId(): Promise<string> {
  const { data } = await supabase.auth.getSession();
  const next = data.session?.user.id ?? '';
  if (next !== cachedUserId) {
    cachedUserId = next;
    loaded = false;
  }
  return cachedUserId;
}

export function clearPersonNameCache(): void {
  cachedUserId = '';
  loaded = false;
}

if (typeof window !== 'undefined') {
  supabase.auth.onAuthStateChange((_event, session) => {
    const next = session?.user.id ?? '';
    if (next !== cachedUserId) {
      cachedUserId = next;
      loaded = false;
    }
  });
}

export function personNameLoaded(): boolean {
  return loaded;
}

export function personNameNow(): string {
  const homeId = readMeta()?.homeId;
  if (!homeId || !cachedUserId || typeof localStorage === 'undefined') return '';
  return localStorage.getItem(storageKey(cachedUserId, homeId))?.trim() || '';
}

export function rememberPersonName(name: string): void {
  if (isSigningOut()) return;
  const homeId = readMeta()?.homeId;
  if (!homeId || !cachedUserId || typeof localStorage === 'undefined') return;
  const clean = name.trim();
  if (clean) localStorage.setItem(storageKey(cachedUserId, homeId), clean);
  else localStorage.removeItem(storageKey(cachedUserId, homeId));
}

export async function loadPersonName(): Promise<string> {
  if (readMode() !== 'home') return personNameNow();
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const homeId = readMeta()?.homeId;
    const userId = await currentUserId();
    if (homeId && userId) {
      const { data, error } = await supabase.rpc('my_person_name', { p_home_id: homeId });
      if (!error) {
        const name = typeof data === 'string' ? data.trim() : '';
        rememberPersonName(name);
        loaded = true;
        return name;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return personNameNow();
}

export async function savePersonName(name: string): Promise<string> {
  const clean = name.replace(/\s+/g, ' ').trim();
  if (clean.length < 2) throw new Error('Add your name.');
  if (clean.length > 80) throw new Error('Use a shorter name.');
  const homeId = readMeta()?.homeId;
  if (readMode() === 'home' && homeId) {
    await currentUserId();
    const { error } = await supabase.rpc('save_my_person_name', { p_home_id: homeId, p_name: clean });
    if (error) throw new Error(error.message);
  }
  rememberPersonName(clean);
  loaded = true;
  return clean;
}

export function isPhoneBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
}
