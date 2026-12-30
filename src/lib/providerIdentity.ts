import { emailOk, phoneDigits, phoneProblem, tradeFromKind, type ProviderDraft } from './providers';
import { overlaps } from './time';
import { expandVisit } from './recurrence';
import type { RecurrenceSlot, SlotTemplate, TradeId, Visit } from './types';
import { TRADES } from './types';

export const PROVIDER_QR_PREFIX = 'homebook-provider:';
export const BOOKED_IN_APP_LABEL = 'Booked in-app';

export interface ProviderAccountProfile {
  name?: string;
  kind?: string;
  kinds?: string[];
  trade?: string;
  service?: string;
  bio?: string;
  rate?: number;
  durationMin?: number;
  phone?: string;
  email?: string;
  company?: string;
  website?: string;
  serviceArea?: string;
  preferredContact?: string;
  language?: string;
  venmo?: string;
  zelle?: string;
  slotTemplates?: SlotTemplate[];
  bookable?: boolean;
}

export interface ProviderAccountLookup {
  shareCode: string;
  phone: string;
  email: string;
  profile: ProviderAccountProfile;
}

export interface ProviderBusySlot {
  start: string;
  end: string;
  label: string;
}

export interface ProviderHomeVisit {
  id: string;
  spId: string;
  start: string;
  end: string;
  status: string;
  title: string;
  kind?: string;
  recurrence?: string;
  recurrenceSlots?: RecurrenceSlot[];
  scheduleDate?: string;
  checkedInAt?: string;
  checkedOutAt?: string;
}

export interface ProviderHomeAppointment {
  id: string;
  providerId: string;
  date: string;
  startTime: string;
  endTime: string;
  title: string;
}

export interface ProviderHomeSchedule {
  homeId: string;
  homeName: string;
  homeAddress: string;
  spId: string;
  visits: ProviderHomeVisit[];
  appointments: ProviderHomeAppointment[];
}

export interface ConsolidatedProviderJob {
  id: string;
  homeId: string;
  homeName: string;
  homeAddress: string;
  spId: string;
  start: string;
  end: string;
  title: string;
  status: string;
  source: 'visit' | 'appointment';
  currentHome: boolean;
}

/** Digits-only phone key. A leading US country code 1 is dropped so 10- and 11-digit forms match. */
export function normalizePhoneKey(value: string): string {
  const digits = phoneDigits(value);
  if (digits.length === 11 && digits.startsWith('1')) return digits.slice(1);
  return digits;
}

export function normalizeEmailKey(value: string): string {
  return value.trim().toLowerCase();
}

export function providerKeysMatch(
  left: { phone?: string; email?: string },
  right: { phone?: string; email?: string },
): boolean {
  const leftPhone = normalizePhoneKey(left.phone ?? '');
  const rightPhone = normalizePhoneKey(right.phone ?? '');
  if (leftPhone && rightPhone && leftPhone === rightPhone) return true;
  const leftEmail = normalizeEmailKey(left.email ?? '');
  const rightEmail = normalizeEmailKey(right.email ?? '');
  return Boolean(leftEmail && rightEmail && leftEmail === rightEmail);
}

