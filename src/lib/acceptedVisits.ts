import type { Message, Provider, State, Visit } from './types';

function chosenSlot(message: Message): { start: string; end: string } | null {
  const proposal = message.proposal;
  if (!proposal || proposal.status !== 'accepted') return null;
  const index = typeof proposal.chosen === 'number' ? proposal.chosen : 0;
  return proposal.slots[index] ?? proposal.slots[0] ?? null;
}

function visitFromAccept(state: State, message: Message, slot: { start: string; end: string }, visitId: string): Visit {
  const spId = state.threads.find((thread) => thread.id === message.threadId)?.spId || '';
  const provider = state.providers.find((row) => row.id === spId);
  return {
    id: visitId,
    spId,
    clientId: state.visits[0]?.clientId || 'self',
    start: slot.start,
    end: slot.end,
    status: 'scheduled',
    paymentStatus: 'unpaid',
    amount: Number(provider?.rate) || state.visits.find((visit) => visit.spId === spId && visit.amount)?.amount || 0,
  };
}

/** Turn an accepted booking or reschedule into a visit the calendars can show. */
export function materializeAcceptedVisits(state: State): State {
  let visits = state.visits;
  let changed = false;
  for (const message of state.messages) {
    const slot = chosenSlot(message);
    const proposal = message.proposal;
    if (!slot || !proposal) continue;
    const visitId = proposal.visitId;
    if (proposal.kind === 'reschedule' && visitId) {
      const current = visits.find((visit) => visit.id === visitId);
      if (!current) continue;
      if (current.start === slot.start && current.end === slot.end && current.status !== 'cancelled') continue;
      visits = visits.map((visit) => (
        visit.id === visitId
          ? { ...visit, start: slot.start, end: slot.end, status: visit.status === 'cancelled' ? visit.status : 'scheduled' }
          : visit
      ));
      changed = true;
      continue;
    }
    const id = visitId || `visit-${message.id}`;
    if (visits.some((visit) => visit.id === id)) continue;
    if (!state.threads.find((thread) => thread.id === message.threadId)?.spId) continue;
    visits = [...visits, visitFromAccept(state, message, slot, id)];
    changed = true;
  }
  return changed ? { ...state, visits } : state;
}

// TODO(NATIVE_APP_MIGRATION): LOCAL_CACHE_OPTIMIZATION — Optimistic provider visits stay in local cache until a later pull lists them. Native app should confirm those writes from the server outbox.
export function keepUnsyncedProviderVisits(local: Visit[], remote: Visit[], activeSpId: string, seenRemoteIds: Set<string>): Visit[] {
  const remoteIds = new Set(remote.map((visit) => visit.id));
  const kept = local.filter((visit) => (
    visit.spId === activeSpId
    && !remoteIds.has(visit.id)
    && !seenRemoteIds.has(visit.id)
    && visit.status !== 'cancelled'
  ));
  return kept.length ? [...remote, ...kept] : remote;
}

export function providerHourlyRate(provider: Provider | undefined, visits: Visit[]): number {
  if (Number(provider?.rate) > 0) return Number(provider?.rate);
  const rated = [...visits].reverse().find((visit) => visit.spId === provider?.id && Number(visit.amount) > 0);
  return Number(rated?.amount) || 0;
}
