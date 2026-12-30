import { readMeta, readMode } from './householdCache';
import { homePush, memberPush } from './householdRemote';
import { supabase } from './supabaseClient';
import { visitPayloadRecord } from './household';
import { eventDecisionMessageId, eventDecisionSentence, eventRequestSentence, parseEventReply } from './eventRequestCopy';
import { personNameNow } from './personName';
import type { Message, Proposal, State, Visit } from './types';

export type EventRequestStatus = 'pending' | 'confirmed' | 'rejected';
export type EventRequestAction = 'confirm' | 'reject';

export function eventRequestMessageId(visitId: string): string {
  return `er-${visitId}`;
}

export function isOwnerCreatedEvent(visit: Pick<Visit, 'title' | 'kind' | 'spId'>): boolean {
  if (!visit.spId) return false;
  if (visit.kind === 'booking') return true;
  return Boolean(visit.title?.trim()) && (visit.kind === 'adhoc' || visit.kind === 'recurring');
}

export function eventRequestStatusOf(visit: Pick<Visit, 'eventStatus' | 'confirmStatus' | 'status' | 'title' | 'kind' | 'spId'>): EventRequestStatus | null {
  if (visit.eventStatus === 'pending' || visit.eventStatus === 'confirmed' || visit.eventStatus === 'rejected') {
    return visit.eventStatus;
  }
  return null;
}

export function eventRequestLabel(status: EventRequestStatus | null): string {
  if (status === 'pending') return 'Pending';
  if (status === 'confirmed') return 'Confirmed';
  if (status === 'rejected') return 'Rejected';
  return '';
}

export function proposalFromEventRequest(visit: Visit, status: EventRequestStatus = 'pending'): Proposal {
  return {
    kind: 'event_request',
    status: status === 'confirmed' ? 'accepted' : status === 'rejected' ? 'declined' : 'pending',
    visitId: visit.id,
    slots: [{ start: visit.start, end: visit.end }],
  };
}

export function eventRequestStatusFromProposal(proposal: Proposal | undefined): EventRequestStatus | null {
  if (!proposal || proposal.kind !== 'event_request') return null;
  if (proposal.status === 'accepted') return 'confirmed';
  if (proposal.status === 'declined') return 'rejected';
  if (proposal.status === 'canceled' || proposal.status === 'superseded') return null;
  return 'pending';
}

export function eventRequestBody(visit: Visit, providerName?: string, ownerName?: string): string {
  return eventRequestSentence({
    providerName,
    ownerName: ownerName || personNameNow(),
    visit,
  });
}

export function eventDecisionBody(visit: Visit, providerName: string | undefined, status: 'confirmed' | 'rejected'): string {
  return eventDecisionSentence({ providerName, visit, status });
}

export function applyEventRequestDecision(state: State, visitId: string, status: EventRequestStatus, at = new Date().toISOString()): State {
  const current = state.visits.find((visit) => visit.id === visitId);
  if (current?.eventStatus === 'confirmed' || current?.eventStatus === 'rejected') return state;
  const visits = state.visits.map((visit) => {
    if (visit.id !== visitId) return visit;
    return stampVisitEventStatus(visit, status, at);
  });
  const messages = (state.messages ?? []).map((message) => {
    if (message.proposal?.kind !== 'event_request' || message.proposal.visitId !== visitId) return message;
    if (message.proposal.status !== 'pending') return message;
    return {
      ...message,
      proposal: {
        ...message.proposal,
        status: status === 'confirmed' ? 'accepted' as const : 'declined' as const,
      },
    };
  });
  const decided = visits.find((visit) => visit.id === visitId);
  const decisionId = eventDecisionMessageId(visitId);
  if (readMode() !== 'home' && decided && (status === 'confirmed' || status === 'rejected') && !messages.some((message) => message.id === decisionId)) {
    const provider = (state.providers ?? []).find((row) => row.id === decided.spId);
    const threadId = (state.threads ?? []).find((thread) => thread.spId === decided.spId)?.id ?? `thread-${decided.spId}`;
    messages.push({
      id: decisionId,
      threadId,
      from: 'customer',
      authorName: 'Homebook',
      body: eventDecisionBody(decided, provider?.name, status),
      createdAt: at,
    });
  }
  return { ...state, visits, messages };
}

