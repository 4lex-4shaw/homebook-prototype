import { useEffect, useRef, useState } from 'react';
import { isHomeAdminMeta } from './coOwner';
import { forgetSideMeta, forgetTombstones, readMeta, rememberTombstones, usesMemberSync, writeMeta } from './householdCache';
import { phoneAfterPull, planHomePush, profileForPush } from './customerPhone';
import { cleanPhone } from './providers';
import { applyProviderView, collectTombstones, convergeHousehold, homeSignature, privacyPushBatches, pushedBookingIds, recordsFromState, recordsNeedPush, sentBookingKeys, settleAccessPush, stampPrivacySync } from './household';
import { useHousehold } from './householdContext';
import { confirmationStatusErrorCopy, settleConfirmations } from './confirmVisit';
import { deliverUnsent, mergeRemoteMessages, pullHomeMessages, registerThreadReadBroadcaster, type ThreadReadPayload } from './homeMessages';
import { openMessageChannel, type MessageChannelHandle } from './messageChannel';
import { supabase } from './supabaseClient';
import { HomeRequestError, homeCreate, homePull, homePush, memberPull, memberPush, providerPull } from './householdRemote';
import { forgetAccountHomesCache, homesListErrorCopy, listAccountHomes, nextHomeAfterLoss, sessionUserId } from './account';
import { notifyHomesChanged } from './removeHome';
import { classifySyncFailure } from './syncFailure';
import { emptyHomeState } from '../data/load';
import { PHOTO_SYNC_FAILED_COPY, publishHomePhotos } from './photoUpload';
import { useStore } from './store';
import { isSigningOut } from './signOutFlag';
import { trackPendingSave } from './pendingSaves';
import { mergePhase4, pullPhase4, saveHouseIssue, saveProviderVisit } from './providerRemote';
import { keepUnsyncedProviderVisits, materializeAcceptedVisits } from './acceptedVisits';
import { withOwnPayout } from './ownPayout';
import type { AppNotification, State } from './types';
import { uid } from './time';
import { APP_RESUME_EVENT } from './appUpdate';
import { loadPersonName } from './personName';

function syncStamp(meta: ReturnType<typeof readMeta>): string {
  if (!meta) return '';
  return `${meta.homeId ?? ''}|${meta.role ?? ''}|${meta.key ?? ''}|${meta.spId ?? ''}|${meta.unattached ? 1 : 0}`;
}

function noteFromRemote(state: State, seen: { primed: boolean; messages: Set<string>; visits: Map<string, string>; invoices: Set<string> }): State {
  const notes: AppNotification[] = [];
  const persona = state.persona;
  const first = !seen.primed;
  for (const message of state.messages) {
    if (seen.messages.has(message.id)) continue;
    seen.messages.add(message.id);
    if (first || message.from === persona) continue;
    if (message.pending) continue;
    notes.push({
      id: uid('ntf'),
      createdAt: message.createdAt,
      read: false,
      persona,
      spId: persona === 'provider' ? state.activeSpId : undefined,
      title: message.proposal ? 'Schedule request' : 'New message',
      body: message.body.slice(0, 140),
      href: `/messages/${message.threadId}`,
    });
  }
  for (const visit of state.visits) {
    const stamp = `${visit.status}|${visit.checkedInAt ?? ''}|${visit.checkedOutAt ?? ''}|${visit.feedback?.createdAt ?? ''}|${visit.start}`;
    const previous = seen.visits.get(visit.id);
    seen.visits.set(visit.id, stamp);
    if (first || !previous || previous === stamp) continue;
    if (persona === 'provider' && (!visit.spId || visit.spId !== state.activeSpId)) continue;
    notes.push({
      id: uid('ntf'),
      createdAt: new Date().toISOString(),
      read: false,
      persona,
      spId: persona === 'provider' ? visit.spId : undefined,
      title: visit.status === 'cancelled' ? 'Visit cancelled' : visit.checkedOutAt ? 'Visit checked out' : visit.checkedInAt ? 'Visit checked in' : 'Visit updated',
      body: visit.title || visit.confirmSummary || 'A visit changed.',
      href: `/visits/${visit.id}`,
    });
  }
  for (const invoice of state.invoices ?? []) {
    if (seen.invoices.has(`${invoice.id}:${invoice.status}`)) continue;
    seen.invoices.add(`${invoice.id}:${invoice.status}`);
    if (first) continue;
    if (invoice.status === 'sent' && persona === 'customer') {
      notes.push({
        id: uid('ntf'),
        createdAt: invoice.updatedAt || invoice.createdAt,
        read: false,
        persona: 'customer',
        title: 'Invoice ready to pay',
        body: `Invoice ${invoice.id}`,
        href: `/invoice/${invoice.id}`,
      });
    }
    if ((invoice.status === 'paid' || invoice.status === 'confirmed') && persona === 'provider') {
      notes.push({
        id: uid('ntf'),
        createdAt: invoice.updatedAt || invoice.createdAt,
        read: false,
        persona: 'provider',
        spId: invoice.spId,
        title: invoice.status === 'confirmed' ? 'Payment confirmed' : 'Payment sent',
        body: `Invoice ${invoice.id}`,
        href: '/sp/payments',
      });
    }
  }
  seen.primed = true;
  if (!notes.length) return state;
  const existing = new Set(state.notifications.map((row) => `${row.title}|${row.body}|${row.href}`));
  const fresh = notes.filter((row) => !existing.has(`${row.title}|${row.body}|${row.href}`));
  if (!fresh.length) return state;
  return { ...state, notifications: [...fresh, ...state.notifications] };
}

