import type { CategoryId, SpKind, State } from './types';
import { preferOwnerProfile } from './ownerHandles';

export type HouseholdMemberKind = 'child' | 'family' | 'pet';

export interface HouseholdMember {
  id: string;
  kind: HouseholdMemberKind;
  name: string;
  age?: number;
  detail: string;
  photo?: string;
  updatedAt?: string;
}

export interface OneTimeNote {
  id: string;
  visitId: string;
  body: string;
  expiresAt: string;
  requireReceipt: boolean;
  readAt?: string;
  createdAt: string;
  updatedAt?: string;
}

export type InvoiceStatus = 'draft' | 'sent' | 'paid' | 'confirmed';

export interface InvoiceLine {
  id: string;
  kind: 'session' | 'receipt' | 'cancel_fee';
  label: string;
  amount: number;
  visitId?: string;
}

export interface HomeInvoice {
  id: string;
  spId: string;
  status: InvoiceStatus;
  lines: InvoiceLine[];
  venmo?: string;
  zelle?: string;
  paidBy?: string;
  paidMethod?: 'venmo' | 'zelle';
  createdAt: string;
  updatedAt?: string;
}

export type NotifyMode = 'immediate' | 'digest' | 'off';

export interface NotifyPrefs {
  digestHour: number;
  events: Record<string, NotifyMode>;
  updatedAt?: string;
}

export interface OwnerProfile {
  name: string;
  phone: string;
  email: string;
  photo?: string;
  venmo: string;
  zelle: string;
  homePhoto?: string;
  nickname: string;
  entryNote: string;
  updatedAt?: string;
}

export interface ReferralState {
  code: string;
  joined: { name: string; status: 'joined' | 'pending' }[];
  updatedAt?: string;
}

export const DEFAULT_NOTIFY_PREFS: NotifyPrefs = {
  digestHour: 18,
  events: {
    invoice: 'immediate',
    cancel: 'immediate',
    clock: 'digest',
    receipt: 'digest',
    suggestion: 'digest',
    door: 'immediate',
  },
};

export function demoHouseholdMembers(): HouseholdMember[] {
  return [
    { id: 'mem-leo', kind: 'child', name: 'Leo Chen', age: 7, detail: 'Piano student · Peanut allergy' },
    { id: 'mem-maya', kind: 'child', name: 'Maya Chen', age: 4, detail: 'Nap 1–2:30 PM · Loves puzzles' },
    { id: 'mem-miso', kind: 'pet', name: 'Miso', detail: 'Shiba Inu · Green harness · Evening allergy pill' },
  ];
}

export function demoOneTimeNotes(visitId: string, expiresAt: string): OneTimeNote[] {
  return [
    {
      id: 'otn-wine',
      visitId,
      body: 'A fragile wine delivery is arriving around 10:30 AM. Please sign for it and leave the box in the entryway.',
      expiresAt,
      requireReceipt: true,
      createdAt: new Date().toISOString(),
    },
    {
      id: 'otn-keys',
      visitId,
      body: 'Spare keys are with the doorman until 6 PM. Please collect them before the walk.',
      expiresAt,
      requireReceipt: false,
      createdAt: new Date().toISOString(),
    },
  ];
}

export function demoInvoices(): HomeInvoice[] {
  return [
    {
      id: 'HB-2048',
      spId: 'sp-maria',
      status: 'sent',
      lines: [
        { id: 'ln-1', kind: 'session', label: 'Dec 10 · 9:00–11:30 AM (2.5h)', amount: 112.5, visitId: 'visit-maria-1' },
        { id: 'ln-2', kind: 'session', label: 'Dec 17 · 9:00–12:00 PM (3.0h)', amount: 135 },
        { id: 'ln-3', kind: 'session', label: 'Dec 22 · 9:02–11:47 AM (2.75h)', amount: 123.75 },
        { id: 'ln-4', kind: 'receipt', label: 'Trader Joe’s receipt', amount: 15.76 },
      ],
      venmo: 'maria-clean',
      zelle: 'maria@cleanpro.co',
      createdAt: new Date().toISOString(),
    },
  ];
}

export function invoiceTotal(invoice: HomeInvoice): number {
  return invoice.lines.reduce((sum, line) => sum + line.amount, 0);
}

