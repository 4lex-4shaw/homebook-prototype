import { readMeta, readMode } from './householdCache';
import {
  busySlotsFromUnknown,
  homesFromUnknown,
  profileFromUnknown,
  type ProviderAccountLookup,
  type ProviderBusySlot,
  type ProviderHomeSchedule,
} from './providerIdentity';
import { supabase } from './supabaseClient';

function liveHome(): boolean {
  return readMode() === 'home' && Boolean(readMeta()?.homeId);
}

function asLookup(data: unknown): ProviderAccountLookup | null {
  if (!data || typeof data !== 'object') return null;
  const row = data as Record<string, unknown>;
  const shareCode = typeof row.share_code === 'string' ? row.share_code : typeof row.shareCode === 'string' ? row.shareCode : '';
  if (!shareCode) return null;
  return {
    shareCode,
    phone: typeof row.phone === 'string' ? row.phone : '',
    email: typeof row.email === 'string' ? row.email : '',
    profile: profileFromUnknown(row.profile),
  };
}

export async function ensureProviderAccount(profile: Record<string, unknown> = {}): Promise<ProviderAccountLookup | null> {
  if (readMode() !== 'home') return null;
  const { data, error } = await supabase.rpc('ensure_provider_account', { p_profile: profile });
  if (error) throw new Error(error.message);
  return asLookup(data);
}

export async function myProviderAccount(): Promise<ProviderAccountLookup | null> {
  if (readMode() !== 'home') return null;
  const { data, error } = await supabase.rpc('my_provider_account');
  if (error) throw new Error(error.message);
  return asLookup(data);
}

export async function lookupProviderAccount(input: {
  shareCode?: string;
  phone?: string;
  email?: string;
}): Promise<ProviderAccountLookup> {
  const { data, error } = await supabase.rpc('lookup_provider_account', {
    p_share_code: input.shareCode || null,
    p_phone: input.phone || null,
    p_email: input.email || null,
  });
  if (error) throw new Error(error.message);
  const lookup = asLookup(data);
  if (!lookup) throw new Error('That provider account was not found.');
  return lookup;
}

export async function relinkProviderAccount(spId: string): Promise<ProviderAccountLookup | null> {
  const homeId = readMeta()?.homeId;
  if (!liveHome() || !homeId || !spId) return null;
  const { data, error } = await supabase.rpc('relink_provider_account', { p_home_id: homeId, p_sp_id: spId });
  if (error) {
    if (error.message.includes('This person needs to add and verify an email before they can join')) {
      throw new Error('This person needs to add and verify an email before they can join');
    }
    throw new Error(error.message);
  }
  if (!data || typeof data !== 'object') return null;
  const row = data as Record<string, unknown>;
  if (row.linked !== true) throw new Error('That provider could not be restored.');
  return asLookup({
    share_code: row.share_code,
    phone: (row.profile && typeof row.profile === 'object' ? (row.profile as { phone?: string }).phone : '') || '',
    email: (row.profile && typeof row.profile === 'object' ? (row.profile as { email?: string }).email : '') || '',
    profile: row.profile,
  });
}

export async function readdHomeProvider(provider: {
  id: string;
  name: string;
  email?: string;
  phone?: string;
  trade?: string;
  kind?: string;
  language?: string;
  rate?: number;
  notes?: string;
}): Promise<{ spId: string; status: string; token?: string }> {
  const homeId = readMeta()?.homeId;
  if (!liveHome() || !homeId) throw new Error('This home is not open.');
  const { data, error } = await supabase.rpc('readd_home_provider', {
    p_home_id: homeId,
    p_payload: provider,
  });
  if (error) throw new Error(error.message);
  const row = data && typeof data === 'object' ? data as { sp_id?: unknown; status?: unknown; token?: unknown } : null;
  if (!row || typeof row.sp_id !== 'string') throw new Error('That provider could not be added again.');
  return {
    spId: row.sp_id,
    status: typeof row.status === 'string' ? row.status : 'invited',
    token: typeof row.token === 'string' ? row.token : undefined,
  };
}

export function readdWaitingOnEmail(status: string): boolean {
  return status === 'pending_email' || status === 'add_email_required';
}

export function providerEmailPendingNotice(name: string): string {
  return `Saved. ${name.trim() || 'This person'} will join this home after they add and verify their email.`;
}

export function isPendingEmailLink(value: unknown): value is { pendingEmail: true } {
  return Boolean(value && typeof value === 'object' && (value as { pendingEmail?: boolean }).pendingEmail === true);
}

export async function linkProviderAccount(spId: string): Promise<ProviderAccountLookup | { pendingEmail: true } | null> {
  const homeId = readMeta()?.homeId;
  if (!liveHome() || !homeId || !spId) return null;
  const { data, error } = await supabase.rpc('link_provider_account', { p_home_id: homeId, p_sp_id: spId });
  if (error) throw new Error(error.message);
  if (!data || typeof data !== 'object') return null;
  const row = data as Record<string, unknown>;
  if (row.status === 'add_email_required') return { pendingEmail: true };
  if (row.linked !== true) return null;
  return asLookup({
    share_code: row.share_code,
    phone: (row.profile && typeof row.profile === 'object' ? (row.profile as { phone?: string }).phone : '') || '',
    email: (row.profile && typeof row.profile === 'object' ? (row.profile as { email?: string }).email : '') || '',
    profile: row.profile,
  });
}

export async function syncMyProviderHomes(): Promise<void> {
  const { error } = await supabase.rpc('sync_my_provider_homes');
  if (error) throw new Error(error.message);
}

export async function pullProviderScheduleAcrossHomes(): Promise<ProviderHomeSchedule[]> {
  if (readMode() !== 'home') return [];
  const { data, error } = await supabase.rpc('provider_schedule_across_homes');
  if (error) throw new Error(error.message);
  return homesFromUnknown(data);
}

export async function pullProviderBusySlots(spId: string): Promise<ProviderBusySlot[]> {
  const homeId = readMeta()?.homeId;
  if (!liveHome() || !homeId || !spId) return [];
  const { data, error } = await supabase.rpc('provider_busy_slots', { p_home_id: homeId, p_sp_id: spId });
  if (error) throw new Error(error.message);
  return busySlotsFromUnknown(data);
}