async function absorbMessages(state: State): Promise<State> {
  const pulled = await pullHomeMessages();
  if (!pulled.ok) return state;
  const messages = mergeRemoteMessages(state.messages, pulled.messages);
  const same = messages.length === state.messages.length && messages.every((message, index) => {
    const current = state.messages[index];
    return current?.id === message.id
      && current.body === message.body
      && Boolean(current.pending) === Boolean(message.pending)
      && (current.sendError ?? '') === (message.sendError ?? '')
      && (current.seenAt ?? '') === (message.seenAt ?? '')
      && Boolean(current.readByMe) === Boolean(message.readByMe)
      && JSON.stringify(current.media ?? null) === JSON.stringify(message.media ?? null)
      && JSON.stringify(current.proposal ?? null) === JSON.stringify(message.proposal ?? null);
  });
  if (same) return state;
  return { ...state, messages };
}

async function deliverPending(state: State): Promise<State> {
  let next = state;
  const groups = new Map<string, State['messages']>();
  for (const message of next.messages) {
    if (message.pending === false || message.id.startsWith('sent-') || message.id.startsWith('ed-') || message.id.startsWith('ep-') || message.id.startsWith('er-')) continue;
    const thread = next.threads.find((row) => row.id === message.threadId);
    if (!thread) continue;
    const list = groups.get(thread.spId) ?? [];
    list.push(message);
    groups.set(thread.spId, list);
  }
  for (const [spId, messages] of groups) {
    const provider = next.providers.find((row) => row.id === spId);
    if (!provider) continue;
    const result = await deliverUnsent({ provider, messages });
    if (result.updates.length === 0) continue;
    const byId = new Map(result.updates.map((row) => [row.id, row]));
    const changed = next.messages.some((message) => {
      const update = byId.get(message.id);
      return update && (message.pending !== update.pending || (message.sendError ?? '') !== update.sendError);
    });
    if (!changed) continue;
    next = {
      ...next,
      messages: next.messages.map((message) => {
        const update = byId.get(message.id);
        return update ? { ...message, pending: update.pending, sendError: update.sendError || undefined } : message;
      }),
    };
  }
  return next;
}

