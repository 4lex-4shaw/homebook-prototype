import { emptyHomeState } from '../data/load';
import { kindForTrade, tradeFromKind, validateProvider } from './providers';
import type { InviteProfile, PreferredContact, Provider, State, TradeId } from './types';

export type { InviteProfile };

const TRADES = new Set<TradeId>(['plumber', 'electrician', 'hvac', 'cleaner', 'handyman', 'other']);

function text(value: unknown, max = 240): string {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '';
}

export function parseInviteProfile(raw: unknown): InviteProfile | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Record<string, unknown>;
  if (row.role !== 'cleaner' && row.role !== 'customer') return null;
  const name = text(row.name, 120);
  if (name.length < 2) return null;
  const contact = row.preferredContact;
  const preferredContact: PreferredContact = contact === 'phone' || contact === 'email' || contact === 'text' ? contact : 'text';
  return {
    role: row.role,
    name,
    company: text(row.company),
    trade: text(row.trade, 40),
    phone: text(row.phone, 40),
    email: text(row.email),
    website: text(row.website),
    serviceArea: text(row.serviceArea),
    preferredContact,
    notes: text(row.notes, 1000),
    homeName: text(row.homeName, 120),
    address: text(row.address),
    invitedBy: text(row.invitedBy, 120),
  };
}

export function cleanerInvite(provider: Provider, inviter: { name: string; address: string }): InviteProfile {
  const trade = provider.trade ?? tradeFromKind(provider.kind);
  return {
    role: 'cleaner',
    name: provider.name,
    company: provider.company ?? '',
    trade,
    phone: provider.phone ?? '',
    email: provider.email ?? '',
    website: provider.website ?? '',
    serviceArea: provider.serviceArea ?? '',
    preferredContact: provider.preferredContact ?? 'text',
    notes: provider.notes || provider.bio || '',
    homeName: provider.company || provider.name,
    address: provider.serviceArea || '',
    invitedBy: inviter.name.trim() || 'A Homebook home',
  };
}

export function customerInvite(input: { name: string; phone?: string; email?: string; homeName: string; address: string; invitedBy: string }): InviteProfile {
  return {
    role: 'customer',
    name: input.name,
    company: '',
    trade: '',
    phone: input.phone ?? '',
    email: input.email ?? '',
    website: '',
    serviceArea: '',
    preferredContact: 'text',
    notes: '',
    homeName: input.homeName,
    address: input.address,
    invitedBy: input.invitedBy,
  };
}

/** The first text to this person carries their profile. Later texts only confirm the visit. */
export function firstContactProfile(provider: Provider, inviter: { name: string; address: string }): InviteProfile | undefined {
  if (provider.invitedAt) return undefined;
  return cleanerInvite(provider, inviter);
}

export function stateFromInvite(profile: InviteProfile): { name: string; address: string; state: State; providerId: string } {
  const state = emptyHomeState();
  if (profile.role === 'customer') {
    return { name: profile.homeName || profile.name, address: profile.address, state, providerId: '' };
  }
  const trade = TRADES.has(profile.trade as TradeId) ? (profile.trade as TradeId) : 'other';
  const built = validateProvider({
    name: profile.name,
    company: profile.company,
    trade,
    phone: profile.phone,
    email: profile.email,
    website: profile.website,
    serviceArea: profile.serviceArea,
    preferredContact: profile.preferredContact,
    notes: profile.notes,
  });
  if (built.ok) {
    state.providers = [{ ...built.provider, kind: kindForTrade(trade), invitedAt: new Date().toISOString() }];
    state.persona = 'provider';
    state.activeSpId = built.provider.id;
    return {
      name: profile.homeName || profile.company || profile.name,
      address: profile.address || profile.serviceArea,
      state,
      providerId: built.provider.id,
    };
  }
  return { name: profile.homeName || profile.name, address: profile.address || profile.serviceArea, state, providerId: '' };
}
