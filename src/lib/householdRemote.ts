import { profileForPush } from './customerPhone';
import { friendlyHomeError, type HomeProfile, type RemoteRecord } from './household';
import { supabase } from './supabaseClient';

export interface HomePull {
  home: HomeProfile;
  records: RemoteRecord[];
}

export class HomeRequestError extends Error {
  readonly serverMessage: string;

  constructor(serverMessage: string) {
    super(friendlyHomeError(serverMessage));
    this.name = 'HomeRequestError';
    this.serverMessage = serverMessage;
  }
}

function unwrap<T>(data: T | null, error: { message: string } | null, allowMissing = false): T | null {
  if (error) {
    if (allowMissing && /home not found/i.test(error.message)) return null;
    throw new HomeRequestError(error.message);
  }
  return data;
}

export async function homeCreate(key: string, name: string, address: string): Promise<HomeProfile> {
  const { data, error } = await supabase.rpc('home_create', { p_key: key, p_name: name, p_address: address });
  const row = unwrap(data as HomeProfile | null, error);
  if (!row?.id) throw new Error(friendlyHomeError('empty'));
  return row;
}

export async function homePull(key: string): Promise<HomePull> {
  const { data, error } = await supabase.rpc('home_pull', { p_key: key });
  const row = unwrap(data as HomePull | null, error);
  if (!row?.home?.id || !Array.isArray(row.records)) throw new Error(friendlyHomeError('empty'));
  return row;
}

export function refusedPushIds(data: unknown): string[] {
  if (!data || typeof data !== 'object') return [];
  const refused = (data as { refused?: unknown }).refused;
  if (!Array.isArray(refused)) return [];
  return refused.filter((id): id is string => typeof id === 'string' && id.length > 0);
}

export async function homePush(
  key: string,
  records: RemoteRecord[],
  profile: { name: string; address: string; phone?: string; updated_at: string } | null,
): Promise<string[]> {
  const { data, error } = await supabase.rpc('home_push', {
    p_key: key,
    p_records: records,
    p_profile: profile ? profileForPush(profile) : null,
  });
  unwrap(true, error);
  return refusedPushIds(data);
}

export async function homeDelete(key: string): Promise<void> {
  const { error } = await supabase.rpc('home_delete', { p_key: key });
  unwrap(true, error, true);
}

export async function homeDeleteById(homeId: string): Promise<void> {
  const { error } = await supabase.rpc('home_delete_by_id', { p_home_id: homeId });
  unwrap(true, error, true);
}

export async function memberPull(homeId: string): Promise<HomePull> {
  const { data, error } = await supabase.rpc('member_pull', { p_home_id: homeId });
  const row = unwrap(data as HomePull | null, error);
  if (!row?.home?.id || !Array.isArray(row.records)) throw new Error(friendlyHomeError('empty'));
  return row;
}

export async function memberPush(
  homeId: string,
  records: RemoteRecord[],
  profile: { name: string; address: string; phone?: string; updated_at: string } | null,
): Promise<string[]> {
  const { data, error } = await supabase.rpc('member_push', {
    p_home_id: homeId,
    p_records: records,
    p_profile: profile ? profileForPush(profile) : null,
  });
  unwrap(true, error);
  return refusedPushIds(data);
}

export async function providerPull(homeId: string): Promise<HomePull> {
  const { data, error } = await supabase.rpc('provider_pull', { p_home_id: homeId });
  const row = unwrap(data as HomePull | null, error);
  if (!row?.home?.id || !Array.isArray(row.records)) throw new Error(friendlyHomeError('empty'));
  return row;
}

export interface VaultPullRow {
  id: string;
  kind: string;
  label: string;
  ciphertext: string;
}

export async function vaultPull(homeId: string): Promise<VaultPullRow[]> {
  const { data, error } = await supabase.rpc('vault_pull', { p_home_id: homeId });
  const rows = unwrap(data as VaultPullRow[] | null, error);
  return Array.isArray(rows) ? rows : [];
}
