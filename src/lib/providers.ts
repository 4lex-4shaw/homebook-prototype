import { TRADES, type PreferredContact, type Provider, type SpKind, type TradeId } from './types';

export { TRADES };

const COLORS = ['#1f4d3c', '#0E3B23', '#b85a2a', '#6b3f69', '#3d5a4c', '#8a5a12'];

export function tradeFromKind(kind: SpKind): TradeId {
  return TRADES.some((trade) => trade.id === kind) ? (kind as TradeId) : 'other';
}

export function kindForTrade(trade: TradeId): SpKind {
  return trade;
}

export function tradeLabel(trade: TradeId): string {
  return TRADES.find((row) => row.id === trade)?.label ?? 'Other';
}

export function tradeIdFromStored(value: string | null | undefined): TradeId | null {
  const raw = (value ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (!raw) return null;
  const byId = TRADES.find((row) => row.id === raw);
  if (byId) return byId.id;
  const byLabel = TRADES.find((row) => row.label.toLowerCase().replace(/[\s-]+/g, '_') === raw);
  return byLabel?.id ?? null;
}

export function phoneDigits(value: string): string {
  return value.replace(/\D/g, '');
}

export function phoneOk(value: string): boolean {
  if (!value.trim()) return true;
  const count = phoneDigits(value).length;
  return count >= 7 && count <= 15;
}

export function cleanPhone(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

/** Blank is allowed. A value needs 7 to 15 digits and at most 40 characters. */
export function phoneProblem(value: string): string | null {
  const phone = cleanPhone(value);
  if (!phone) return null;
  if (phone.length > 40 || phoneDigits(phone).length > 15) return 'That phone number looks too long.';
  if (!phoneOk(phone)) return 'That phone number looks short. Use at least 7 digits.';
  return null;
}

export const PROVIDER_PHONE_REQUIRED_COPY = 'Add their phone number.';
export const PROVIDER_CONTACT_REQUIRED_COPY = 'Add a phone number or an email.';
export const PROVIDER_TYPE_REQUIRED_COPY = 'Choose a service.';
export const PROVIDER_RATE_REQUIRED_COPY = 'Add the hourly rate for this home.';

/** Adding a provider needs a phone. Uses the same digit rules as `phoneProblem`. */
export function requiredProviderPhoneProblem(value: string): string | null {
  const phone = cleanPhone(value);
  if (!phone) return PROVIDER_PHONE_REQUIRED_COPY;
  return phoneProblem(phone);
}

export function parseProviderRate(value: string | number | undefined): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  const amount = Number(String(value ?? '').replace(/[^0-9.]/g, ''));
  return Number.isFinite(amount) ? amount : 0;
}

export function requiredProviderRateProblem(rate: string | number | undefined): string | null {
  return parseProviderRate(rate) > 0 ? null : PROVIDER_RATE_REQUIRED_COPY;
}

export function requiredProviderAddProblem(input: {
  name?: string;
  phone: string;
  email: string;
  trades?: string[];
  trade?: string;
  rate?: string | number;
}): string | null {
  if (input.name !== undefined && input.name.replace(/\s+/g, ' ').trim().length < 2) {
    return 'Add the provider’s name.';
  }
  const contactIssue = requiredProviderContactProblem(input.phone, input.email);
  if (contactIssue) return contactIssue;
  const trades = [...new Set((input.trades?.length ? input.trades : input.trade ? [input.trade] : []).filter(Boolean))];
  if (!trades.length) return PROVIDER_TYPE_REQUIRED_COPY;
  return requiredProviderRateProblem(input.rate);
}

/** Adding a provider needs a valid phone, a valid email, or both. */
export function requiredProviderContactProblem(phone: string, email: string): string | null {
  const cleanedPhone = cleanPhone(phone);
  const cleanedEmail = email.trim();
  if (cleanedPhone) {
    const phoneIssue = phoneProblem(cleanedPhone);
    if (phoneIssue) return phoneIssue;
  }
  if (cleanedEmail && !emailOk(cleanedEmail)) return 'That email doesn’t look right.';
  if (!cleanedPhone && !cleanedEmail) return PROVIDER_CONTACT_REQUIRED_COPY;
  return null;
}

export function emailOk(value: string): boolean {
  if (!value.trim()) return true;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

export function websiteHref(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return '';
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

export function telHref(value: string): string {
  const digits = phoneDigits(value);
  return digits ? `tel:${digits}` : '';
}

export function mailHref(value: string): string {
  const email = value.trim();
  return email ? `mailto:${email}` : '';
}

export function providerTrades(provider: Pick<Provider, 'kind' | 'kinds' | 'trade'>): TradeId[] {
  const listed = Array.isArray(provider.kinds) ? provider.kinds.map((kind) => tradeFromKind(kind)) : [];
  const primary = provider.trade ?? tradeFromKind(provider.kind);
  return [...new Set([primary, ...listed].filter(Boolean))];
}

export function normalizeProvider(raw: Provider): Provider {
  const trade = raw.trade ?? tradeFromKind(raw.kind);
  const email = raw.email?.trim() || (raw.zelle?.includes('@') ? raw.zelle : '');
  const kinds = [...new Set((raw.kinds?.length ? raw.kinds : [raw.kind || kindForTrade(trade)]).filter(Boolean))];
  const kind = raw.kind || kinds[0] || kindForTrade(trade);
  if (!kinds.includes(kind)) kinds.unshift(kind);
  return {
    ...raw,
    trade,
    kind,
    kinds,
    company: raw.company?.trim() ?? '',
    email,
    website: raw.website?.trim() ?? '',
    serviceArea: raw.serviceArea?.trim() ?? '',
    preferredContact: raw.preferredContact ?? 'text',
    notes: raw.notes?.trim() ?? '',
    phone: raw.phone?.trim() ?? '',
  };
}

export interface ProviderDraft {
  id?: string;
  name: string;
  company: string;
  trade: TradeId | '';
  trades?: TradeId[];
  phone: string;
  email: string;
  website: string;
  serviceArea: string;
  preferredContact: PreferredContact;
  notes: string;
  language?: string;
  rate?: number;
  photo?: string;
  bio?: string;
  durationMin?: number;
  slotTemplates?: Provider['slotTemplates'];
  venmo?: string;
  zelle?: string;
  accountUserId?: string;
}

export function isDepartedProvider(provider: {
  removedAt?: string;
  leftAt?: string;
  directoryHidden?: boolean;
  active?: boolean;
}): boolean {
  return Boolean(provider.directoryHidden || provider.removedAt || provider.leftAt || provider.active === false);
}

export function isListedProvider(provider: {
  removedAt?: string;
  leftAt?: string;
  directoryHidden?: boolean;
  active?: boolean;
}): boolean {
  return !isDepartedProvider(provider);
}

export function removeProviderCopy(name: string): string {
  const who = name.trim() || 'This provider';
  return `Remove ${who}? They lose access to this home.`;
}

export const REMOVED_THREAD_COPY = 'This person was removed from this home. The conversation stays here.';

/** A new provider with an email or phone we already removed keeps that id so the old thread stays attached. */
export function providerIdForSave(
  providers: { id: string; email?: string; phone?: string; removedAt?: string; leftAt?: string; directoryHidden?: boolean; active?: boolean }[],
  email: string,
  draftId?: string,
  phone = '',
): string | undefined {
  if (draftId) return draftId;
  const needle = email.trim().toLowerCase();
  if (needle) {
    const byEmail = providers.find((provider) => isDepartedProvider(provider) && (provider.email ?? '').trim().toLowerCase() === needle)?.id;
    if (byEmail) return byEmail;
  }
  const digits = phoneDigits(phone);
  if (!digits) return undefined;
  return providers.find((provider) => isDepartedProvider(provider) && phoneDigits(provider.phone ?? '') === digits)?.id;
}

/** Another active provider in this home already uses the address. Blank emails do not collide. */
export function duplicateProviderEmail(
  providers: { id: string; name: string; email?: string; removedAt?: string; leftAt?: string; directoryHidden?: boolean; active?: boolean }[],
  email: string,
  exceptId?: string,
): { id: string; name: string } | null {
  const needle = email.trim().toLowerCase();
  if (!needle) return null;
  const found = providers.find((provider) => {
    if (provider.id === exceptId || isDepartedProvider(provider)) return false;
    return (provider.email ?? '').trim().toLowerCase() === needle;
  });
  return found ? { id: found.id, name: found.name } : null;
}

export function validateProvider(
  draft: ProviderDraft,
  now = new Date(),
  options?: { requirePhone?: boolean; requireContact?: boolean; requireRate?: boolean },
): { ok: true; provider: Provider } | { ok: false; reason: string } {
  const name = draft.name.replace(/\s+/g, ' ').trim();
  if (name.length < 2) return { ok: false, reason: 'Add the provider’s name.' };
  const trades = [...new Set((draft.trades?.length ? draft.trades : draft.trade ? [draft.trade] : []).filter(Boolean))] as TradeId[];
  if (!trades.length) return { ok: false, reason: PROVIDER_TYPE_REQUIRED_COPY };
  if (options?.requireContact) {
    const contactIssue = requiredProviderContactProblem(draft.phone, draft.email);
    if (contactIssue) return { ok: false, reason: contactIssue };
  } else {
    const phoneIssue = options?.requirePhone ? requiredProviderPhoneProblem(draft.phone) : phoneProblem(draft.phone);
    if (phoneIssue) return { ok: false, reason: phoneIssue };
    if (!emailOk(draft.email)) return { ok: false, reason: 'That email doesn’t look right.' };
  }
  if (options?.requireRate) {
    const rateIssue = requiredProviderRateProblem(draft.rate);
    if (rateIssue) return { ok: false, reason: rateIssue };
  }
  const trade = trades[0];
  const kinds = trades.map((row) => kindForTrade(row));
  const id = draft.id || `sp-${name.toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 12)}-${now.getTime().toString(36)}`;
  let index = 0;
  for (const ch of name) index = (index + ch.charCodeAt(0)) % COLORS.length;
  const color = COLORS[index] ?? COLORS[0];
  return {
    ok: true,
    provider: normalizeProvider({
      id,
      name,
      kind: kindForTrade(trade),
      kinds,
      service: trades.map((row) => tradeLabel(row)).join(' · '),
      bio: (draft.bio ?? draft.notes).trim() || `${tradeLabel(trade)} for the apartment.`,
      rate: Number.isFinite(draft.rate) ? Number(draft.rate) : 0,
      durationMin: Number.isFinite(draft.durationMin) && Number(draft.durationMin) > 0 ? Number(draft.durationMin) : 60,
      venmo: draft.venmo?.trim() ?? '',
      zelle: (draft.zelle ?? draft.email).trim(),
      phone: draft.phone.trim(),
      active: true,
      bookable: true,
      color,
      slotTemplates: draft.slotTemplates?.length
        ? draft.slotTemplates.map((slot) => ({ days: [...slot.days], start: slot.start, end: slot.end }))
        : [{ days: [1, 2, 3, 4, 5], start: '09:00', end: '12:00' }],
      trade,
      company: draft.company.trim(),
      email: draft.email.trim(),
      website: draft.website.trim(),
      serviceArea: draft.serviceArea.trim(),
      preferredContact: draft.preferredContact,
      notes: draft.notes.trim(),
      ...(draft.language ? { language: draft.language } : {}),
      ...(draft.photo ? { photo: draft.photo } : {}),
      ...(draft.accountUserId ? { accountUserId: draft.accountUserId } : {}),
    }),
  };
}

export function providerSearchText(provider: Provider): string {
  return [provider.name, provider.company, provider.trade, provider.service, provider.phone, provider.email, provider.serviceArea, provider.notes, provider.bio]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
}