export function ensureV3State(state: State, demo: boolean): State {
  const seededMembers = demo ? demoHouseholdMembers() : [];
  const members = Array.isArray(state.householdMembers) && state.householdMembers.length
    ? state.householdMembers.map((row) => row.photo ? row : { ...row, photo: seededMembers.find((seed) => seed.id === row.id)?.photo })
    : seededMembers;
  const visits = demo && !(state.visits ?? []).some((visit) => visit.id === 'visit-maria-alex-confirm')
    ? [...(state.visits ?? []), {
        id: 'visit-maria-alex-confirm',
        spId: 'sp-maria',
        clientId: 'client-alex',
        start: new Date(Date.now() + 36 * 60 * 60_000).toISOString(),
        end: new Date(Date.now() + 39 * 60 * 60_000).toISOString(),
        status: 'awaiting' as const,
        paymentStatus: 'unpaid' as const,
        amount: 135,
      }]
    : state.visits;
  const upcoming = (visits ?? []).find((visit) => visit.id === 'visit-maria-alex-today')
    ?? (state.visits ?? []).find((visit) => visit.status === 'scheduled');
  const oneTimeNotes = Array.isArray(state.oneTimeNotes) && state.oneTimeNotes.length
    ? state.oneTimeNotes
    : demo && upcoming
      ? demoOneTimeNotes(upcoming.id, upcoming.end)
      : [];
  const kbProposals = Array.isArray(state.kbProposals) && state.kbProposals.length
    ? state.kbProposals
    : demo
      ? [{
          id: 'kbp-jordan-harness',
          spId: 'sp-jordan',
          clientId: 'client-alex',
          status: 'pending' as const,
          title: 'Use green step-in harness for Miso',
          body: 'Miso pulls less with the green step-in harness hanging on the 2nd hook. The blue collar chafes her neck.',
          category: 'pets' as const,
          topic: 'Pets › Miso › Walks',
          createdAt: new Date().toISOString(),
          history: [{
            id: 'kbp-jordan-harness-1',
            at: new Date().toISOString(),
            action: 'submitted' as const,
            actor: 'provider' as const,
            note: '',
            title: 'Use green step-in harness for Miso',
            body: 'Miso pulls less with the green step-in harness hanging on the 2nd hook. The blue collar chafes her neck.',
            category: 'pets' as const,
            topic: 'Pets › Miso › Walks',
          }],
        }]
      : state.kbProposals ?? [];
  const providers = state.providers;
  const invoices = Array.isArray(state.invoices) ? state.invoices : demo ? demoInvoices() : [];
  const notifyPrefs = state.notifyPrefs ?? DEFAULT_NOTIFY_PREFS;
  const ownerProfile = state.ownerProfile ?? {
    name: demo ? 'Alex Chen' : '',
    phone: demo ? '(917) 555-0148' : '',
    email: demo ? 'alex@chen.io' : '',
    venmo: demo ? 'alexchen' : '',
    zelle: demo ? 'alex@chen.io' : '',
    nickname: demo ? 'Chelsea Apt 4B' : '',
    entryNote: demo ? 'Ring #04B · Doorman holds spare key' : '',
  };
  const referrals = state.referrals ?? {
    code: demo ? 'ALEX-HOME25' : 'HOMEBOOK',
    joined: demo ? [{ name: 'Maya Lin (Homeowner)', status: 'joined' as const }, { name: 'Carlos D. (Cleaner)', status: 'pending' as const }] : [],
  };
  return { ...state, visits, householdMembers: members, oneTimeNotes, invoices, notifyPrefs, ownerProfile, referrals, kbProposals, providers };
}

export function isV3Record(payload: { recordType?: unknown }): boolean {
  return payload.recordType === 'household_member'
    || payload.recordType === 'one_time_note'
    || payload.recordType === 'invoice'
    || payload.recordType === 'notify_prefs'
    || payload.recordType === 'owner_profile'
    || payload.recordType === 'referrals';
}

export function v3RecordPayloads(state: State): Array<{ id: string; updatedAt?: string; payload: Record<string, unknown> }> {
  const rows: Array<{ id: string; updatedAt?: string; payload: Record<string, unknown> }> = [];
  for (const member of state.householdMembers ?? []) {
    rows.push({
      id: member.id,
      updatedAt: member.updatedAt,
      payload: { ...member, recordType: 'household_member', title: member.name, body: member.detail, category: 'general', audience: ['all'], images: [] },
    });
  }
  for (const note of state.oneTimeNotes ?? []) {
    rows.push({
      id: note.id,
      updatedAt: note.updatedAt || note.createdAt,
      payload: { ...note, recordType: 'one_time_note', title: '1-time note', body: note.body, category: 'general', audience: ['all'], images: [] },
    });
  }
  for (const invoice of state.invoices ?? []) {
    rows.push({
      id: invoice.id,
      updatedAt: invoice.updatedAt || invoice.createdAt,
      payload: { ...invoice, recordType: 'invoice', title: `Invoice ${invoice.id}`, body: invoice.status, category: 'general', audience: ['all'], images: [] },
    });
  }
  if (state.notifyPrefs) {
    rows.push({
      id: 'notify-prefs',
      updatedAt: state.notifyPrefs.updatedAt,
      payload: { ...state.notifyPrefs, id: 'notify-prefs', recordType: 'notify_prefs', title: 'Notifications', body: '', category: 'general', audience: ['all'], images: [] },
    });
  }
  if (state.ownerProfile) {
    rows.push({
      id: 'owner-profile',
      updatedAt: state.ownerProfile.updatedAt,
      payload: { ...state.ownerProfile, id: 'owner-profile', recordType: 'owner_profile', title: state.ownerProfile.name || 'Profile', body: '', category: 'general', audience: ['all'], images: [] },
    });
  }
  if (state.referrals) {
    rows.push({
      id: 'referrals',
      updatedAt: state.referrals.updatedAt,
      payload: { ...state.referrals, id: 'referrals', recordType: 'referrals', title: 'Referrals', body: state.referrals.code, category: 'general', audience: ['all'], images: [] },
    });
  }
  return rows;
}

