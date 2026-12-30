import { emptyHomeState } from '../data/load';
import { isUserHomeNote } from './myHome';
import type { KbImage, KbItem, Provider, State, Visit } from './types';

function asArray<T>(value: T[] | null | undefined): T[] {
  return Array.isArray(value) ? value : [];
}

function asText(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function normalizeImage(image: Partial<KbImage> | null | undefined, index: number): KbImage {
  return {
    id: asText(image?.id) || `img-${index + 1}`,
    src: asText(image?.src),
    caption: asText(image?.caption),
  };
}

export function normalizeKbItem(item: Partial<KbItem> | null | undefined, index: number): KbItem {
  const images = asArray(item?.images).map((image, imageIndex) => normalizeImage(image, imageIndex));
  return {
    id: asText(item?.id) || `note-${index + 1}`,
    title: asText(item?.title),
    body: asText(item?.body),
    category: (item?.category ?? 'general') as KbItem['category'],
    noteGroup: item?.noteGroup,
    detail: item?.detail,
    roomId: typeof item?.roomId === 'string' && item.roomId ? item.roomId : undefined,
    memberId: typeof item?.memberId === 'string' && item.memberId ? item.memberId : undefined,
    audienceMode: item?.audienceMode === 'override' ? 'override' : 'auto',
    audience: asArray(item?.audience),
    providerIds: item?.providerIds,
    images,
    createdAt: asText(item?.createdAt) || new Date(0).toISOString(),
    source: item?.source,
    contributedBy: item?.contributedBy,
    taskSpId: item?.taskSpId || undefined,
    taskSpKind: item?.taskSpKind || undefined,
    taskAssignedAt: item?.taskAssignedAt || undefined,
    taskPastSpId: item?.taskPastSpId || undefined,
    taskDoneAt: item?.taskDoneAt || undefined,
    updatedAt: item?.updatedAt,
  };
}

export function normalizeProvider(provider: Partial<Provider> | null | undefined, index: number): Provider {
  return {
    id: asText(provider?.id) || `provider-${index + 1}`,
    name: asText(provider?.name),
    kind: (provider?.kind ?? 'other') as Provider['kind'],
    kinds: provider?.kinds,
    service: asText(provider?.service),
    bio: asText(provider?.bio),
    rate: Number(provider?.rate) || 0,
    durationMin: Number(provider?.durationMin) || 60,
    venmo: asText(provider?.venmo),
    zelle: asText(provider?.zelle),
    phone: asText(provider?.phone),
    active: provider?.active !== false,
    bookable: provider?.bookable !== false,
    color: asText(provider?.color) || '#165B33',
    slotTemplates: asArray(provider?.slotTemplates),
    trade: provider?.trade,
    company: provider?.company,
    email: provider?.email,
    website: provider?.website,
    serviceArea: provider?.serviceArea,
    preferredContact: provider?.preferredContact,
    notes: provider?.notes,
    language: provider?.language,
    photo: provider?.photo,
    appleCash: provider?.appleCash,
    invitedAt: provider?.invitedAt,
    removedAt: provider?.removedAt,
    leftAt: provider?.leftAt,
    directoryHidden: provider?.directoryHidden,
    readdedAt: provider?.readdedAt,
    updatedAt: provider?.updatedAt,
    accountUserId: provider?.accountUserId,
    pendingEmailVerification: provider?.pendingEmailVerification === true ? true : undefined,
  };
}

function normalizeVisit(visit: Partial<Visit> | null | undefined, index: number): Visit {
  return {
    id: asText(visit?.id) || `visit-${index + 1}`,
    spId: asText(visit?.spId),
    clientId: asText(visit?.clientId),
    start: asText(visit?.start),
    end: asText(visit?.end),
    status: visit?.status ?? 'scheduled',
    paymentStatus: visit?.paymentStatus ?? 'unpaid',
    amount: Number(visit?.amount) || 0,
    title: visit?.title,
    location: visit?.location,
    notes: visit?.notes,
    recurrence: visit?.recurrence,
    recurrenceSlots: Array.isArray(visit?.recurrenceSlots) ? visit.recurrenceSlots : undefined,
    scheduleDate: typeof visit?.scheduleDate === 'string' ? visit.scheduleDate : undefined,
    tzOffsetMinutes: typeof visit?.tzOffsetMinutes === 'number' ? visit.tzOffsetMinutes : undefined,
    timezone: typeof visit?.timezone === 'string' ? visit.timezone : undefined,
    occurrenceExceptions: Array.isArray(visit?.occurrenceExceptions) ? visit.occurrenceExceptions : undefined,
    kind: visit?.kind,
    createdAt: visit?.createdAt,
    confirmToken: visit?.confirmToken,
    confirmSummary: visit?.confirmSummary,
    confirmProfile: visit?.confirmProfile,
    confirmStatus: visit?.confirmStatus,
    eventStatus: visit?.eventStatus === 'pending' || visit?.eventStatus === 'confirmed' || visit?.eventStatus === 'rejected' ? visit.eventStatus : undefined,
    feedback: visit?.feedback,
    updatedAt: visit?.updatedAt,
    checkedInAt: visit?.checkedInAt,
    checkedOutAt: visit?.checkedOutAt,
    checklist: visit?.checklist,
    leaveChecklist: visit?.leaveChecklist,
    proof: visit?.proof,
    requestFailed: visit?.requestFailed === true ? true : undefined,
    accessRefused: visit?.accessRefused === true ? true : undefined,
    accessRefusedKey: visit?.accessRefused === true && typeof visit.accessRefusedKey === 'string' ? visit.accessRefusedKey : undefined,
    accessAccepted: visit?.accessAccepted && typeof visit.accessAccepted === 'object' ? visit.accessAccepted : undefined,
  };
}

/** Fill missing arrays and strings so a partial pull or upgraded cache cannot crash render. */
export function normalizeHomeState(input: Partial<State> | null | undefined): State {
  const base = emptyHomeState();
  const state = input ?? {};
  return {
    ...base,
    ...state,
    version: typeof state.version === 'number' ? state.version : base.version,
    persona: state.persona === 'provider' ? 'provider' : 'customer',
    activeSpId: asText(state.activeSpId),
    items: asArray(state.items)
      .filter((item) => isUserHomeNote(item as { id?: unknown; recordType?: unknown }))
      .map((item, index) => normalizeKbItem(item, index)),
    threads: asArray(state.threads),
    messages: asArray(state.messages).map((message, index) => ({
      ...message,
      id: asText(message?.id) || `msg-${index + 1}`,
      threadId: asText(message?.threadId),
      from: message?.from === 'provider' ? 'provider' : 'customer',
      body: asText(message?.body),
      createdAt: asText(message?.createdAt) || new Date(0).toISOString(),
    })),
    visits: asArray(state.visits).map((visit, index) => normalizeVisit(visit, index)),
    appointments: asArray(state.appointments),
    notifications: asArray(state.notifications),
    sentPackets: asArray(state.sentPackets),
    dismissedOffers: asArray(state.dismissedOffers),
    voiceNotes: asArray(state.voiceNotes),
    kbProposals: asArray(state.kbProposals),
    providers: asArray(state.providers).map((provider, index) => normalizeProvider(provider, index)),
    rooms: asArray(state.rooms),
    emergency: asArray(state.emergency),
    householdMembers: asArray(state.householdMembers),
    oneTimeNotes: asArray(state.oneTimeNotes),
    issues: asArray(state.issues),
    reimbursements: asArray(state.reimbursements),
    payRecords: asArray(state.payRecords),
    invoices: asArray(state.invoices),
  };
}