export function applyTypedEventReply(state: State, threadId: string, body: string, at = new Date().toISOString()): State {
  if (state.persona !== 'provider') return state;
  const action = parseEventReply(body);
  if (!action) return state;
  const thread = state.threads.find((row) => row.id === threadId);
  if (!thread || thread.spId !== state.activeSpId) return state;
  const pending = state.messages.filter((message) => message.threadId === threadId && message.proposal?.kind === 'event_request' && message.proposal.status === 'pending');
  if (pending.length !== 1) return state;
  const visitId = pending[0]?.proposal?.visitId;
  if (!visitId) return state;
  const visit = state.visits.find((row) => row.id === visitId);
  if (!visit || visit.spId !== state.activeSpId || visit.eventStatus !== 'pending') return state;
  return applyEventRequestDecision(state, visitId, action === 'confirm' ? 'confirmed' : 'rejected', at);
}

export function stampVisitEventStatus(visit: Visit, status: EventRequestStatus, at = new Date().toISOString()): Visit {
  if (status === 'confirmed') {
    return {
      ...visit,
      eventStatus: 'confirmed',
      confirmStatus: 'yes',
      status: visit.status === 'completed' || visit.status === 'cancelled' ? visit.status : 'scheduled',
      updatedAt: at,
    };
  }
  if (status === 'rejected') {
    return {
      ...visit,
      eventStatus: 'rejected',
      confirmStatus: 'no',
      status: visit.status === 'completed' ? visit.status : 'scheduled',
      updatedAt: at,
    };
  }
  return {
    ...visit,
    eventStatus: 'pending',
    confirmStatus: 'awaiting',
    status: visit.status === 'completed' || visit.status === 'cancelled' ? visit.status : 'awaiting',
    updatedAt: at,
  };
}

export function localEventRequestMessage(visit: Visit, threadId: string, providerName?: string, ownerName?: string): Message {
  return {
    id: eventRequestMessageId(visit.id),
    threadId,
    from: 'customer',
    authorName: ownerName || personNameNow(),
    body: eventRequestBody(visit, providerName, ownerName),
    createdAt: new Date().toISOString(),
    proposal: proposalFromEventRequest(visit, 'pending'),
  };
}

export async function publishEventVisit(visit: Visit): Promise<string[]> {
  if (readMode() !== 'home') return [];
  const meta = readMeta();
  if (!meta) return [];
  const now = visit.updatedAt || new Date().toISOString();
  const record = {
    kind: 'visit' as const,
    id: visit.id,
    payload: visitPayloadRecord(visit),
    updated_at: now,
    deleted_at: null,
  };
  if (meta.key) return homePush(meta.key, [record], null);
  if (meta.homeId) return memberPush(meta.homeId, [record], null);
  return [];
}

export async function respondEventRequestRemote(
  visitId: string,
  action: EventRequestAction,
  asProvider: boolean,
): Promise<{ status: EventRequestStatus; alreadyDecided: boolean }> {
  const meta = readMeta();
  if (!meta?.homeId) throw new Error('The home backup has not finished.');
  const { data, error } = await supabase.rpc('respond_event_request', {
    p_home_id: meta.homeId,
    p_visit_id: visitId,
    p_action: action,
    p_as_provider: asProvider,
  });
  if (error) throw new Error(error.message);
  const row = data as { status?: string; alreadyDecided?: boolean } | null;
  if (row?.status !== 'pending' && row?.status !== 'confirmed' && row?.status !== 'rejected') {
    throw new Error('Could not update that event.');
  }
  return { status: row.status, alreadyDecided: row.alreadyDecided === true };
}
