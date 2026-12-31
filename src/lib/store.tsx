import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { clearClips } from './audioStore';
import { isDurablePhotoSrc, persistableSrc } from './media';
import { migrateAppointments } from './visit';
import { markThreadSeen, saveMessageAsHouseRule, toggleReaction } from './inboxRich';
import { addVisitProof, checkInVisit, checkOutVisit, markLeaveChecklistDone, toggleVisitTask } from './visitLive';
import { flagIssue, ownerCanResolve, setIssueStatus } from './restock';
import { helperCanSubmitPay, ownerCanReviewPay, reimbursementProblem, reviewReimbursement } from './pay';
import { ensurePhase4State } from './phase4State';
import { classify } from './classify';
import { itemText } from './packet';
import { appendVoiceFeedback, type VoiceFeedback } from './voiceFeedback';
import { approveKbProposal, declineKbProposal, requestKbChanges, reviseKbProposal, submitKbProposal } from './kbProposals';
import { acceptedVisitSnapshot, markAccessRefused, noteReadyToSave, residentLabelNow, stampState, visitAfterWholeCancel, visitRefusalKey } from './household';
import { noteForFutureProviders } from './homeNotes';
import { liveSharedHome } from './sharedPhoto';
import { settleTasks } from './tasks';
import { overlapProblem, travelProblem } from './schedule';
import { addLocalDays, atLocalTime, expandVisit, parseLocalDate, seriesBounds, stampSchedule, upsertException } from './recurrence';
import { cachedBusySlotProblem } from './providerBusy';
import { visitsWithBusySlots } from './providerIdentity';
import { providerBusySlotsFor } from './providerBusy';
import { formatRange, uid } from './time';
import { saveHouseIssue, saveKbProposal, savePayRecord, saveProviderVisit, saveReimbursement } from './providerRemote';
import { confirmationRevoke } from './confirmVisit';
import { saveMessageProposal } from './homeMessages';
import type {
  AppNotification,
  Appointment,
  Audience,
  InviteProfile,
  CategoryId,
  KbImage,
  HouseIssue,
  IssueKind,
  IssueStatus,
  IssueUrgency,
  KbItem,
  Message,
  MessageCard,
  MessageMedia,
  PaymentStatus,
  PayMethod,
  Provider,
  ReactionEmoji,
  Reimbursement,
  Thread,
  Persona,
  Proposal,
  SpKind,
  State,
  OccurrenceException,
  Visit,
  VisitProof,
} from './types';
import { ALEX_ID, clients, freshState, loadState, providerById, setLiveProviders, STORAGE_KEY } from '../data/load';
import { ensureHomeRepo } from './myHome';
import { normalizeHomeState } from './homeStateGuard';
import { canRemoveHomeEntries } from './homeRemoval';
import type { RoomGuide } from './rooms';
import type { EmergencyRecord } from './emergency';
import { readMeta, readMode } from './householdCache';
import { personNameLoaded, personNameNow } from './personName';
import { homeTimeZone } from './recurrence';
import { messageLengthProblem, revokeProviderAccess } from './homeMessages';
import { forgetHelperInvitesForProvider } from './magicInvite';
import { validateAppointment } from './calendar';
import {
  applyEventRequestDecision,
  applyTypedEventReply,
  localEventRequestMessage,
  publishEventVisit,
  respondEventRequestRemote,
} from './eventRequest';
import { duplicateProviderEmail, providerIdForSave, validateProvider, type ProviderDraft } from './providers';
import { STORAGE_FULL_COPY, tryStoreJson } from './storageWrite';
import { isSigningOut } from './signOutFlag';

type Updater = (state: State) => State;

export interface StoreApi {
  state: State;
  reset: () => void;
  setPersona: (persona: Persona, spId?: string) => void;
  dismissOffer: (messageId: string) => void;
  saveItem: (item: KbItem) => boolean;
  saveRooms: (rooms: RoomGuide[]) => boolean;
  saveEmergency: (rows: EmergencyRecord[]) => boolean;
  deleteItem: (id: string) => void;
  removeRoom: (id: string) => boolean;
  removeHouseholdMember: (id: string) => boolean;
  removeOneTimeNote: (id: string) => boolean;
  removeHouseIssue: (id: string) => boolean;
  removeVoiceNote: (id: string) => boolean;
  setAudience: (id: string, audience: Audience[]) => void;
  useAutoAudience: (id: string) => void;
  addImage: (id: string, image: KbImage) => 'added' | 'limit' | 'full';
  setImageSrc: (itemId: string, imageId: string, src: string) => boolean;
  setCaption: (itemId: string, imageId: string, caption: string) => void;
  removeImage: (itemId: string, imageId: string) => void;
  sendMessage: (threadId: string, body: string, extra?: { kind?: Message['kind']; media?: MessageMedia; card?: MessageCard }) => Message | null;
  reactToMessage: (messageId: string, emoji: ReactionEmoji) => void;
  markThreadSeen: (threadId: string) => void;
  saveAsHouseRule: (messageId: string, share?: 'thread' | 'all' | 'only_me') => string | null;
  checkInVisit: (visitId: string) => void;
  checkOutVisit: (visitId: string) => void;
  toggleVisitTask: (visitId: string, taskId: string, leave?: boolean) => void;
  addVisitProof: (visitId: string, proof: VisitProof) => void;
  flagHouseIssue: (input: { kind: IssueKind; room: string; urgency: IssueUrgency; note?: string; photoSrc?: string; mediaId?: string; visitId?: string }) => HouseIssue | null;
  setHouseIssueStatus: (issueId: string, status: IssueStatus) => void;
  submitReimbursement: (input: { amount: number; note: string; receiptSrc?: string; mediaId?: string }) => Reimbursement | null;
  reviewReimbursement: (id: string, action: 'approved' | 'declined' | 'paid') => void;
  recordPayHandoff: (input: { spId: string; amount: number; memo: string; method: PayMethod; visitId?: string; reimbursementId?: string }) => void;
  markDelivery: (rows: { id: string; pending: boolean; sendError: string }[]) => void;
  logSentText: (spId: string, body: string) => { threadId: string; messageId: string } | null;
  saveInstructionFromMessage: (messageId: string, draft: { title: string; category: CategoryId }) => string | null;
  bookVisit: (input: {
    spId: string;
    start: string;
    end: string;
    confirmToken?: string;
    confirmSummary?: string;
    confirmProfile?: InviteProfile;
  }) => { ok: true; visitId: string } | { ok: false; reason: string };
  requestTime: (input: { spId: string; start: string; end: string; note: string }) => Promise<string | null>;
  retryVisitSave: () => Promise<{ ok: true } | { ok: false; reason: string }>;
  visitSaveError: string;
  requestReschedule: (visitId: string, note: string) => string | null;
  proposeSlots: (messageId: string, slots: { start: string; end: string }[]) => boolean;
  acceptSlot: (
    messageId: string,
    index: number,
    confirm?: { token: string; summary: string; profile?: InviteProfile },
  ) => { ok: true; visitId: string } | { ok: false; reason: string };
  declineProposal: (messageId: string) => void;
  cancelVisit: (visitId: string) => void;
  markCompleted: (visitId: string) => void;
  saveFeedback: (visitId: string, feedback: { rating: number; comment: string; themes: string[] }) => void;
  requestPayment: (visitId: string) => void;
  setPaymentStatus: (visitId: string, status: PaymentStatus) => void;
  sendPacket: (input: { kind: SpKind; recipientName: string; note: string; itemIds: string[] }) => string;
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: () => void;
  addVoiceFeedback: (note: VoiceFeedback) => void;
  suggestKbNote: (input: { title: string; body: string; category: CategoryId; topic: string; clientId?: string }) => { ok: true; id: string } | { ok: false; reason: string };
  reviseKbNote: (id: string, input: { title: string; body: string; category: CategoryId; topic: string }) => { ok: true } | { ok: false; reason: string };
  decideKbNote: (
    id: string,
    action: 'approved' | 'changes_requested' | 'declined',
    edit: { title: string; body: string; category: CategoryId; topic: string; note: string },
  ) => { ok: true; itemId?: string } | { ok: false; reason: string };
  saveProvider: (draft: ProviderDraft) => { ok: true; id: string; provider: Provider } | { ok: false; reason: string };
  removeProvider: (spId: string) => void;
  saveAppointment: (input: Omit<Appointment, 'id' | 'createdAt'> & { id?: string }) => { ok: true; id: string } | { ok: false; reason: string };
  saveOccurrence: (input: { visitId: string; date: string; slotId: string; startDate: string; startTime: string; endTime: string; providerId: string }) => { ok: true } | { ok: false; reason: string };
  cancelOccurrence: (visitId: string, date: string, slotId: string) => { ok: true } | { ok: false; reason: string };
  deleteAppointment: (id: string) => void;
  respondToEventRequest: (visitId: string, action: 'confirm' | 'reject') => Promise<{ ok: true; status: 'pending' | 'confirmed' | 'rejected' } | { ok: false; reason: string }>;
  saveVisit: (input: {
    spId: string;
    start: string;
    end: string;
    confirmToken?: string;
    confirmSummary?: string;
    confirmProfile?: InviteProfile;
  }) => { ok: true; id: string } | { ok: false; reason: string };
  markInvited: (spId: string) => void;
  replaceState: (next: State) => void;
  updateState: (fn: (current: State) => State) => void;
}

export interface StoreBoot {
  initial?: State;
  storageKey?: string;
  fresh?: () => State;
  trackUpdates?: boolean;
  clientId?: string;
}

