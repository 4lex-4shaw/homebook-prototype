import { readMeta, readMode } from './householdCache';
import { supabase } from './supabaseClient';

export function isPrimaryOwnerAccount(): boolean {
  const meta = readMeta();
  if (!meta || meta.role === 'provider' || meta.role === 'co_owner' || meta.coOwner) return false;
  return Boolean(meta.key) || meta.isOwner === true || meta.role === 'customer';
}

const KEY = 'homebook.personName.v1';
let cached = '';

function storageKey(homeId: string): string {
  return `${KEY}:${homeId}`;
}

export function personNameNow(): string {
  if (cached) return cached;
  const homeId = readMeta()?.homeId;
  if (!homeId || typeof localStorage === 'undefined') return '';
  cached = localStorage.getItem(storageKey(homeId))?.trim() || '';
  return cached;
}

export function rememberPersonName(name: string): void {
  cached = name.trim();
  const homeId = readMeta()?.homeId;
  if (!homeId || typeof localStorage === 'undefined') return;
  if (cached) localStorage.setItem(storageKey(homeId), cached);
  else localStorage.removeItem(storageKey(homeId));
}

export async function loadPersonName(): Promise<string> {
  if (readMode() !== 'home') return personNameNow();
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const homeId = readMeta()?.homeId;
    if (homeId) {
      const { data, error } = await supabase.rpc('my_person_name', { p_home_id: homeId });
      if (!error) {
        const name = typeof data === 'string' ? data.trim() : '';
        rememberPersonName(name);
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
    const { error } = await supabase.rpc('save_my_person_name', { p_home_id: homeId, p_name: clean });
    if (error) throw new Error(error.message);
    await supabase.auth.updateUser({ data: { full_name: clean, name: clean, display_name: clean } });
  }
  rememberPersonName(clean);
  return clean;
}

export function isPhoneBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
}