export function HomeSync() {
  const { state, replaceState } = useStore();
  const { mode, setSync, setProfile, profileTick, markPhoneKnown, leaveHome, openAccountHome } = useHousehold();
  const [homeListen, setHomeListen] = useState<string | null>(() => readMeta()?.homeId ?? null);
  const seenRemote = useRef<{ primed: boolean; messages: Set<string>; visits: Map<string, string>; invoices: Set<string> }>({
    primed: false,
    messages: new Set(),
    visits: new Map(),
    invoices: new Set(),
  });
  const seenRemoteVisitIds = useRef(new Set<string>());
  const [accessToken, setAccessToken] = useState('');
// TODO(NATIVE_APP_MIGRATION): LOCAL_CACHE_OPTIMIZATION — stateRef guards sync against a stale React render snapshot so a pull cannot clobber newer local writes. Native app should merge against the live store, not a render closure.
  const stateRef = useRef(state);
  const prev = useRef<State>(state);
  const skip = useRef(false);
  const running = useRef(false);
  const again = useRef(false);
  const halted = useRef(false);
  stateRef.current = state;

  const syncNow = useRef<() => Promise<void>>(async () => undefined);
  syncNow.current = async () => {
    if (mode !== 'home' || halted.current || isSigningOut()) return;
    if (running.current) {
      again.current = true;
      return;
    }
    running.current = true;
    setSync('syncing');
    const syncWork = (async () => {
    try {
      do {
        again.current = false;
        const meta = readMeta();
        if (!meta || meta.unattached || (!meta.key && meta.role !== 'provider' && !usesMemberSync(meta))) return;
        const started = syncStamp(meta);
        const abandoned = () => isSigningOut() || syncStamp(readMeta()) !== started;
        if (usesMemberSync(meta)) {
          if (!meta.homeId) return;
          const pulled = await memberPull(meta.homeId);
          if (abandoned()) return;
          await loadPersonName().catch(() => undefined);
// TODO(NATIVE_APP_MIGRATION): LOCAL_CACHE_OPTIMIZATION — Member pull reconciles remote records against the local cache using lastPullAt. Native app should use server revisions instead of this cache heuristic.
          let next = convergeHousehold(stateRef.current, pulled.records, readMeta()?.tombstones ?? [], readMeta()?.lastPullAt);
          next = await absorbMessages(next);
          next = materializeAcceptedVisits(next);
          next = mergePhase4(next, await pullPhase4().catch(() => null));
          next = await deliverPending(next);
          next = noteFromRemote(next, seenRemote.current);
          const publishedMember = await publishHomePhotos(next);
          if (abandoned()) return;
          next = publishedMember.state;
          if (homeSignature(next) !== homeSignature(stateRef.current) || next.messages !== stateRef.current.messages || next.items !== stateRef.current.items || next.notifications !== stateRef.current.notifications || next.issues !== stateRef.current.issues || next.invoices !== stateRef.current.invoices) {
            skip.current = true;
            stateRef.current = next;
            replaceState(next);
          }
          const current = readMeta() ?? meta;
          if (abandoned()) return;
          if (isHomeAdminMeta(current)) {
            const now = new Date().toISOString();
            const tombs = current.tombstones ?? [];
            const built = recordsFromState(stateRef.current, tombs, now);
            const memberPlan = planHomePush({
              hasLocalChanges: recordsNeedPush(built.records, pulled.records),
              local: current,
              remote: pulled.home,
            });
            if (memberPlan.push) {
              const refused = await memberPush(meta.homeId, built.records, profileForPush({
                name: current.name,
                address: current.address,
                updated_at: current.profileUpdatedAt || now,
                ...(memberPlan.phone ? { phone: memberPlan.phone } : {}),
              }));
              const settledAccess = settleAccessPush(stateRef.current, pushedBookingIds(built.records), refused, sentBookingKeys(built.records));
              if (settledAccess !== stateRef.current) {
                skip.current = true;
                stateRef.current = settledAccess;
                replaceState(settledAccess);
              }
              forgetTombstones(tombs);
            }
          }
          const adopted = phoneAfterPull(current, pulled.home);
          if (abandoned()) return;
          writeMeta({
            ...current,
            key: '',
            isOwner: current.role === 'co_owner' || current.coOwner ? false : current.isOwner === true,
            name: pulled.home.name,
            address: pulled.home.address,
            phone: adopted.phone,
            timezone: pulled.home.timezone || current.timezone,
            profileUpdatedAt: adopted.useRemoteProfile ? pulled.home.updated_at : current.profileUpdatedAt,
            lastPullAt: new Date().toISOString(),
          });
          setProfile(pulled.home.name, pulled.home.address, adopted.phone);
          setSync('backed-up', publishedMember.failed ? PHOTO_SYNC_FAILED_COPY : '');
          setHomeListen(meta.homeId);
          continue;
        }
        if (meta.role === 'provider') {
          if (!meta.homeId) return;
          const pulled = await providerPull(meta.homeId);
          if (abandoned()) return;
          await loadPersonName().catch(() => undefined);
          const helper = stateRef.current.providers.find((row) => row.id === stateRef.current.activeSpId);
          const local = {
            ...stateRef.current,
            providers: withOwnPayout(stateRef.current.providers, meta.homeId, stateRef.current.activeSpId),
          };
          let next = applyProviderView(local, pulled.records, helper);
          const remoteVisits = pulled.records.filter((row) => row.kind === 'visit' && !row.deleted_at);
          for (const row of remoteVisits) seenRemoteVisitIds.current.add(row.id);
          next = {
            ...next,
// TODO(NATIVE_APP_MIGRATION): LOCAL_CACHE_OPTIMIZATION — Keeps provider visits that exist only in local cache until the server has seen them. Native app should queue those writes durably and confirm them from the server.
            visits: keepUnsyncedProviderVisits(stateRef.current.visits, next.visits, stateRef.current.activeSpId, seenRemoteVisitIds.current),
          };
          next = await absorbMessages(next);
          next = materializeAcceptedVisits(next);
          next = mergePhase4(next, await pullPhase4().catch(() => null));
          next = await deliverPending(next);
          next = noteFromRemote(next, seenRemote.current);
          const publishedProvider = await publishHomePhotos(next);
          if (abandoned()) return;
          next = publishedProvider.state;
          for (const visit of next.visits) {
            if (visit.spId === next.activeSpId && !remoteVisits.some((row) => row.id === visit.id)) {
              void saveProviderVisit(visit).catch(() => undefined);
            }
          }
          for (const issue of next.issues ?? []) {
            void saveHouseIssue(issue).catch(() => undefined);
          }
          if (homeSignature(next) !== homeSignature(stateRef.current) || next.messages !== stateRef.current.messages || next.items !== stateRef.current.items || next.notifications !== stateRef.current.notifications || next.issues !== stateRef.current.issues || next.visits !== stateRef.current.visits || next.invoices !== stateRef.current.invoices || publishedProvider.failed) {
            skip.current = true;
            stateRef.current = next;
            replaceState(next);
          }
          const current = readMeta() ?? meta;
          if (abandoned()) return;
          const adopted = phoneAfterPull(current, pulled.home);
          writeMeta({
            ...current,
            name: pulled.home.name,
            address: pulled.home.address,
            phone: adopted.phone,
            timezone: pulled.home.timezone || current.timezone,
            profileUpdatedAt: adopted.useRemoteProfile ? pulled.home.updated_at : current.profileUpdatedAt,
            lastPullAt: new Date().toISOString(),
          });
          setProfile(pulled.home.name, pulled.home.address, adopted.phone);
          setSync('backed-up');
          setHomeListen(meta.homeId);
          continue;
        }
        const before = stateRef.current;
        let latest = readMeta() ?? meta;
        if (!latest.homeId) {
          const created = await homeCreate(latest.key, latest.name, latest.address);
          writeMeta({ ...latest, homeId: created.id });
          latest = readMeta() ?? { ...latest, homeId: created.id };
        }
        const pulled = await homePull(latest.key);
        if (abandoned()) return;
        await loadPersonName().catch(() => undefined);
        let next = convergeHousehold(before, pulled.records, latest.tombstones, latest.lastPullAt);
        if (homeSignature(next) !== homeSignature(before) || next.invoices !== before.invoices) {
          skip.current = true;
          stateRef.current = next;
          replaceState(next);
        }
        next = await absorbMessages(stateRef.current);
        next = materializeAcceptedVisits(next);
        next = mergePhase4(next, await pullPhase4().catch(() => null));
        next = await deliverPending(next);
        next = noteFromRemote(next, seenRemote.current);
        const published = await publishHomePhotos(next);
        if (abandoned()) return;
        next = published.state;
        if (next !== stateRef.current) {
          stateRef.current = next;
          skip.current = true;
          replaceState(next);
        }
        const now = new Date().toISOString();
        const tombs = readMeta()?.tombstones ?? [];
        const built = recordsFromState(stateRef.current, tombs, now);
        const stamped = stampPrivacySync(built.records, pulled.records, now);
        const plan = planHomePush({
          hasLocalChanges: recordsNeedPush(stamped, pulled.records),
          local: readMeta() ?? latest,
          remote: pulled.home,
        });
        if (plan.push) {
          const refused: string[] = [];
          for (const chunk of privacyPushBatches(stamped)) {
            const current = readMeta() ?? latest;
            const chunkPlan = planHomePush({
              hasLocalChanges: true,
              local: current,
              remote: pulled.home,
            });
            refused.push(...await homePush(latest.key, chunk, {
              name: current.name,
              address: current.address,
              updated_at: current.profileUpdatedAt,
              ...(chunkPlan.phone ? { phone: chunkPlan.phone } : {}),
            }));
          }
          const settledAccess = settleAccessPush(stateRef.current, pushedBookingIds(stamped), refused, sentBookingKeys(stamped));
          if (settledAccess !== stateRef.current) {
            skip.current = true;
            stateRef.current = settledAccess;
            replaceState(settledAccess);
          }
          forgetTombstones(tombs);
        }
        const settled = await settleConfirmations(latest.key, stateRef.current);
        if (settled.state !== stateRef.current) {
          stateRef.current = settled.state;
          skip.current = true;
          replaceState(settled.state);
        }
        setHomeListen(latest.homeId);
        const current = readMeta() ?? latest;
        if (abandoned()) return;
        const adopted = phoneAfterPull(current, pulled.home);
        if (adopted.useRemoteProfile) {
          writeMeta({
            ...current,
            homeId: pulled.home.id,
            name: pulled.home.name,
            address: pulled.home.address,
            phone: adopted.phone,
            timezone: pulled.home.timezone || current.timezone,
            profileUpdatedAt: pulled.home.updated_at,
            lastPullAt: new Date().toISOString(),
          });
          setProfile(pulled.home.name, pulled.home.address, adopted.phone);
        } else if (adopted.phone !== cleanPhone(current.phone ?? '')) {
          writeMeta({ ...current, homeId: pulled.home.id, phone: adopted.phone, timezone: pulled.home.timezone || current.timezone, lastPullAt: new Date().toISOString() });
          setProfile(current.name, current.address, adopted.phone);
        } else {
          writeMeta({ ...current, homeId: pulled.home.id, timezone: pulled.home.timezone || current.timezone, lastPullAt: new Date().toISOString() });
        }
        setSync(
          settled.error ? 'offline' : 'backed-up',
          settled.error
            ? confirmationStatusErrorCopy(settled.error)
            : published.failed ? PHOTO_SYNC_FAILED_COPY : built.skippedLarge ? 'A very long note could not sync yet.' : '',
        );
      } while (again.current);
    } catch (caught) {
      const raw = caught instanceof HomeRequestError ? caught.serverMessage : caught instanceof Error ? caught.message : '';
      const failure = classifySyncFailure(raw, readMeta()?.role);
      if (readMeta()?.unattached) return;
      if (!failure.retry) halted.current = true;
      if (failure.clear) {
        const homeId = readMeta()?.homeId ?? '';
        let homes;
        try {
          homes = await listAccountHomes({ fresh: true });
        } catch (listCaught) {
          const listMessage = listCaught instanceof Error ? listCaught.message : '';
          halted.current = false;
          setSync('offline', homesListErrorCopy(listMessage));
          return;
        }
        const stillMember = Boolean(homeId && homes.some((home) => home.id === homeId));
        if (stillMember) {
          halted.current = false;
          setSync('offline', 'Could not refresh this home. Try again.');
          return;
        }
        const remaining = nextHomeAfterLoss(homes, homeId || null);
        if (remaining) {
          try {
            await openAccountHome(remaining);
            forgetSideMeta(homeId);
            halted.current = false;
            return;
          } catch {
            halted.current = false;
            setSync('offline', 'Could not refresh this home. Try again.');
            return;
          }
        }
        const empty = emptyHomeState();
        skip.current = true;
        stateRef.current = empty;
        replaceState(empty);
        leaveHome(failure.message);
        return;
      }
      setSync(failure.retry ? 'offline' : 'blocked', failure.message);
    } finally {
      running.current = false;
      markPhoneKnown();
    }
    })();
    await trackPendingSave(syncWork);
  };

  useEffect(() => {
    if (mode !== 'home') return;
    void syncNow.current();
// TODO(NATIVE_APP_MIGRATION): LOCAL_CACHE_OPTIMIZATION — 12s provider_pull / home pull poll covers missed Realtime events and stale local cache. Native app should rely on a persistent sync channel and drop this browser poll.
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void syncNow.current();
    }, 12_000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        forgetAccountHomesCache();
        void listAccountHomes({ fresh: true }).then(() => notifyHomesChanged()).catch((caught: unknown) => {
          const message = caught instanceof Error ? caught.message : '';
          setSync('offline', homesListErrorCopy(message));
        });
        void syncNow.current();
      }
    };
    const onOnline = () => void syncNow.current();
    const onResume = () => void syncNow.current();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onOnline);
    window.addEventListener(APP_RESUME_EVENT, onResume);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onOnline);
      window.removeEventListener(APP_RESUME_EVENT, onResume);
    };
  }, [mode]);

  useEffect(() => {
    if (mode !== 'home' || profileTick === 0) return;
    void syncNow.current();
  }, [mode, profileTick]);

  useEffect(() => {
    if (mode !== 'home') return;
    let stop = false;
    void supabase.auth.getSession().then(({ data }) => {
      if (!stop) setAccessToken(data.session?.access_token ?? '');
    });
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      setAccessToken(session?.access_token ?? '');
    });
    return () => {
      stop = true;
      data.subscription.unsubscribe();
    };
  }, [mode]);

  useEffect(() => {
    if (mode !== 'home' || !accessToken) return;
    let stop = false;
    let channel: ReturnType<typeof supabase.channel> | null = null;
    const refreshHomes = () => {
      if (stop) return;
      forgetAccountHomesCache();
      void listAccountHomes({ fresh: true }).then(() => notifyHomesChanged()).catch((caught: unknown) => {
        const message = caught instanceof Error ? caught.message : '';
        setSync('offline', homesListErrorCopy(message));
      });
    };
    void sessionUserId().then((userId) => {
      if (stop || !userId) return;
      const userFilter = `user_id=eq.${userId}`;
      channel = supabase
        .channel(`account-memberships-${userId}`)
        .on(
          'postgres_changes',
          { event: '*', schema: 'household', table: 'memberships', filter: userFilter },
          () => refreshHomes(),
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'household', table: 'provider_memberships', filter: userFilter },
          () => refreshHomes(),
        )
        .subscribe((status) => {
          if (status === 'SUBSCRIBED') refreshHomes();
        });
    });
    return () => {
      stop = true;
      if (channel) void supabase.removeChannel(channel);
    };
  }, [mode, accessToken]);

  useEffect(() => {
    if (mode !== 'home' || !homeListen || !accessToken) return;
    let stop = false;
    let handle: MessageChannelHandle | null = null;
    const apply = () => {
      if (stop) return;
      void syncNow.current();
    };
    const applyReadBroadcast = (payload: ThreadReadPayload) => {
      if (stop || !payload?.threadId || !Array.isArray(payload.messageIds) || payload.messageIds.length === 0) return;
      const idSet = new Set(payload.messageIds);
      const current = stateRef.current;
      let changed = false;
      const messages = current.messages.map((message) => {
        if (message.threadId !== payload.threadId || !idSet.has(message.id)) return message;
        if (message.from === payload.readerRole || message.seenAt) return message;
        changed = true;
        return { ...message, seenAt: payload.seenAt, seenBy: payload.readerRole };
      });
      if (changed) {
        const next = { ...current, messages };
        skip.current = true;
        stateRef.current = next;
        replaceState(next);
      }
      void syncNow.current();
    };
    void openMessageChannel({
      homeId: homeListen,
      accessToken,
      setAuth: (token) => supabase.realtime.setAuth(token),
      onInsert: apply,
      listen: (filter, onInsert) => {
        const homeFilter = `home_id=eq.${homeListen}`;
        const channel = supabase
          .channel(`home-messages-${homeListen}`, { config: { broadcast: { self: false } } })
          .on(
            'postgres_changes',
            { event: 'INSERT', schema: 'household', table: 'home_messages', filter },
            () => onInsert(),
          )
          .on(
            'postgres_changes',
            { event: 'UPDATE', schema: 'household', table: 'home_messages', filter },
            () => onInsert(),
          )
          .on(
            'postgres_changes',
            { event: 'INSERT', schema: 'household', table: 'message_reads', filter },
            () => onInsert(),
          )
          .on(
            'postgres_changes',
            { event: 'UPDATE', schema: 'household', table: 'message_reads', filter },
            () => onInsert(),
          )
          .on(
            'postgres_changes',
            { event: '*', schema: 'household', table: 'records', filter: homeFilter },
            () => onInsert(),
          )
          .on(
            'postgres_changes',
            { event: '*', schema: 'household', table: 'visit_recurrence_slots', filter: homeFilter },
            () => onInsert(),
          )
          .on(
            'postgres_changes',
            { event: '*', schema: 'household', table: 'visit_occurrence_exceptions', filter: homeFilter },
            () => onInsert(),
          )
          .on(
            'postgres_changes',
            { event: '*', schema: 'household', table: 'homes', filter: `id=eq.${homeListen}` },
            () => onInsert(),
          )
          .on(
            'postgres_changes',
            { event: '*', schema: 'household', table: 'visit_live', filter: homeFilter },
            () => onInsert(),
          )
          .on(
            'postgres_changes',
            { event: '*', schema: 'household', table: 'house_issues', filter: homeFilter },
            () => onInsert(),
          )
          .on(
            'postgres_changes',
            { event: '*', schema: 'household', table: 'reimbursements', filter: homeFilter },
            () => onInsert(),
          )
          .on(
            'postgres_changes',
            { event: '*', schema: 'household', table: 'pay_records', filter: homeFilter },
            () => onInsert(),
          )
          .on(
            'postgres_changes',
            { event: '*', schema: 'household', table: 'kb_proposals', filter: homeFilter },
            () => onInsert(),
          )
          .on(
            'postgres_changes',
            { event: '*', schema: 'household', table: 'message_reactions', filter: homeFilter },
            () => onInsert(),
          )
          .on(
            'postgres_changes',
            { event: '*', schema: 'household', table: 'message_media', filter: homeFilter },
            () => onInsert(),
          )
          .on(
            'postgres_changes',
            { event: '*', schema: 'household', table: 'event_requests', filter: homeFilter },
            () => onInsert(),
          )
          .on(
            'postgres_changes',
            { event: '*', schema: 'household', table: 'memberships', filter: homeFilter },
            () => {
              forgetAccountHomesCache();
              void listAccountHomes({ fresh: true }).then(() => notifyHomesChanged()).catch((caught: unknown) => {
                const message = caught instanceof Error ? caught.message : '';
                setSync('offline', homesListErrorCopy(message));
              });
              onInsert();
            },
          )
          .on(
            'postgres_changes',
            { event: '*', schema: 'household', table: 'provider_memberships', filter: homeFilter },
            () => {
              forgetAccountHomesCache();
              void listAccountHomes({ fresh: true }).then(() => notifyHomesChanged()).catch((caught: unknown) => {
                const message = caught instanceof Error ? caught.message : '';
                setSync('offline', homesListErrorCopy(message));
              });
              onInsert();
            },
          )
          .on(
            'broadcast',
            { event: 'thread_read' },
            ({ payload }) => applyReadBroadcast(payload as ThreadReadPayload),
          )
          .subscribe((status) => {
            if (status === 'SUBSCRIBED') {
              registerThreadReadBroadcaster(async (payload) => {
                await channel.send({ type: 'broadcast', event: 'thread_read', payload });
              });
              onInsert();
            }
          });
        return {
          unsubscribe: () => {
            registerThreadReadBroadcaster(null);
            void supabase.removeChannel(channel);
          },
        };
      },
    }).then((opened) => {
      if (stop || !opened) {
        opened?.unsubscribe();
        return;
      }
      handle = opened;
    });
    return () => {
      stop = true;
      registerThreadReadBroadcaster(null);
      handle?.unsubscribe();
    };
  }, [mode, homeListen, accessToken, replaceState]);

  useEffect(() => {
    if (mode !== 'home') {
      prev.current = state;
      return;
    }
    if (skip.current) {
      skip.current = false;
      prev.current = state;
      return;
    }
    const tombs = collectTombstones(prev.current, state, new Date().toISOString());
    prev.current = state;
    if (tombs.length) rememberTombstones(tombs);
    const timer = window.setTimeout(() => void syncNow.current(), 800);
    return () => window.clearTimeout(timer);
  }, [state, mode]);

  return null;
}