const StoreContext = createContext<StoreApi | null>(null);

function pushNote(state: State, note: Omit<AppNotification, 'id' | 'createdAt' | 'read'>): AppNotification[] {
  return [
    {
      id: uid('ntf'),
      createdAt: new Date().toISOString(),
      read: false,
      ...note,
    },
    ...state.notifications,
  ];
}

export function notificationsFor(state: State): AppNotification[] {
  return state.notifications
    .filter((note) =>
      state.persona === 'customer' ? note.persona === 'customer' : note.persona === 'provider' && note.spId === state.activeSpId,
    )
    .sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt));
}

export function StoreProvider({ children, boot }: { children: ReactNode; boot?: StoreBoot }) {
  const bootRef = useRef(boot);
  bootRef.current = boot;
  const [state, setState] = useState<State>(() => normalizeHomeState(ensureHomeRepo(ensurePhase4State(migrateAppointments(boot?.initial ?? loadState(), boot?.clientId ?? ALEX_ID), boot?.trackUpdates !== true), boot?.trackUpdates !== true)));
  const [visitSaveError, setVisitSaveError] = useState('');
  const failedSave = useRef<
    | { kind: 'visit'; visitId: string }
    | { kind: 'request'; visitId: string; input: { spId: string; start: string; end: string; note: string } }
    | { kind: 'decline'; visitId: string }
    | null
  >(null);
  const clearSaveError = () => {
    if (!failedSave.current) setVisitSaveError('');
  };
  const homeZone = () => homeTimeZone(readMeta()?.address, readMeta()?.timezone);
// TODO(NATIVE_APP_MIGRATION): LOCAL_CACHE_OPTIMIZATION — In-memory ref is the optimistic buffer for CTAs before the next home pull. Native app should apply mutations against server-confirmed state.
  const ref = useRef(state);
  ref.current = state;

// TODO(NATIVE_APP_MIGRATION): LOCAL_CACHE_OPTIMIZATION — React state is mirrored into localStorage on every change and treated as the working copy. Native app should persist through the platform store and treat the server as authoritative.
  const persisted = useRef(state);
  useEffect(() => {
    const key = bootRef.current?.storageKey ?? STORAGE_KEY;
    const durable = {
      ...state,
      items: state.items.map((item) => ({
        ...item,
        images: (item.images ?? []).map((image) => ({ ...image, src: persistableSrc(image.src) || (isDurablePhotoSrc(image.src) ? image.src : '') })),
      })),
      rooms: (state.rooms ?? []).map((room) => ({
        ...room,
        photo: persistableSrc(room.photo) || (isDurablePhotoSrc(room.photo) ? room.photo : ''),
        photos: room.photos?.map((photo) => ({
          ...photo,
          src: persistableSrc(photo.src) || (isDurablePhotoSrc(photo.src) ? photo.src : ''),
        })),
      })),
    };
    if (isSigningOut()) return;
    if (tryStoreJson(localStorage, key, durable)) {
      persisted.current = state;
      return;
    }
    if (persisted.current !== state) {
      ref.current = persisted.current;
      setState(persisted.current);
    }
  }, [state]);

  const api = useMemo<Omit<StoreApi, 'state' | 'visitSaveError'>>(() => {
    const update = (fn: Updater): boolean => {
      const prev = ref.current;
      const drafted = fn(prev);
      if (drafted === prev) return true;
      const next = normalizeHomeState(bootRef.current?.trackUpdates ? stampState(prev, drafted) : drafted);
      const key = bootRef.current?.storageKey ?? STORAGE_KEY;
      const durable = {
        ...next,
        items: next.items.map((item) => ({
          ...item,
          images: (item.images ?? []).map((image) => ({
            ...image,
            src: persistableSrc(image.src) ? image.src : isDurablePhotoSrc(image.src) ? image.src : '',
          })),
        })),
        rooms: (next.rooms ?? []).map((room) => ({
          ...room,
          photo: persistableSrc(room.photo) || (isDurablePhotoSrc(room.photo) ? room.photo : ''),
          photos: room.photos?.map((photo) => ({
            ...photo,
            src: persistableSrc(photo.src) || (isDurablePhotoSrc(photo.src) ? photo.src : ''),
          })),
        })),
      };
      if (isSigningOut()) return false;
      if (!tryStoreJson(localStorage, key, durable)) return false;
      persisted.current = next;
      ref.current = next;
      setState(next);
      return true;
    };
    const clientId = () => bootRef.current?.clientId ?? ALEX_ID;
    const ensureThread = (current: State, spId: string): { threads: Thread[]; thread: Thread } => {
      const existing = current.threads.find((row) => row.spId === spId);
      if (existing) return { threads: current.threads, thread: existing };
      const thread: Thread = { id: `thread-${spId}`, spId, clientId: clientId() };
      return { threads: [...current.threads, thread], thread };
    };
    const scheduleProblem = (visits: State['visits'], start: string, end: string, ignoreId?: string, spId?: string) => {
      const busy = spId ? cachedBusySlotProblem(spId, start, end) : null;
      if (busy) return busy;
      const id = clientId();
      const known = clients.some((client) => client.id === id);
      const withBusy = spId ? visitsWithBusySlots(visits, providerBusySlotsFor(spId), spId) : visits;
      if (!known) return overlapProblem(withBusy, start, end, ignoreId);
      return travelProblem(withBusy, clients, { start, end, clientId: id }, ignoreId);
    };

    return {
      reset: () => {
        const key = bootRef.current?.storageKey ?? STORAGE_KEY;
        localStorage.removeItem(key);
        void clearClips().catch(() => undefined);
        const next = bootRef.current?.fresh ? bootRef.current.fresh() : freshState();
        ref.current = next;
        setState(next);
      },
      replaceState: (next) => {
        if (isSigningOut()) return;
        const safe = normalizeHomeState(next);
        ref.current = safe;
        setState(safe);
      },
      updateState: (fn) => {
        update(fn);
      },
      setPersona: (persona, spId) => {
        update((current) => ({ ...current, persona, activeSpId: spId ?? current.activeSpId }));
      },
      dismissOffer: (messageId) => {
        update((current) =>
          current.dismissedOffers.includes(messageId)
            ? current
            : { ...current, dismissedOffers: [...current.dismissedOffers, messageId] },
        );
      },
      saveItem: (item) => {
        return update((current) => {
          const isPrivate = Boolean(item.providerIds && item.providerIds.length === 0);
          const audience = isPrivate
            ? []
            : item.audienceMode === 'auto'
              ? classify(item.category, itemText(item)).audience
              : normalizeAudience(item.audience);
          const nextItem = noteReadyToSave(noteForFutureProviders({ ...item, audience }));
          const exists = current.items.some((row) => row.id === item.id);
          return {
            ...current,
            items: exists ? current.items.map((row) => (row.id === item.id ? nextItem : row)) : [nextItem, ...current.items],
          };
        });
      },
      saveRooms: (rooms) => update((current) => ({ ...current, rooms })),
      saveEmergency: (rows) => update((current) => ({ ...current, emergency: rows })),
      deleteItem: (id) => {
        if (!canRemoveHomeEntries(ref.current.persona)) return;
        update((current) => ({ ...current, items: current.items.filter((item) => item.id !== id) }));
      },
      removeRoom: (id) => {
        if (!canRemoveHomeEntries(ref.current.persona)) return false;
        return update((current) => ({
          ...current,
          rooms: (current.rooms ?? []).filter((room) => room.id !== id),
        }));
      },
      removeHouseholdMember: (id) => {
        if (!canRemoveHomeEntries(ref.current.persona)) return false;
        return update((current) => ({
          ...current,
          householdMembers: (current.householdMembers ?? []).filter((member) => member.id !== id),
        }));
      },
      removeOneTimeNote: (id) => {
        if (!canRemoveHomeEntries(ref.current.persona)) return false;
        return update((current) => ({
          ...current,
          oneTimeNotes: (current.oneTimeNotes ?? []).filter((note) => note.id !== id),
        }));
      },
      removeHouseIssue: (id) => {
        if (!canRemoveHomeEntries(ref.current.persona)) return false;
        const currentIssue = (ref.current.issues ?? []).find((row) => row.id === id);
        if (!currentIssue) return false;
        const status = currentIssue.kind === 'restock' ? 'restocked' : 'resolved';
        const stored = update((current) => ({
          ...current,
          issues: (current.issues ?? []).filter((row) => row.id !== id),
        }));
        if (stored) void saveHouseIssue({ ...currentIssue, status, updatedAt: new Date().toISOString() }).catch(() => undefined);
        return stored;
      },
      removeVoiceNote: (id) => {
        if (!canRemoveHomeEntries(ref.current.persona)) return false;
        return update((current) => ({
          ...current,
          voiceNotes: (current.voiceNotes ?? []).filter((note) => note.id !== id),
        }));
      },
      setAudience: (id, audience) => {
        update((current) => ({
          ...current,
          items: current.items.map((item) =>
            item.id === id ? { ...item, audienceMode: 'override', audience: normalizeAudience(audience) } : item,
          ),
        }));
      },
      useAutoAudience: (id) => {
        update((current) => ({
          ...current,
          items: current.items.map((item) =>
            item.id === id
              ? { ...item, audienceMode: 'auto', audience: classify(item.category, itemText(item)).audience }
              : item,
          ),
        }));
      },
      addImage: (id, image) => {
        const item = ref.current.items.find((row) => row.id === id);
        if (!item || item.images.length >= 6) return 'limit';
        const stored = update((current) => ({
          ...current,
          items: current.items.map((row) => (row.id === id ? { ...row, images: [...row.images, image] } : row)),
        }));
        return stored ? 'added' : 'full';
      },
      setImageSrc: (itemId, imageId, src) => {
        return update((current) => ({
          ...current,
          items: current.items.map((item) =>
            item.id === itemId
              ? { ...item, images: item.images.map((image) => (image.id === imageId ? { ...image, src } : image)) }
              : item,
          ),
        }));
      },
      setCaption: (itemId, imageId, caption) => {
        update((current) => ({
          ...current,
          items: current.items.map((item) =>
            item.id === itemId
              ? { ...item, images: item.images.map((image) => (image.id === imageId ? { ...image, caption } : image)) }
              : item,
          ),
        }));
      },
      removeImage: (itemId, imageId) => {
        update((current) => ({
          ...current,
          items: current.items.map((item) =>
            item.id === itemId ? { ...item, images: item.images.filter((image) => image.id !== imageId) } : item,
          ),
        }));
      },
      sendMessage: (threadId, body, extra) => {
        const text = body.trim() || extra?.media?.transcript?.trim() || extra?.card?.title || (extra?.kind === 'photo' ? 'Photo' : extra?.kind === 'voice' ? 'Voice memo' : '');
        if (!text || messageLengthProblem(text)) return null;
        const id = uid('msg');
        let saved = false;
        update((current) => {
          let threads = current.threads;
          let thread = threads.find((row) => row.id === threadId);
          if (!thread) {
            const spId = threadId.startsWith('thread-') ? threadId.slice('thread-'.length) : '';
            if (!current.providers.some((provider) => provider.id === spId)) return current;
            thread = { id: threadId, spId, clientId: clientId() };
            threads = [...threads, thread];
          }
          saved = true;
          const from = current.persona === 'customer' ? 'customer' : 'provider';
          const authorName = from === 'provider'
            ? (current.providers.find((row) => row.id === thread.spId)?.name || 'Provider')
            : 'Owner';
          const message: Message = {
            id,
            threadId: thread.id,
            from,
            authorName,
            body: text,
            createdAt: new Date().toISOString(),
            pending: readMode() === 'home' ? true : undefined,
            kind: extra?.kind,
            media: extra?.media,
            card: extra?.card,
          };
          const spId = thread.spId;
          const provider = providerById(spId);
          const note =
            from === 'customer'
              ? {
                  persona: 'provider' as const,
                  spId,
                  title: `New message from ${residentLabelNow()}`,
                  body: clip(text),
                  href: `/messages/${threadId}`,
                }
              : {
                  persona: 'customer' as const,
                  title: `New message from ${provider?.name ?? 'your provider'}`,
                  body: clip(text),
                  href: `/messages/${threadId}`,
                };
          const next = { ...current, threads, messages: [...current.messages, message], notifications: pushNote(current, note) };
          return readMode() === 'home' ? next : applyTypedEventReply(next, thread.id, text);
        });
        return saved ? ref.current.messages.find((row) => row.id === id) ?? null : null;
      },
      markDelivery: (rows) => {
        if (!rows.length) return;
        const byId = new Map(rows.map((row) => [row.id, row]));
        update((current) => ({
          ...current,
          messages: current.messages.map((message) => {
            const row = byId.get(message.id);
            if (!row) return message;
            if (message.pending === row.pending && (message.sendError ?? '') === row.sendError) return message;
            return { ...message, pending: row.pending, sendError: row.sendError || undefined };
          }),
        }));
      },
      logSentText: (spId, body) => {
        const text = body.trim();
        if (!text || !ref.current.providers.some((provider) => provider.id === spId)) return null;
        const messageId = uid('msg');
        let threadId = `thread-${spId}`;
        update((current) => {
          const ensured = ensureThread(current, spId);
          threadId = ensured.thread.id;
          return {
            ...current,
            threads: ensured.threads,
            messages: [
              ...current.messages,
              { id: messageId, threadId: ensured.thread.id, from: 'customer' as const, body: text, createdAt: new Date().toISOString() },
            ],
          };
        });
        return { threadId, messageId };
      },
      saveInstructionFromMessage: (messageId, draft) => {
        const id = uid('kb');
        let saved = false;
        update((current) => {
          const message = current.messages.find((row) => row.id === messageId);
          if (!message || message.savedAsKbItemId) return current;
          const thread = current.threads.find((row) => row.id === message.threadId);
          const title = draft.title.trim() || message.body;
          const item: KbItem = {
            id,
            title,
            body: message.body,
            category: draft.category,
            audienceMode: 'auto',
            audience: classify(draft.category, `${title}\n${message.body}`).audience,
            images: [],
            createdAt: new Date().toISOString(),
            source: thread ? { messageId, threadId: thread.id, spId: thread.spId } : undefined,
          };
          saved = true;
          return {
            ...current,
            items: [item, ...current.items],
            messages: current.messages.map((row) => (row.id === messageId ? { ...row, savedAsKbItemId: id } : row)),
          };
        });
        return saved ? id : null;
      },
      bookVisit: (input) => {
        const provider = providerById(input.spId);
        if (!provider?.bookable) return { ok: false, reason: 'This provider isn’t taking new visits.' };
        if (readMode() === 'home' && personNameLoaded() && !personNameNow()) return { ok: false, reason: 'Add your name in My Profile before asking a provider to confirm.' };
        let result: { ok: true; visitId: string } | { ok: false; reason: string } = {
          ok: false,
          reason: 'That time isn’t open.',
        };
        let bookedId = '';
        update((current) => {
          const problem = scheduleProblem(
            current.visits.filter((visit) => visit.spId === input.spId),
            input.start,
            input.end,
            undefined,
            input.spId,
          );
          if (problem) {
            result = { ok: false, reason: problem };
            return current;
          }
          if (+new Date(input.end) < Date.now() || +new Date(input.start) < Date.now()) {
            result = { ok: false, reason: 'That time has already passed.' };
            return current;
          }
          const visit = {
            ...makeVisit(input.spId, input.start, input.end, provider.rate, clientId(), undefined, input.confirmToken, input.confirmSummary, input.confirmProfile),
            kind: 'booking' as const,
            eventStatus: 'pending' as const,
            confirmStatus: 'awaiting' as const,
            status: 'awaiting' as const,
            tzOffsetMinutes: stampSchedule('', new Date(), homeZone()).tzOffsetMinutes,
            timezone: homeZone(),
            scheduleDate: `${new Date(input.start).getFullYear()}-${`${new Date(input.start).getMonth() + 1}`.padStart(2, '0')}-${`${new Date(input.start).getDate()}`.padStart(2, '0')}`,
          };
          result = { ok: true, visitId: visit.id };
          bookedId = visit.id;
          return {
            ...current,
            visits: [...current.visits, visit],
            notifications: pushNote(current, {
              persona: 'provider',
              spId: input.spId,
              title: visit.status === 'awaiting' ? 'Waiting on confirmation' : `${residentLabelNow()} booked a visit`,
              body: formatRange(input.start, input.end),
              href: `/visits/${visit.id}`,
            }),
          };
        });
        if (bookedId) {
          const saved = ref.current.visits.find((row) => row.id === bookedId);
          if (saved?.spId && saved.eventStatus === 'pending') {
            if (readMode() !== 'home') {
              update((current) => {
                const ensured = ensureThread(current, saved.spId);
                if (current.messages.some((message) => message.id === `er-${saved.id}`)) {
                  return { ...current, threads: ensured.threads };
                }
                return {
                  ...current,
                  threads: ensured.threads,
                  messages: [...current.messages, localEventRequestMessage(saved, ensured.thread.id, current.providers.find((row) => row.id === saved.spId)?.name)],
                };
              });
            } else {
              void publishEventVisit(saved).then((refused) => {
                clearSaveError();
                if (refused.length) update((current) => markAccessRefused(current, refused, { [saved.id]: visitRefusalKey(saved) }));
              }).catch((caught: unknown) => {
                failedSave.current = { kind: 'visit', visitId: saved.id };
                setVisitSaveError(caught instanceof Error ? caught.message : 'Could not save that visit. Try again.');
              });
            }
          }
        }
        return result;
      },
      requestTime: async (input) => {
        if (!ref.current.providers.some((provider) => provider.id === input.spId)) return null;
        const visit = {
          ...makeVisit(input.spId, input.start, input.end, providerById(input.spId)?.rate ?? 0, clientId()),
          kind: 'booking' as const,
          eventStatus: 'pending' as const,
          confirmStatus: 'awaiting' as const,
          status: 'awaiting' as const,
          notes: input.note.trim(),
        };
        let threadId = '';
        update((current) => {
          const ensured = ensureThread(current, input.spId);
          threadId = ensured.thread.id;
          return {
            ...current,
            visits: current.visits.some((row) => row.id === visit.id) ? current.visits : [...current.visits, visit],
            threads: ensured.threads,
            messages: current.messages.some((message) => message.id === `er-${visit.id}`)
              ? current.messages
              : [...current.messages, localEventRequestMessage(visit, ensured.thread.id, current.providers.find((row) => row.id === visit.spId)?.name)],
            notifications: pushNote(current, {
              persona: 'provider',
              spId: input.spId,
              title: `${residentLabelNow()} requested a time`,
              body: formatRange(input.start, input.end),
              href: `/messages/${ensured.thread.id}`,
            }),
          };
        });
        if (readMode() === 'home') {
          const meta = readMeta();
          if (!meta?.homeId) {
            failedSave.current = { kind: 'request', visitId: visit.id, input };
            setVisitSaveError('The home backup has not finished. Try again.');
            update((current) => ({
              ...current,
              visits: current.visits.map((row) => (row.id === visit.id ? { ...row, requestFailed: true } : row)),
              messages: current.messages.map((message) => (
                message.id === `er-${visit.id}`
                  ? { ...message, pending: false, sendError: 'Could not send that request. Try again.' }
                  : message
              )),
            }));
            return null;
          }
          const { supabase } = await import('./supabaseClient');
          const { data, error } = await supabase.rpc('request_provider_time', {
            p_home_id: meta.homeId,
            p_sp_id: input.spId,
            p_start: input.start,
            p_end: input.end,
            p_note: input.note,
            p_visit_id: visit.id,
          });
          if (error) {
            failedSave.current = { kind: 'request', visitId: visit.id, input };
            setVisitSaveError(error.message || 'Could not send that request. Try again.');
            update((current) => ({
              ...current,
              visits: current.visits.map((row) => (row.id === visit.id ? { ...row, requestFailed: true } : row)),
              messages: current.messages.map((message) => (
                message.id === `er-${visit.id}`
                  ? { ...message, pending: false, sendError: error.message || 'Could not send that request. Try again.' }
                  : message
              )),
            }));
            return null;
          }
          failedSave.current = null;
          setVisitSaveError('');
          update((current) => ({
            ...current,
            visits: current.visits.map((row) => (row.id === visit.id ? { ...row, requestFailed: undefined } : row)),
            messages: current.messages.map((message) => (
              message.id === `er-${visit.id}` ? { ...message, pending: false, sendError: undefined } : message
            )),
          }));
          const row = data as { messageId?: string } | null;
          return row?.messageId ?? `er-${visit.id}`;
        }
        return threadId ? `er-${visit.id}` : null;
      },
      requestReschedule: (visitId, note) => {
        const existing = ref.current.messages.find(
          (message) =>
            message.proposal?.visitId === visitId &&
            (message.proposal.status === 'pending' || message.proposal.status === 'proposed'),
        );
        if (existing) return existing.id;
        const visit = ref.current.visits.find((row) => row.id === visitId);
        if (!visit || (visit.status !== 'scheduled' && visit.status !== 'awaiting')) return null;
        if (!ref.current.providers.some((provider) => provider.id === visit.spId)) return null;
        const id = uid('msg');
        const body = note.trim() || `Can we move ${formatRange(visit.start, visit.end)}?`;
        update((current) => {
          const ensured = ensureThread(current, visit.spId);
          return {
            ...current,
            threads: ensured.threads,
            messages: [
              ...current.messages,
              {
                id,
                threadId: ensured.thread.id,
                from: 'customer' as const,
                body,
                createdAt: new Date().toISOString(),
                pending: true,
                proposal: { kind: 'reschedule' as const, status: 'pending' as const, visitId, slots: [] },
              },
            ],
            notifications: pushNote(current, {
              persona: 'provider',
              spId: visit.spId,
              title: `${residentLabelNow()} asked to reschedule`,
              body: formatRange(visit.start, visit.end),
              href: `/messages/${ensured.thread.id}`,
            }),
          };
        });
        return id;
      },
      proposeSlots: (messageId, slots) => {
        if (!slots.length) return false;
        let ok = false;
        update((current) => {
          const message = current.messages.find((row) => row.id === messageId);
          if (!message?.proposal) return current;
          if (message.proposal.status === 'accepted' || message.proposal.status === 'declined') return current;
          const thread = current.threads.find((row) => row.id === message.threadId);
          const provider = thread ? providerById(thread.spId) : undefined;
          ok = true;
          const proposal: Proposal = { ...message.proposal, status: 'proposed', slots };
          const previousProposal = message.proposal;
          void saveMessageProposal(messageId, proposal).catch((caught: unknown) => {
            update((latest) => ({
              ...latest,
              messages: latest.messages.map((row) => (row.id === messageId ? { ...row, proposal: previousProposal } : row)),
            }));
            window.dispatchEvent(new CustomEvent('homebook:thread-error', {
              detail: caught instanceof Error ? caught.message : 'The proposal could not be saved.',
            }));
          });
          return {
            ...current,
            messages: current.messages.map((row) => (row.id === messageId ? { ...row, proposal } : row)),
            notifications: pushNote(current, {
              persona: 'customer',
              title: `${provider?.name ?? 'Your provider'} sent other times`,
              body: slots.map((slot) => formatRange(slot.start, slot.end)).join(' · '),
              href: `/messages/${message.threadId}`,
            }),
          };
        });
        return ok;
      },
      acceptSlot: (messageId, index, confirm) => {
        let result: { ok: true; visitId: string } | { ok: false; reason: string } = {
          ok: false,
          reason: 'That proposal is no longer open.',
        };
        update((current) => {
          const message = current.messages.find((row) => row.id === messageId);
          const slot = message?.proposal?.slots[index];
          if (!message?.proposal || !slot) return current;
          if (message.proposal.status !== 'pending' && message.proposal.status !== 'proposed') return current;
          const thread = current.threads.find((row) => row.id === message.threadId);
          if (!thread) return current;
          const provider = current.providers.find((row) => row.id === thread.spId) ?? providerById(thread.spId);
          if (!provider) return current;
          const ignoreId = message.proposal.kind === 'reschedule' ? message.proposal.visitId : undefined;
          const problem = scheduleProblem(
            current.visits.filter((visit) => visit.spId === thread.spId),
            slot.start,
            slot.end,
            ignoreId,
            thread.spId,
          );
          if (problem) {
            result = { ok: false, reason: problem };
            return current;
          }
          let visits = current.visits;
          let visitId = message.proposal.visitId ?? uid('visit');
          if (message.proposal.kind === 'reschedule' && message.proposal.visitId) {
            visitId = message.proposal.visitId;
            visits = visits.map((visit) =>
              visit.id === visitId
                ? {
                    ...visit,
                    start: slot.start,
                    end: slot.end,
                    status: confirm?.token ? 'awaiting' : 'scheduled',
                    confirmToken: confirm?.token,
                    confirmSummary: confirm?.summary,
                    confirmProfile: confirm?.profile,
                  }
                : visit,
            );
          } else {
            visits = [...visits, {
              ...makeVisit(thread.spId, slot.start, slot.end, Number(provider.rate) || current.visits.find((visit) => visit.spId === thread.spId && visit.amount)?.amount || 0, clientId(), visitId, confirm?.token, confirm?.summary, confirm?.profile),
              kind: 'booking' as const,
              eventStatus: 'pending' as const,
              confirmStatus: 'awaiting' as const,
              status: 'awaiting' as const,
            }];
          }
          const actor = current.persona === 'customer' ? residentLabelNow() : provider.name.split(' ')[0];
          const note =
            current.persona === 'customer'
              ? {
                  persona: 'provider' as const,
                  spId: thread.spId,
                  title: `${actor} accepted a time`,
                  body: formatRange(slot.start, slot.end),
                  href: `/visits/${visitId}`,
                }
              : {
                  persona: 'customer' as const,
                  title: `${actor} accepted a time`,
                  body: formatRange(slot.start, slot.end),
                  href: `/visits/${visitId}`,
                };
          result = { ok: true, visitId };
          const accepted = { ...message.proposal!, status: 'accepted' as const, chosen: index, visitId };
          const previousProposal = message.proposal;
          const previousVisit = current.visits.find((visit) => visit.id === visitId);
          void saveMessageProposal(messageId, accepted).catch((caught: unknown) => {
            update((latest) => ({
              ...latest,
              visits: previousVisit
                ? latest.visits.map((visit) => (visit.id === visitId ? previousVisit : visit))
                : latest.visits.filter((visit) => visit.id !== visitId),
              messages: latest.messages.map((row) => (row.id === messageId ? { ...row, proposal: previousProposal } : row)),
            }));
            window.dispatchEvent(new CustomEvent('homebook:thread-error', {
              detail: caught instanceof Error ? caught.message : 'The proposal could not be saved.',
            }));
          });
          const savedVisit = visits.find((visit) => visit.id === visitId);
          if (savedVisit) void saveProviderVisit(savedVisit).catch(() => undefined);
          return {
            ...current,
            visits,
            messages: current.messages.map((row) =>
              row.id === messageId
                ? { ...row, proposal: accepted }
                : row,
            ),
            notifications: pushNote(current, note),
          };
        });
        return result;
      },
      declineProposal: (messageId) => {
        update((current) => {
          const message = current.messages.find((row) => row.id === messageId);
          if (!message?.proposal || message.proposal.status === 'accepted') return current;
          const thread = current.threads.find((row) => row.id === message.threadId);
          const provider = thread ? providerById(thread.spId) : undefined;
          const note =
            current.persona === 'customer'
              ? {
                  persona: 'provider' as const,
                  spId: thread?.spId,
                  title: `${residentLabelNow()} declined the proposed times`,
                  body: clip(message.body),
                  href: `/messages/${message.threadId}`,
                }
              : {
                  persona: 'customer' as const,
                  title: `${provider?.name ?? 'Your provider'} declined the request`,
                  body: clip(message.body),
                  href: `/messages/${message.threadId}`,
                };
          const previousProposal = message.proposal;
          if (message.proposal) void saveMessageProposal(messageId, { ...message.proposal, status: 'declined' }).catch((caught: unknown) => {
            update((latest) => ({
              ...latest,
              messages: latest.messages.map((row) => (row.id === messageId ? { ...row, proposal: previousProposal } : row)),
            }));
            window.dispatchEvent(new CustomEvent('homebook:thread-error', {
              detail: caught instanceof Error ? caught.message : 'The proposal could not be saved.',
            }));
          });
          return {
            ...current,
            messages: current.messages.map((row) =>
              row.id === messageId && row.proposal ? { ...row, proposal: { ...row.proposal, status: 'declined' } } : row,
            ),
            notifications: pushNote(current, note),
          };
        });
      },
      cancelVisit: (visitId) => {
        update((current) => {
          const visit = current.visits.find((row) => row.id === visitId);
          if (!visit || visit.status === 'cancelled') return current;
          const provider = providerById(visit.spId);
          const note =
            current.persona === 'customer'
              ? {
                  persona: 'provider' as const,
                  spId: visit.spId,
                  title: `${residentLabelNow()} cancelled a visit`,
                  body: formatRange(visit.start, visit.end),
                  href: `/visits/${visitId}`,
                }
              : {
                  persona: 'customer' as const,
                  title: `${provider?.name ?? 'Your provider'} cancelled a visit`,
                  body: formatRange(visit.start, visit.end),
                  href: `/visits/${visitId}`,
                };
          const providerDecline = current.persona === 'provider' && (visit.eventStatus === 'pending' || visit.confirmStatus === 'awaiting' || visit.status === 'awaiting');
          return {
            ...current,
            visits: current.visits.map((row) => (
              row.id === visitId
                ? providerDecline
                  ? { ...row, eventStatus: 'rejected' as const, confirmStatus: 'no' as const, status: row.status === 'completed' ? row.status : 'scheduled', updatedAt: new Date().toISOString() }
                  : visitAfterWholeCancel(row, new Date().toISOString())
                : row
            )),
            notifications: pushNote(current, note),
          };
        });
        const visit = ref.current.visits.find((row) => row.id === visitId);
        if (visit) {
          const meta = readMeta();
          if (ref.current.persona === 'provider' && meta?.homeId && readMode() === 'home') {
            void import('./supabaseClient').then(({ supabase }) => supabase.rpc('provider_decline_visit', {
              p_home_id: meta.homeId,
              p_visit_id: visitId,
              p_as_provider: true,
            })).then(({ error }) => {
              if (error) {
                failedSave.current = { kind: 'decline', visitId };
                setVisitSaveError(error.message || 'Could not record that decline. Try again.');
              } else if (failedSave.current?.kind === 'decline' && failedSave.current.visitId === visitId) {
                failedSave.current = null;
                setVisitSaveError('');
              } else {
                clearSaveError();
              }
            }).catch((caught: unknown) => {
              failedSave.current = { kind: 'decline', visitId };
              setVisitSaveError(caught instanceof Error ? caught.message : 'Could not record that decline. Try again.');
            });
          } else {
            void saveProviderVisit({ ...visit, status: 'cancelled' }).catch((caught: unknown) => {
              failedSave.current = { kind: 'visit', visitId };
              setVisitSaveError(caught instanceof Error ? caught.message : 'Could not cancel that visit. Try again.');
            });
            void confirmationRevoke(visitId).catch((caught: unknown) => {
              setVisitSaveError(caught instanceof Error ? caught.message : 'Could not cancel that visit. Try again.');
            });
          }
        }
      },
      markCompleted: (visitId) => {
        update((current) => ({
          ...current,
          visits: current.visits.map((visit) =>
            visit.id === visitId && visit.status === 'scheduled' && visit.eventStatus !== 'rejected' && visit.confirmStatus !== 'no'
              ? { ...visit, status: 'completed', updatedAt: new Date().toISOString() }
              : visit,
          ),
        }));
        const visit = ref.current.visits.find((row) => row.id === visitId);
        if (visit) void saveProviderVisit(visit).catch(() => undefined);
      },
      saveFeedback: (visitId, feedback) => {
        update((current) => {
          const visit = current.visits.find((row) => row.id === visitId);
          if (!visit) return current;
          return {
            ...current,
            visits: current.visits.map((row) =>
              row.id === visitId
                ? {
                    ...row,
                    status: 'completed',
                    updatedAt: new Date().toISOString(),
                    feedback: { ...feedback, createdAt: new Date().toISOString() },
                  }
                : row,
            ),
            notifications: pushNote(current, {
              persona: 'provider',
              spId: visit.spId,
              title: `${residentLabelNow()} left feedback`,
              body: feedback.comment ? clip(feedback.comment) : `${feedback.rating} stars`,
              href: `/visits/${visitId}`,
            }),
          };
        });
        const visit = ref.current.visits.find((row) => row.id === visitId);
        if (visit) void saveProviderVisit(visit).catch(() => undefined);
      },
      requestPayment: (visitId) => {
        update((current) => {
          const visit = current.visits.find((row) => row.id === visitId);
          if (!visit) return current;
          const provider = providerById(visit.spId);
          return {
            ...current,
            visits: current.visits.map((row) =>
              row.id === visitId ? { ...row, paymentStatus: row.paymentStatus === 'paid' ? 'paid' : 'requested', updatedAt: new Date().toISOString() } : row,
            ),
            notifications: pushNote(current, {
              persona: 'customer',
              title: `${provider?.name ?? 'Your provider'} requested payment`,
              body: `${moneyish(visit.amount)} · ${formatRange(visit.start, visit.end)}`,
              href: `/visits/${visitId}`,
            }),
          };
        });
        const visit = ref.current.visits.find((row) => row.id === visitId);
        if (visit) void saveProviderVisit(visit).catch(() => undefined);
      },
      setPaymentStatus: (visitId, status) => {
        update((current) => {
          const visit = current.visits.find((row) => row.id === visitId);
          if (!visit) return current;
          const provider = providerById(visit.spId);
          const notifications =
            status === 'paid'
              ? pushNote(current, {
                  persona: 'customer',
                  title: `${provider?.name ?? 'Your provider'} marked a visit paid`,
                  body: formatRange(visit.start, visit.end),
                  href: `/visits/${visitId}`,
                })
              : current.notifications;
          return {
            ...current,
            visits: current.visits.map((row) => (row.id === visitId ? { ...row, paymentStatus: status, updatedAt: new Date().toISOString() } : row)),
            notifications,
          };
        });
        const visit = ref.current.visits.find((row) => row.id === visitId);
        if (visit) void saveProviderVisit(visit).catch(() => undefined);
      },
      sendPacket: (input) => {
        const id = uid('packet');
        update((current) => ({
          ...current,
          sentPackets: [
            {
              id,
              kind: input.kind,
              recipientName: input.recipientName.trim(),
              note: input.note.trim(),
              itemIds: input.itemIds,
              createdAt: new Date().toISOString(),
            },
            ...current.sentPackets,
          ],
          notifications: pushNote(current, {
            persona: 'customer',
            title: `Packet saved on this phone for ${input.recipientName.trim()}`,
            body: input.note.trim() || 'Nothing was sent. It stays on this phone.',
            href: '/share',
          }),
        }));
        return id;
      },
      markNotificationRead: (id) => {
        update((current) => ({
          ...current,
          notifications: current.notifications.map((note) => (note.id === id ? { ...note, read: true } : note)),
        }));
      },
      markAllNotificationsRead: () => {
        update((current) => {
          const visible = new Set(notificationsFor(current).map((note) => note.id));
          return {
            ...current,
            notifications: current.notifications.map((note) => (visible.has(note.id) ? { ...note, read: true } : note)),
          };
        });
      },
      addVoiceFeedback: (note) => {
        update((current) => {
          const provider = providerById(note.spId);
          return {
            ...current,
            voiceNotes: appendVoiceFeedback(current.voiceNotes, note),
            notifications: pushNote(current, {
              persona: 'provider',
              spId: note.spId,
              title: `${residentLabelNow()} left a voice note`,
              body: `${provider?.name ?? 'A provider'} · ${clip(note.transcript)}`,
              href: `/providers/${note.spId}`,
            }),
          };
        });
      },
      suggestKbNote: (input) => {
        const id = uid('kbp');
        const built = submitKbProposal({
          ...input,
          id,
          eventId: uid('kbe'),
          spId: ref.current.activeSpId,
          clientId: input.clientId || clientId(),
          now: new Date(),
        });
        if (!built.ok) return built;
        update((current) => {
          const provider = providerById(current.activeSpId);
          return {
            ...current,
            kbProposals: [built.proposal, ...current.kbProposals],
            notifications: pushNote(current, {
              persona: 'customer',
              title: 'Pending from providers',
              body: `${provider?.name ?? 'A provider'} suggested “${built.proposal.title}”`,
              href: '/knowledge/proposals',
            }),
          };
        });
        const proposal = ref.current.kbProposals.find((row) => row.id === id);
        if (proposal) void saveKbProposal(proposal).catch(() => undefined);
        return { ok: true, id };
      },
      reviseKbNote: (id, input) => {
        const current = ref.current.kbProposals.find((proposal) => proposal.id === id);
        if (!current) return { ok: false, reason: 'That suggestion is gone.' };
        const built = reviseKbProposal(current, { ...input, eventId: uid('kbe'), now: new Date() });
        if (!built.ok) return built;
        update((state) => ({
          ...state,
          kbProposals: state.kbProposals.map((proposal) => (proposal.id === id ? built.proposal : proposal)),
          notifications: pushNote(state, {
            persona: 'customer',
            title: 'Pending from providers',
            body: `${providerById(built.proposal.spId)?.name ?? 'A provider'} updated “${built.proposal.title}”`,
            href: '/knowledge/proposals',
          }),
        }));
        return { ok: true };
      },
      decideKbNote: (id, action, edit) => {
        const current = ref.current.kbProposals.find((proposal) => proposal.id === id);
        if (!current) return { ok: false, reason: 'That suggestion is gone.' };
        const now = new Date();
        const eventId = uid('kbe');
        if (action === 'approved') {
          if (current.publishedItemId && ref.current.items.some((item) => item.id === current.publishedItemId)) {
            return { ok: true, itemId: current.publishedItemId };
          }
          const built = approveKbProposal(current, edit, now, { eventId, itemId: uid('kb') });
          if (!built.ok) return built;
          update((state) => ({
            ...state,
            items: state.items.some((item) => item.id === built.item.id || (item.title === built.item.title && item.body === built.item.body))
              ? state.items
              : [built.item, ...state.items],
            kbProposals: state.kbProposals.map((proposal) => (proposal.id === id ? built.proposal : proposal)),
            notifications: pushNote(state, {
              persona: 'provider',
              spId: current.spId,
              title: `${residentLabelNow()} published your note`,
              body: built.item.title,
              href: `/knowledge/${built.item.id}`,
            }),
          }));
          void saveKbProposal(built.proposal).catch(() => undefined);
          return { ok: true, itemId: built.item.id };
        }
        const built = action === 'declined' ? declineKbProposal(current, edit.note, now, eventId) : requestKbChanges(current, edit.note, now, eventId);
        if (!built.ok) return built;
        update((state) => ({
          ...state,
          kbProposals: state.kbProposals.map((proposal) => (proposal.id === id ? built.proposal : proposal)),
          notifications: pushNote(state, {
            persona: 'provider',
            spId: current.spId,
            title: action === 'declined' ? `${residentLabelNow()} declined a note` : `${residentLabelNow()} asked for a change`,
            body: edit.note.trim() || built.proposal.title,
            href: `/sp/clients/${current.clientId}`,
          }),
        }));
        void saveKbProposal(built.proposal).catch(() => undefined);
        return { ok: true };
      },
      saveProvider: (draft) => {
        const built = validateProvider(draft, new Date(), { requireContact: !draft.id, requireRate: !draft.id });
        if (!built.ok) return built;
        const revivedId = providerIdForSave(ref.current.providers, built.provider.email ?? '', draft.id, built.provider.phone ?? '');
        const existing = revivedId ? ref.current.providers.find((provider) => provider.id === revivedId) : undefined;
        const duplicate = duplicateProviderEmail(ref.current.providers, built.provider.email ?? '', existing?.id);
        if (duplicate) return { ok: false, reason: `${duplicate.name} already uses that email.` };
        const provider = existing
          ? {
              ...existing,
              name: built.provider.name,
              trade: built.provider.trade,
              kind: built.provider.kind,
              kinds: built.provider.kinds,
              phone: built.provider.phone,
              company: built.provider.company,
              email: built.provider.email,
              website: built.provider.website,
              serviceArea: built.provider.serviceArea,
              preferredContact: built.provider.preferredContact,
              notes: built.provider.notes,
              language: built.provider.language ?? existing.language,
              rate: built.provider.rate || existing.rate,
              photo: built.provider.photo ?? existing.photo,
              bio: built.provider.bio || existing.bio,
              durationMin: built.provider.durationMin || existing.durationMin,
              slotTemplates: built.provider.slotTemplates?.length ? built.provider.slotTemplates : existing.slotTemplates,
              venmo: built.provider.venmo || existing.venmo,
              zelle: built.provider.zelle || existing.zelle,
              accountUserId: built.provider.accountUserId ?? existing.accountUserId,
              active: true,
              removedAt: undefined,
              leftAt: undefined,
              directoryHidden: undefined,
            }
          : built.provider;
        const stored = update((current) => ({
          ...current,
          providers: existing
            ? current.providers.map((row) => (row.id === provider.id ? provider : row))
            : [provider, ...current.providers],
        }));
        if (!stored) return { ok: false, reason: STORAGE_FULL_COPY };
        return { ok: true, id: provider.id, provider };
      },
      removeProvider: (spId) => {
        if (ref.current.persona === 'provider') return;
        const currentProvider = ref.current.providers.find((provider) => provider.id === spId);
        const removedAt = new Date().toISOString();
        update((current) => ({
          ...current,
          providers: current.providers.map((provider) => (
            provider.id === spId ? { ...provider, active: false, removedAt } : provider
          )),
        }));
        // In a shared home the server moves this provider's tasks. Moving them here too would push this device's
        // copy of each task over text another device may have saved since.
        if (!liveSharedHome()) update((current) => ({ ...current, items: settleTasks(current.items, current.providers, removedAt) }));
        if (currentProvider) forgetHelperInvitesForProvider(currentProvider);
        void revokeProviderAccess(spId);
      },
      saveAppointment: (input) => {
        const built = validateAppointment(input);
        if (!built.ok) return built;
        if (built.value.providerId && readMode() === 'home' && personNameLoaded() && !personNameNow()) {
          return { ok: false, reason: 'Add your name before asking a provider to confirm.' };
        }
        const id = input.id || uid('visit');
        const bounds = seriesBounds(
          built.value.date,
          built.value.startTime,
          built.value.endTime,
          built.value.recurrence,
          built.value.recurrenceSlots ?? [],
        );
        const stamp = stampSchedule(bounds.scheduleDate, new Date(), homeZone());
        if (built.value.providerId) {
          const draft = {
            id,
            start: bounds.start,
            end: bounds.end,
            recurrence: built.value.recurrence,
            recurrenceSlots: built.value.recurrenceSlots,
            scheduleDate: stamp.scheduleDate,
            status: 'scheduled' as const,
          };
          const horizonEnd = addLocalDays(parseLocalDate(built.value.date), built.value.recurrence === 'none' ? 1 : 112);
          const occurrences = expandVisit(draft, parseLocalDate(built.value.date), horizonEnd);
          const providerVisits = ref.current.visits.filter((visit) => visit.spId === built.value.providerId);
          for (const occurrence of occurrences) {
            const problem = scheduleProblem(providerVisits, occurrence.start, occurrence.end, id, built.value.providerId);
            if (problem) return { ok: false, reason: problem };
          }
        }
        update((current) => {
          const previous = current.visits.find((row) => row.id === id);
          const assigned = Boolean(built.value.providerId);
          const creating = !previous;
          const needsConfirm = creating && assigned;
          const decided = previous?.eventStatus === 'confirmed' || previous?.eventStatus === 'rejected';
          const scheduleChanged = Boolean(previous) && (
            previous?.start !== bounds.start
            || previous?.end !== bounds.end
            || previous?.spId !== (built.value.providerId || '')
            || previous?.recurrence !== built.value.recurrence
            || JSON.stringify(previous?.recurrenceSlots ?? []) !== JSON.stringify(built.value.recurrence === 'none' ? [] : built.value.recurrenceSlots ?? [])
          );
          const reopen = Boolean(decided && assigned && scheduleChanged);
          const row: Visit = {
            id,
            spId: built.value.providerId || '',
            clientId: clientId(),
            start: bounds.start,
            end: bounds.end,
            status: reopen || needsConfirm || (assigned && input.confirmToken)
              ? 'awaiting'
              : decided
                ? (previous?.status === 'completed' ? 'completed' : 'scheduled')
                : previous?.status === 'completed'
                  ? 'completed'
                  : previous?.status === 'awaiting'
                    ? 'awaiting'
                    : 'scheduled',
            paymentStatus: previous?.paymentStatus ?? 'unpaid',
            amount: previous?.amount ?? 0,
            title: built.value.title,
            location: built.value.location,
            notes: built.value.notes,
            recurrence: built.value.recurrence,
            recurrenceSlots: built.value.recurrence === 'none' ? undefined : built.value.recurrenceSlots,
            scheduleDate: stamp.scheduleDate,
            tzOffsetMinutes: stamp.tzOffsetMinutes,
            timezone: homeZone() || stamp.timezone,
            occurrenceExceptions: previous?.occurrenceExceptions,
            kind: built.value.recurrence !== 'none' ? 'recurring' : built.value.providerId ? 'booking' : 'adhoc',
            createdAt: previous?.createdAt ?? new Date().toISOString(),
            confirmToken: assigned ? (input.confirmToken ?? previous?.confirmToken) : undefined,
            confirmSummary: assigned ? (input.confirmSummary ?? previous?.confirmSummary) : undefined,
            confirmProfile: assigned ? (input.confirmProfile ?? previous?.confirmProfile) : undefined,
            confirmStatus: assigned
              ? (reopen || needsConfirm || input.confirmToken ? 'awaiting' : decided ? previous?.confirmStatus : previous?.confirmStatus)
              : undefined,
            eventStatus: assigned ? (creating || reopen ? (needsConfirm || reopen ? 'pending' : undefined) : previous?.eventStatus) : undefined,
            feedback: previous?.feedback,
            checkedInAt: previous?.checkedInAt,
            checkedOutAt: previous?.checkedOutAt,
            checklist: previous?.checklist,
            leaveChecklist: previous?.leaveChecklist,
            proof: previous?.proof,
            updatedAt: new Date().toISOString(),
            accessRefused: undefined,
            accessRefusedKey: undefined,
            accessAccepted: acceptedVisitSnapshot(previous),
          };
          return {
            ...current,
            visits: previous ? current.visits.map((item) => (item.id === id ? row : item)) : [row, ...current.visits],
            appointments: [],
          };
        });
        if (input.confirmToken) void confirmationRevoke(id).catch(() => undefined);
        const saved = ref.current.visits.find((row) => row.id === id);
        if (saved && readMode() === 'home') {
          void publishEventVisit(saved).then((refused) => {
            clearSaveError();
            if (refused.length) update((current) => markAccessRefused(current, refused, { [saved.id]: visitRefusalKey(saved) }));
          }).catch((caught: unknown) => {
            failedSave.current = { kind: 'visit', visitId: saved.id };
            setVisitSaveError(caught instanceof Error ? caught.message : 'Could not save that visit. Try again.');
          });
        }
        if (saved?.spId && saved.eventStatus === 'pending') {
          if (readMode() !== 'home') {
            update((current) => {
              const ensured = ensureThread(current, saved.spId);
              if (current.messages.some((message) => message.id === `er-${saved.id}`)) {
                return { ...current, threads: ensured.threads };
              }
              return {
                ...current,
                threads: ensured.threads,
                messages: [...current.messages, localEventRequestMessage(saved, ensured.thread.id, current.providers.find((row) => row.id === saved.spId)?.name)],
              };
            });
          } else {
            void publishEventVisit(saved).then((refused) => {
              clearSaveError();
              if (refused.length) update((current) => markAccessRefused(current, refused, { [saved.id]: visitRefusalKey(saved) }));
            }).catch((caught: unknown) => {
              failedSave.current = { kind: 'visit', visitId: saved.id };
              setVisitSaveError(caught instanceof Error ? caught.message : 'Could not save that visit. Try again.');
            });
          }
        }
        return { ok: true, id };
      },
      saveOccurrence: (input) => {
        const visit = ref.current.visits.find((row) => row.id === input.visitId);
        if (!visit) return { ok: false, reason: 'That event is no longer on the schedule.' };
        if (!/^\d{4}-\d{2}-\d{2}$/.test(input.startDate)) return { ok: false, reason: 'Choose a date.' };
        if (!/^\d{2}:\d{2}$/.test(input.startTime) || !/^\d{2}:\d{2}$/.test(input.endTime) || input.endTime <= input.startTime) {
          return { ok: false, reason: 'End time has to be after the start.' };
        }
        const start = atLocalTime(parseLocalDate(input.startDate), input.startTime).toISOString();
        const end = atLocalTime(parseLocalDate(input.startDate), input.endTime).toISOString();
        if (input.providerId) {
          const providerVisits = ref.current.visits.filter((row) => row.spId === input.providerId || (row.occurrenceExceptions ?? []).some((item) => item.spId === input.providerId));
          const problem = scheduleProblem(providerVisits, start, end, visit.id, input.providerId);
          if (problem) return { ok: false, reason: problem };
        }
        const exception: OccurrenceException = {
          date: input.date,
          slotId: input.slotId,
          start,
          end,
          spId: input.providerId,
        };
        update((current) => ({
          ...current,
          visits: current.visits.map((row) => row.id === visit.id ? {
            ...row,
            occurrenceExceptions: upsertException(row.occurrenceExceptions, exception),
            accessRefused: undefined,
            accessRefusedKey: undefined,
            accessAccepted: acceptedVisitSnapshot(row),
            updatedAt: new Date().toISOString(),
          } : row),
        }));
        return { ok: true };
      },
      cancelOccurrence: (visitId, date, slotId) => {
        const visit = ref.current.visits.find((row) => row.id === visitId);
        if (!visit) return { ok: false, reason: 'That event is no longer on the schedule.' };
        update((current) => ({
          ...current,
          visits: current.visits.map((row) => row.id === visitId ? {
            ...row,
            occurrenceExceptions: upsertException(row.occurrenceExceptions, { date, slotId, cancelled: true }),
            accessRefused: undefined,
            accessRefusedKey: undefined,
            accessAccepted: acceptedVisitSnapshot(row),
            updatedAt: new Date().toISOString(),
          } : row),
        }));
        return { ok: true };
      },
      respondToEventRequest: async (visitId, action) => {
        const visit = ref.current.visits.find((row) => row.id === visitId);
        if (!visit) return { ok: false, reason: 'That event is not on this calendar.' };
        if (ref.current.persona !== 'provider' || visit.spId !== ref.current.activeSpId) {
          return { ok: false, reason: 'Only the assigned provider can confirm or reject this event.' };
        }
        const nextStatus = action === 'confirm' ? 'confirmed' as const : 'rejected' as const;
        if (visit.eventStatus === 'confirmed' || visit.eventStatus === 'rejected') {
          return { ok: true, status: visit.eventStatus };
        }
        if (readMode() === 'home') {
          try {
            const result = await respondEventRequestRemote(visitId, action, true);
            update((current) => applyEventRequestDecision(current, visitId, result.status));
            return { ok: true, status: result.status };
          } catch (caught) {
            return { ok: false, reason: caught instanceof Error ? caught.message : 'Could not update that event.' };
          }
        }
        update((current) => applyEventRequestDecision(current, visitId, nextStatus));
        return { ok: true, status: nextStatus };
      },
      deleteAppointment: (id) => {
        if (!canRemoveHomeEntries(ref.current.persona)) return;
        update((current) => ({
          ...current,
          visits: current.visits.filter((row) => row.id !== id),
          appointments: current.appointments.filter((row) => row.id !== id),
        }));
        void confirmationRevoke(id).catch(() => undefined);
      },
      reactToMessage: (messageId, emoji) => {
        const previousReactions = ref.current.messages.find((row) => row.id === messageId)?.reactions;
        update((current) => ({
          ...current,
          messages: current.messages.map((message) =>
            message.id === messageId
              ? { ...message, reactions: toggleReaction(message.reactions, emoji, current.persona === 'customer' ? 'customer' : 'provider') }
              : message,
          ),
        }));
        const message = ref.current.messages.find((row) => row.id === messageId);
        const homeId = typeof localStorage === 'undefined' ? '' : '';
        void homeId;
        if (message) {
          void import('./householdCache').then(({ readMeta }) => {
            const meta = readMeta();
            if (!meta?.homeId) return;
            return import('./supabaseClient').then(({ supabase }) => supabase.rpc('toggle_message_reaction', {
              p_home_id: meta.homeId,
              p_message_id: message.id,
              p_thread_id: message.threadId,
              p_emoji: emoji,
            })).then(({ error }) => {
              if (error) throw new Error(error.message);
            });
          }).catch((caught: unknown) => {
            update((latest) => ({
              ...latest,
              messages: latest.messages.map((row) => (row.id === messageId ? { ...row, reactions: previousReactions } : row)),
            }));
            window.dispatchEvent(new CustomEvent('homebook:thread-error', {
              detail: caught instanceof Error ? caught.message : 'The reaction could not be saved.',
            }));
          });
        }
      },
      markThreadSeen: (threadId) => {
        update((current) => {
          const messages = markThreadSeen(current.messages, threadId, current.persona === 'customer' ? 'customer' : 'provider');
          return messages === current.messages ? current : { ...current, messages };
        });
      },
      saveAsHouseRule: (messageId, share = 'thread') => {
        let itemId: string | null = null;
        update((current) => {
          const saved = saveMessageAsHouseRule(current, messageId, share);
          if (!saved) return current;
          itemId = saved.itemId;
          return saved.state;
        });
        return itemId;
      },
      checkInVisit: (visitId) => {
        update((current) => {
          const visit = current.visits.find((row) => row.id === visitId);
          if (!visit) return current;
          if (current.persona === 'provider' && visit.spId !== current.activeSpId) return current;
          const next = markLeaveChecklistDone(checkInVisit(visit));
          const provider = providerById(visit.spId);
          return {
            ...current,
            visits: current.visits.map((row) => (row.id === visitId ? next : row)),
            notifications: pushNote(current, {
              persona: 'customer',
              title: `${provider?.name.split(' ')[0] ?? 'Helper'} checked in`,
              body: 'The visit is underway.',
              href: `/visits/${visitId}`,
            }),
          };
        });
        const visit = ref.current.visits.find((row) => row.id === visitId);
        if (visit) void saveProviderVisit(visit).catch(() => undefined);
      },
      checkOutVisit: (visitId) => {
        update((current) => {
          const visit = current.visits.find((row) => row.id === visitId);
          if (!visit) return current;
          if (current.persona === 'provider' && visit.spId !== current.activeSpId) return current;
          return {
            ...current,
            visits: current.visits.map((row) => (row.id === visitId ? checkOutVisit(row) : row)),
          };
        });
        const visit = ref.current.visits.find((row) => row.id === visitId);
        if (visit) void saveProviderVisit(visit).catch(() => undefined);
      },
      toggleVisitTask: (visitId, taskId, leave) => {
        update((current) => ({
          ...current,
          visits: current.visits.map((row) => (row.id === visitId ? toggleVisitTask(row, taskId, leave) : row)),
        }));
        const visit = ref.current.visits.find((row) => row.id === visitId);
        if (visit) void saveProviderVisit(visit).catch(() => undefined);
      },
      addVisitProof: (visitId, proof) => {
        update((current) => ({
          ...current,
          visits: current.visits.map((row) => (row.id === visitId ? addVisitProof(row, proof) : row)),
        }));
        const visit = ref.current.visits.find((row) => row.id === visitId);
        if (visit) void saveProviderVisit(visit).catch(() => undefined);
      },
      flagHouseIssue: (input) => {
        if (ref.current.persona !== 'provider' || !ref.current.activeSpId) return null;
        if (input.kind === 'restock') return null;
        const issue = flagIssue({ ...input, kind: 'issue', spId: ref.current.activeSpId });
        update((current) => ({
          ...current,
          issues: [issue, ...(current.issues ?? [])],
          notifications: pushNote(current, {
            persona: 'customer',
            title: 'Issue reported',
            body: issue.title,
            href: '/',
          }),
        }));
        void saveHouseIssue(issue).catch(() => undefined);
        return issue;
      },
      setHouseIssueStatus: (issueId, status) => {
        if (!ownerCanResolve(ref.current.persona)) return;
        update((current) => ({
          ...current,
          issues: (current.issues ?? []).map((row) => (row.id === issueId ? setIssueStatus(row, status) : row)),
        }));
        const issue = (ref.current.issues ?? []).find((row) => row.id === issueId);
        if (issue) void saveHouseIssue(issue).catch(() => undefined);
      },
      submitReimbursement: (input) => {
        if (!helperCanSubmitPay(ref.current.persona, ref.current.activeSpId, ref.current.activeSpId)) return null;
        if (reimbursementProblem(input.amount, input.note)) return null;
        const row: Reimbursement = {
          id: uid('rei'),
          spId: ref.current.activeSpId,
          amount: input.amount,
          note: input.note.trim(),
          receiptSrc: input.receiptSrc,
          mediaId: input.mediaId,
          status: 'submitted',
          createdAt: new Date().toISOString(),
        };
        update((current) => ({
          ...current,
          reimbursements: [row, ...(current.reimbursements ?? [])],
          notifications: pushNote(current, {
            persona: 'customer',
            title: 'Receipt to review',
            body: `${row.note} · $${row.amount.toFixed(2)}`,
            href: '/people',
          }),
        }));
        void saveReimbursement(row).catch(() => undefined);
        return row;
      },
      reviewReimbursement: (id, action) => {
        if (!ownerCanReviewPay(ref.current.persona)) return;
        update((current) => ({
          ...current,
          reimbursements: (current.reimbursements ?? []).map((row) => (row.id === id ? reviewReimbursement(row, action) : row)),
        }));
        const row = (ref.current.reimbursements ?? []).find((item) => item.id === id);
        if (row) void saveReimbursement(row).catch(() => undefined);
      },
      recordPayHandoff: (input) => {
        update((current) => ({
          ...current,
          payRecords: [
            {
              id: uid('pay'),
              spId: input.spId,
              visitId: input.visitId,
              reimbursementId: input.reimbursementId,
              amount: input.amount,
              method: input.method,
              memo: input.memo,
              status: 'requested',
              createdAt: new Date().toISOString(),
            },
            ...(current.payRecords ?? []),
          ],
        }));
        const row = (ref.current.payRecords ?? [])[0];
        if (row) void savePayRecord(row).catch(() => undefined);
      },
      markInvited: (spId) => {
        const at = new Date().toISOString();
        update((current) => ({
          ...current,
          providers: current.providers.map((provider) => (provider.id === spId && !provider.invitedAt ? { ...provider, invitedAt: at } : provider)),
        }));
      },
      saveVisit: (input) => {
        const chosen = ref.current.providers.find((provider) => provider.id === input.spId);
        if (!input.spId || !chosen) {
          return { ok: false, reason: 'Choose a provider.' };
        }
        if (chosen.removedAt || chosen.leftAt || chosen.active === false || chosen.bookable === false) {
          return { ok: false, reason: 'That provider cannot be booked.' };
        }
        const start = +new Date(input.start);
        const end = +new Date(input.end);
        if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
          return { ok: false, reason: 'The end needs to be after the start.' };
        }
        const problem = scheduleProblem(
          ref.current.visits.filter((visit) => visit.spId === input.spId),
          input.start,
          input.end,
          undefined,
          input.spId,
        );
        if (problem) return { ok: false, reason: problem };
        const provider = providerById(input.spId);
        const visit = {
          ...makeVisit(input.spId, input.start, input.end, provider?.rate ?? 0, clientId(), undefined, input.confirmToken, input.confirmSummary, input.confirmProfile),
          kind: 'booking' as const,
          eventStatus: input.confirmToken ? 'pending' as const : undefined,
          confirmStatus: input.confirmToken ? 'awaiting' as const : undefined,
          status: input.confirmToken ? 'awaiting' as const : 'scheduled' as const,
          accessRefused: undefined,
          accessRefusedKey: undefined,
        };
        update((current) => ({ ...current, visits: [...current.visits, visit] }));
        if (readMode() === 'home') {
          void publishEventVisit(visit).then((refused) => {
            clearSaveError();
            if (refused.length) update((current) => markAccessRefused(current, refused, { [visit.id]: visitRefusalKey(visit) }));
          }).catch((caught: unknown) => {
            failedSave.current = { kind: 'visit', visitId: visit.id };
            setVisitSaveError(caught instanceof Error ? caught.message : 'Could not save that visit. Try again.');
          });
        } else if (visit.spId && visit.eventStatus === 'pending') {
          update((current) => {
            const ensured = ensureThread(current, visit.spId);
            if (current.messages.some((message) => message.id === `er-${visit.id}`)) {
              return { ...current, threads: ensured.threads };
            }
            return {
              ...current,
              threads: ensured.threads,
              messages: [...current.messages, localEventRequestMessage(visit, ensured.thread.id, current.providers.find((row) => row.id === visit.spId)?.name)],
            };
          });
        }
        return { ok: true, id: visit.id };
      },
      retryVisitSave: async () => {
        const failed = failedSave.current;
        if (!failed) return { ok: false, reason: 'Nothing is waiting to retry.' };
        if (failed.kind === 'request') {
          const meta = readMeta();
          if (!meta?.homeId) {
            setVisitSaveError('The home backup has not finished. Try again.');
            return { ok: false, reason: 'The home backup has not finished. Try again.' };
          }
          const { supabase } = await import('./supabaseClient');
          const { data, error } = await supabase.rpc('request_provider_time', {
            p_home_id: meta.homeId,
            p_sp_id: failed.input.spId,
            p_start: failed.input.start,
            p_end: failed.input.end,
            p_note: failed.input.note,
            p_visit_id: failed.visitId,
          });
          if (error) {
            setVisitSaveError(error.message || 'Could not send that request. Try again.');
            return { ok: false, reason: error.message || 'Could not send that request. Try again.' };
          }
          failedSave.current = null;
          setVisitSaveError('');
          update((current) => ({
            ...current,
            visits: current.visits.map((row) => (row.id === failed.visitId ? { ...row, requestFailed: undefined } : row)),
            messages: current.messages.map((message) => (
              message.id === `er-${failed.visitId}` ? { ...message, pending: false, sendError: undefined } : message
            )),
          }));
          void data;
          return { ok: true };
        }
        if (failed.kind === 'decline') {
          const meta = readMeta();
          if (!meta?.homeId) {
            setVisitSaveError('The home backup has not finished. Try again.');
            return { ok: false, reason: 'The home backup has not finished. Try again.' };
          }
          const { supabase } = await import('./supabaseClient');
          const { error } = await supabase.rpc('provider_decline_visit', {
            p_home_id: meta.homeId,
            p_visit_id: failed.visitId,
            p_as_provider: true,
          });
          if (error) {
            setVisitSaveError(error.message || 'Could not record that decline. Try again.');
            return { ok: false, reason: error.message || 'Could not record that decline. Try again.' };
          }
          failedSave.current = null;
          setVisitSaveError('');
          return { ok: true };
        }
        const visit = ref.current.visits.find((row) => row.id === failed.visitId);
        if (!visit) return { ok: false, reason: 'That visit is no longer on the schedule.' };
        try {
          const refused = await publishEventVisit(visit);
          if (refused.length) {
            update((current) => markAccessRefused(current, refused, { [visit.id]: visitRefusalKey(visit) }));
            return { ok: false, reason: 'That provider cannot be booked.' };
          }
          failedSave.current = null;
          setVisitSaveError('');
          return { ok: true };
        } catch (caught) {
          const reason = caught instanceof Error ? caught.message : 'Could not save that visit. Try again.';
          setVisitSaveError(reason);
          return { ok: false, reason };
        }
      },
    };
  }, []);

  const value = useMemo<StoreApi>(() => ({ state, ...api, visitSaveError }), [state, api, visitSaveError]);
  setLiveProviders(state.providers);
  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