export function shareCodeFromScan(raw: string): string {
  const text = raw.trim();
  if (!text) return '';
  const prefixed = text.toLowerCase().startsWith(PROVIDER_QR_PREFIX)
    ? text.slice(PROVIDER_QR_PREFIX.length)
    : '';
  const hash = text.includes('#/provider-card/')
    ? text.slice(text.indexOf('#/provider-card/') + '#/provider-card/'.length)
    : '';
  const path = text.includes('/provider-card/')
    ? text.slice(text.lastIndexOf('/provider-card/') + '/provider-card/'.length)
    : '';
  const token = (prefixed || hash || path || text).split(/[?#]/)[0]?.trim() ?? '';
  return token.replace(/[^A-Za-z0-9]/g, '').toLowerCase();
}

export function providerSharePayload(shareCode: string): string {
  return `${PROVIDER_QR_PREFIX}${shareCode.trim().toLowerCase()}`;
}

export function providerShareUrl(shareCode: string, origin = '', base = '/'): string {
  const path = `${base.endsWith('/') ? base : `${base}/`}#/provider-card/${encodeURIComponent(shareCode.trim().toLowerCase())}`;
  return origin ? `${origin}${path.startsWith('/') ? path : `/${path}`}` : path;
}

function asTrade(value: string | undefined): TradeId | '' {
  if (!value) return '';
  return TRADES.some((trade) => trade.id === value) ? (value as TradeId) : tradeFromKind(value as TradeId);
}

function slotTemplatesFrom(value: unknown): SlotTemplate[] | undefined {
  if (!Array.isArray(value) || value.length === 0) return undefined;
  const rows = value.flatMap((row) => {
    if (!row || typeof row !== 'object') return [];
    const item = row as { days?: unknown; start?: unknown; end?: unknown };
    if (!Array.isArray(item.days) || typeof item.start !== 'string' || typeof item.end !== 'string') return [];
    return [{ days: item.days.map((day) => Number(day)).filter((day) => Number.isInteger(day)), start: item.start, end: item.end }];
  });
  return rows.length ? rows : undefined;
}

export function profileFromUnknown(raw: unknown): ProviderAccountProfile {
  if (!raw || typeof raw !== 'object') return {};
  const row = raw as Record<string, unknown>;
  const kinds = Array.isArray(row.kinds) ? row.kinds.filter((kind): kind is string => typeof kind === 'string') : undefined;
  return {
    name: typeof row.name === 'string' ? row.name : undefined,
    kind: typeof row.kind === 'string' ? row.kind : undefined,
    kinds,
    trade: typeof row.trade === 'string' ? row.trade : undefined,
    service: typeof row.service === 'string' ? row.service : undefined,
    bio: typeof row.bio === 'string' ? row.bio : undefined,
    rate: undefined,
    durationMin: typeof row.durationMin === 'number' ? row.durationMin : Number(row.durationMin) || undefined,
    phone: typeof row.phone === 'string' ? row.phone : undefined,
    email: typeof row.email === 'string' ? row.email : undefined,
    company: typeof row.company === 'string' ? row.company : undefined,
    website: typeof row.website === 'string' ? row.website : undefined,
    serviceArea: typeof row.serviceArea === 'string' ? row.serviceArea : undefined,
    preferredContact: typeof row.preferredContact === 'string' ? row.preferredContact : undefined,
    language: typeof row.language === 'string' ? row.language : undefined,
    venmo: typeof row.venmo === 'string' ? row.venmo : undefined,
    zelle: typeof row.zelle === 'string' ? row.zelle : undefined,
    slotTemplates: slotTemplatesFrom(row.slotTemplates),
    bookable: typeof row.bookable === 'boolean' ? row.bookable : undefined,
  };
}

export function draftFromProviderAccount(
  account: ProviderAccountLookup,
  current?: Partial<ProviderDraft>,
  options?: { includeRate?: boolean },
): ProviderDraft {
  const profile = account.profile;
  const trades = [...new Set(
    (profile.kinds?.length ? profile.kinds : profile.trade || profile.kind ? [profile.trade || profile.kind || ''] : [])
      .map((kind) => asTrade(kind))
      .filter(Boolean),
  )] as TradeId[];
  const trade = trades[0] || asTrade(profile.trade) || asTrade(profile.kind) || current?.trade || '';
  return {
    id: current?.id,
    name: profile.name?.trim() || current?.name || '',
    company: profile.company?.trim() || current?.company || '',
    trade,
    trades: trades.length ? trades : trade ? [trade] : current?.trades,
    phone: profile.phone?.trim() || account.phone || current?.phone || '',
    email: profile.email?.trim() || account.email || current?.email || '',
    website: profile.website?.trim() || current?.website || '',
    serviceArea: profile.serviceArea?.trim() || current?.serviceArea || '',
    preferredContact: profile.preferredContact === 'email' || profile.preferredContact === 'phone' || profile.preferredContact === 'text'
      ? profile.preferredContact
      : current?.preferredContact || 'text',
    notes: current?.notes || '',
    language: profile.language || current?.language,
    rate: options?.includeRate ? (profile.rate ?? current?.rate) : current?.rate,
    photo: current?.photo,
    bio: profile.bio || current?.bio,
    durationMin: profile.durationMin ?? current?.durationMin,
    slotTemplates: profile.slotTemplates ?? current?.slotTemplates,
    venmo: profile.venmo ?? current?.venmo,
    zelle: profile.zelle ?? current?.zelle,
  };
}

export function busySlotsFromUnknown(raw: unknown): ProviderBusySlot[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((row) => {
    if (!row || typeof row !== 'object') return [];
    const item = row as Record<string, unknown>;
    const start = typeof item.start === 'string' ? item.start : '';
    const end = typeof item.end === 'string' ? item.end : '';
    if (!start || !end) return [];
    return [{ start, end, label: typeof item.label === 'string' && item.label.trim() ? item.label : BOOKED_IN_APP_LABEL }];
  });
}

export function publicBusySlot(slot: ProviderBusySlot): ProviderBusySlot {
  return { start: slot.start, end: slot.end, label: BOOKED_IN_APP_LABEL };
}

export function busySlotVisit(slot: ProviderBusySlot, spId: string, index: number): Visit {
  return {
    id: `busy-${spId}-${index}-${slot.start}`,
    spId,
    clientId: 'other-home',
    start: slot.start,
    end: slot.end,
    status: 'scheduled',
    paymentStatus: 'unpaid',
    amount: 0,
  };
}

export function visitsWithBusySlots(visits: Visit[], slots: ProviderBusySlot[], spId: string): Visit[] {
  const extra = slots.map((slot, index) => busySlotVisit(slot, spId, index));
  return [...visits, ...extra];
}

export function busySlotProblem(slots: ProviderBusySlot[], start: string, end: string): string | null {
  const from = +new Date(start);
  const to = +new Date(end);
  const hit = slots.find((slot) => overlaps(from, to, +new Date(slot.start), +new Date(slot.end)));
  if (!hit) return null;
  return `That overlaps another in-app booking (${BOOKED_IN_APP_LABEL}).`;
}

export function slotTakenByBusy(slots: ProviderBusySlot[], start: string, end: string): boolean {
  return Boolean(busySlotProblem(slots, start, end));
}

function appointmentRange(row: ProviderHomeAppointment): { start: string; end: string } | null {
  if (!row.date || !row.startTime || !row.endTime) return null;
  const start = new Date(`${row.date}T${row.startTime}:00`);
  const end = new Date(`${row.date}T${row.endTime}:00`);
  if (!Number.isFinite(+start) || !Number.isFinite(+end)) return null;
  return { start: start.toISOString(), end: end.toISOString() };
}

export function consolidateProviderSchedule(
  homes: ProviderHomeSchedule[],
  currentHomeId: string,
): ConsolidatedProviderJob[] {
  const jobs: ConsolidatedProviderJob[] = [];
  for (const home of homes) {
    for (const visit of home.visits) {
      if (!visit.start || !visit.end || visit.status === 'cancelled') continue;
      const rangeStart = new Date(Date.now() - 86_400_000);
      const rangeEnd = new Date(Date.now() + 60 * 86_400_000);
      const occurrences = visit.recurrence && visit.recurrence !== 'none'
        ? expandVisit({
          id: visit.id,
          start: visit.start,
          end: visit.end,
          recurrence: visit.recurrence as Visit['recurrence'],
          recurrenceSlots: visit.recurrenceSlots,
          scheduleDate: visit.scheduleDate,
          status: visit.status as Visit['status'],
        }, rangeStart, rangeEnd)
        : [{ visitId: visit.id, slotId: 'once', date: '', start: visit.start, end: visit.end }];
      for (const occurrence of occurrences) {
        jobs.push({
          id: `${home.homeId}:${visit.id}:${occurrence.start}`,
          homeId: home.homeId,
          homeName: home.homeName,
          homeAddress: home.homeAddress,
          spId: home.spId,
          start: occurrence.start,
          end: occurrence.end,
          title: visit.title || 'Visit',
          status: visit.status || 'scheduled',
          source: 'visit',
          currentHome: home.homeId === currentHomeId,
        });
      }
    }
    for (const appointment of home.appointments) {
      const range = appointmentRange(appointment);
      if (!range) continue;
      jobs.push({
        id: `${home.homeId}:${appointment.id}`,
        homeId: home.homeId,
        homeName: home.homeName,
        homeAddress: home.homeAddress,
        spId: home.spId,
        start: range.start,
        end: range.end,
        title: appointment.title || 'Appointment',
        status: 'scheduled',
        source: 'appointment',
        currentHome: home.homeId === currentHomeId,
      });
    }
  }
  return jobs.sort((a, b) => +new Date(a.start) - +new Date(b.start));
}

export function homesFromUnknown(raw: unknown): ProviderHomeSchedule[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((row) => {
    if (!row || typeof row !== 'object') return [];
    const item = row as Record<string, unknown>;
    const homeId = typeof item.home_id === 'string' ? item.home_id : typeof item.homeId === 'string' ? item.homeId : '';
    if (!homeId) return [];
    const visits = Array.isArray(item.visits) ? item.visits.flatMap((visit) => {
      if (!visit || typeof visit !== 'object') return [];
      const entry = visit as Record<string, unknown>;
      const id = typeof entry.id === 'string' ? entry.id : '';
      if (!id) return [];
      return [{
        id,
        spId: typeof entry.spId === 'string' ? entry.spId : '',
        start: typeof entry.start === 'string' ? entry.start : '',
        end: typeof entry.end === 'string' ? entry.end : '',
        status: typeof entry.status === 'string' ? entry.status : 'scheduled',
        title: typeof entry.title === 'string' ? entry.title : '',
        kind: typeof entry.kind === 'string' ? entry.kind : undefined,
        recurrence: typeof entry.recurrence === 'string' ? entry.recurrence : undefined,
        recurrenceSlots: Array.isArray(entry.recurrenceSlots) ? entry.recurrenceSlots as RecurrenceSlot[] : undefined,
        scheduleDate: typeof entry.scheduleDate === 'string' ? entry.scheduleDate : undefined,
        checkedInAt: typeof entry.checkedInAt === 'string' ? entry.checkedInAt : undefined,
        checkedOutAt: typeof entry.checkedOutAt === 'string' ? entry.checkedOutAt : undefined,
      }];
    }) : [];
    const appointments = Array.isArray(item.appointments) ? item.appointments.flatMap((appointment) => {
      if (!appointment || typeof appointment !== 'object') return [];
      const entry = appointment as Record<string, unknown>;
      const id = typeof entry.id === 'string' ? entry.id : '';
      if (!id) return [];
      return [{
        id,
        providerId: typeof entry.providerId === 'string' ? entry.providerId : '',
        date: typeof entry.date === 'string' ? entry.date : '',
        startTime: typeof entry.startTime === 'string' ? entry.startTime : '',
        endTime: typeof entry.endTime === 'string' ? entry.endTime : '',
        title: typeof entry.title === 'string' ? entry.title : '',
      }];
    }) : [];
    return [{
      homeId,
      homeName: typeof item.home_name === 'string' ? item.home_name : typeof item.homeName === 'string' ? item.homeName : 'Home',
      homeAddress: typeof item.home_address === 'string' ? item.home_address : typeof item.homeAddress === 'string' ? item.homeAddress : '',
      spId: typeof item.sp_id === 'string' ? item.sp_id : typeof item.spId === 'string' ? item.spId : '',
      visits,
      appointments,
    }];
  });
}

export function lookupContactProblem(phone: string, email: string): string | null {
  if (phone.trim()) {
    const issue = phoneProblem(phone);
    if (issue) return issue;
  }
  if (email.trim() && !emailOk(email)) return 'That email doesn’t look right.';
  if (!normalizePhoneKey(phone) && !normalizeEmailKey(email)) return 'Add a phone number or an email.';
  return null;
}