const INVOICE_STATUS_RANK: Record<string, number> = {
  draft: 0,
  sent: 1,
  paid: 2,
  confirmed: 3,
};

export function invoiceStatusRank(status: string | undefined): number {
  return INVOICE_STATUS_RANK[status ?? ''] ?? 0;
}

/** Keep a later invoice status when a stale draft arrives after send, pay, or confirm. */
export function preferInvoice(current: HomeInvoice | undefined, incoming: HomeInvoice): HomeInvoice {
  if (!current) return incoming;
  const currentRank = invoiceStatusRank(current.status);
  const incomingRank = invoiceStatusRank(incoming.status);
  if (incomingRank < currentRank) return current;
  if (incomingRank > currentRank) return incoming;
  const currentAt = Date.parse(current.updatedAt || current.createdAt || '') || 0;
  const incomingAt = Date.parse(incoming.updatedAt || incoming.createdAt || '') || 0;
  return incomingAt >= currentAt ? incoming : current;
}

export function absorbV3Record(state: State, payload: Record<string, unknown>): State {
  const type = payload.recordType;
  if (type === 'household_member') {
    const row: HouseholdMember = {
      id: String(payload.id ?? ''),
      kind: payload.kind === 'pet' || payload.kind === 'family' ? payload.kind : 'child',
      name: String(payload.name ?? payload.title ?? ''),
      age: typeof payload.age === 'number' ? payload.age : undefined,
      detail: String(payload.detail ?? payload.body ?? ''),
      photo: typeof payload.photo === 'string' ? payload.photo : undefined,
      updatedAt: typeof payload.updatedAt === 'string' ? payload.updatedAt : undefined,
    };
    const rest = (state.householdMembers ?? []).filter((item) => item.id !== row.id);
    return { ...state, householdMembers: [...rest, row] };
  }
  if (type === 'one_time_note') {
    const row: OneTimeNote = {
      id: String(payload.id ?? ''),
      visitId: String(payload.visitId ?? ''),
      body: String(payload.body ?? ''),
      expiresAt: String(payload.expiresAt ?? ''),
      requireReceipt: Boolean(payload.requireReceipt),
      readAt: typeof payload.readAt === 'string' ? payload.readAt : undefined,
      createdAt: String(payload.createdAt ?? new Date().toISOString()),
      updatedAt: typeof payload.updatedAt === 'string' ? payload.updatedAt : undefined,
    };
    const rest = (state.oneTimeNotes ?? []).filter((item) => item.id !== row.id);
    return { ...state, oneTimeNotes: [...rest, row] };
  }
  if (type === 'invoice') {
    const incoming = payload as unknown as HomeInvoice;
    const current = (state.invoices ?? []).find((item) => item.id === incoming.id);
    const row = preferInvoice(current, incoming);
    const rest = (state.invoices ?? []).filter((item) => item.id !== row.id);
    return { ...state, invoices: [...rest, row] };
  }
  if (type === 'notify_prefs') {
    return { ...state, notifyPrefs: payload as unknown as NotifyPrefs };
  }
  if (type === 'owner_profile') {
    return { ...state, ownerProfile: preferOwnerProfile(state.ownerProfile, payload as unknown as OwnerProfile) };
  }
  if (type === 'referrals') {
    return { ...state, referrals: payload as unknown as ReferralState };
  }
  return state;
}

export function tradeSeesCategory(kind: SpKind | 'all', category: CategoryId): boolean {
  if (kind === 'all') return true;
  if (category === 'apartment_access' || category === 'wifi' || category === 'do_not_touch' || category === 'emergency' || category === 'general') return true;
  if (category === 'kitchen' || category === 'laundry' || category === 'supplies' || category === 'plants') {
    return kind === 'cleaner' || kind === 'house_manager';
  }
  if (category === 'pets') return kind === 'dog_walker' || kind === 'pet_sitter';
  if (category === 'piano') return kind === 'piano_teacher' || kind === 'music_teacher' || kind === 'tutor';
  if (category === 'family') return kind === 'babysitter';
  if (category === 'furniture') return kind === 'cleaner' || kind === 'house_manager';
  return false;
}