function normalizeAudience(audience: Audience[]): Audience[] {
  const cleaned = audience.filter((kind) => kind !== 'all');
  if (!cleaned.length || audience.includes('all')) return ['all'];
  return [...new Set(cleaned)];
}

function makeVisit(
  spId: string,
  start: string,
  end: string,
  amount: number,
  clientId: string,
  id = uid('visit'),
  confirmToken?: string,
  confirmSummary?: string,
  confirmProfile?: InviteProfile,
): Visit {
  return {
    id,
    spId,
    clientId,
    start,
    end,
    status: confirmToken ? 'awaiting' : 'scheduled',
    paymentStatus: 'unpaid',
    amount,
    confirmToken,
    confirmSummary,
    confirmProfile,
    tzOffsetMinutes: stampSchedule('', new Date(), homeTimeZone(readMeta()?.address, readMeta()?.timezone)).tzOffsetMinutes,
    timezone: homeTimeZone(readMeta()?.address, readMeta()?.timezone),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

function clip(text: string): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > 140 ? `${clean.slice(0, 137)}…` : clean;
}

function moneyish(amount: number): string {
  return Number.isInteger(amount) ? `$${amount}` : `$${amount.toFixed(2)}`;
}

export function useStore(): StoreApi {
  const value = useContext(StoreContext);
  if (!value) throw new Error('useStore must be used inside StoreProvider');
  return value;
}

export function useOptionalStore(): StoreApi | null {
  return useContext(StoreContext);
}
