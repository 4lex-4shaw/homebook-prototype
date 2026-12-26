import { readMeta } from './householdCache';
import { supabase } from './supabaseClient';
import { mergeVisitChecklist } from './visitMerge';
import type { HouseIssue, KbProposal, PayRecord, Reimbursement, State, Visit } from './types';

function homeId(): string {
  return readMeta()?.homeId ?? '';
}

function liveHome(): boolean {
  const meta = readMeta();
  return Boolean(meta?.homeId) && meta?.role !== undefined;
}

export async function saveProviderVisit(visit: Visit): Promise<void> {
  if (!liveHome()) return;
  const { error } = await supabase.rpc('provider_visit_save', { p_home_id: homeId(), p_visit: visit });
  if (error) throw new Error(error.message);
}

export async function saveHouseIssue(issue: HouseIssue): Promise<void> {
  if (!liveHome()) return;
  const { error } = await supabase.rpc('house_issue_save', { p_home_id: homeId(), p_issue: issue });
  if (error) throw new Error(error.message);
}

export async function saveReimbursement(row: Reimbursement): Promise<void> {
  if (!liveHome()) return;
  const { error } = await supabase.rpc('reimbursement_save', { p_home_id: homeId(), p_row: row });
  if (error) throw new Error(error.message);
}

export async function savePayRecord(row: PayRecord): Promise<void> {
  if (!liveHome()) return;
  const { error } = await supabase.rpc('pay_record_save', { p_home_id: homeId(), p_row: row });
  if (error) throw new Error(error.message);
}

export async function saveKbProposal(proposal: KbProposal): Promise<void> {
  if (!liveHome()) return;
  const { error } = await supabase.rpc('kb_proposal_save', { p_home_id: homeId(), p_proposal: proposal });
  if (error) throw new Error(error.message);
}

export async function saveProviderInvoice(invoice: Record<string, unknown>): Promise<void> {
  if (!liveHome()) return;
  const { error } = await supabase.rpc('provider_invoice_save', { p_home_id: homeId(), p_invoice: invoice });
  if (error) throw new Error(error.message);
}

export async function saveProviderProfile(profile: { phone?: string; venmo?: string; zelle?: string; email?: string }): Promise<void> {
  if (!liveHome()) throw new Error('Open the client home, then save the profile.');
  const { error } = await supabase.rpc('provider_profile_save', { p_home_id: homeId(), p_profile: profile });
  if (error) throw new Error(error.message);
}

export async function pullPhase4(): Promise<Record<string, unknown> | null> {
  if (!liveHome()) return null;
  const { data, error } = await supabase.rpc('phase4_pull', { p_home_id: homeId() });
  if (error) throw new Error(error.message);
  return data && typeof data === 'object' ? data as Record<string, unknown> : null;
}

function text(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function tasks(value: unknown): Visit['checklist'] | undefined {
  if (!Array.isArray(value) || value.length === 0) return undefined;
  return value.flatMap((row) => {
    if (!row || typeof row !== 'object') return [];
    const item = row as Record<string, unknown>;
    const id = text(item.id);
    if (!id) return [];
    return [{
      id,
      label: text(item.label, 'Task'),
      done: Boolean(item.done),
      photoSrc: text(item.photoSrc) || undefined,
      mediaId: text(item.mediaId) || undefined,
    }];
  });
}

function proofs(value: unknown): Visit['proof'] | undefined {
  if (!Array.isArray(value) || value.length === 0) return undefined;
  return value.flatMap((row) => {
    if (!row || typeof row !== 'object') return [];
    const item = row as Record<string, unknown>;
    const id = text(item.id);
    if (!id) return [];
    return [{
      id,
      taskId: text(item.taskId) || undefined,
      mediaId: text(item.mediaId) || id,
      photoSrc: text(item.photoSrc) || undefined,
      caption: text(item.caption),
      createdAt: text(item.createdAt, new Date().toISOString()),
    }];
  });
}

function mergeRemoteReactions(messages: State['messages'], remote: unknown): State['messages'] {
  if (!Array.isArray(remote) || remote.length === 0) return messages;
  return messages.map((message) => {
    const rows = remote.filter((row) => row && typeof row === 'object' && (row as { message_id?: string }).message_id === message.id) as Array<{ emoji: string; actor_role: string }>;
    if (!rows.length) return message;
    return {
      ...message,
      reactions: rows.map((row) => ({
        emoji: row.emoji as '👍' | '❤️' | '✅',
        by: row.actor_role === 'provider' ? 'provider' as const : 'customer' as const,
        at: new Date().toISOString(),
      })),
    };
  });
}

function mergeRemoteReads(messages: State['messages'], remote: unknown): State['messages'] {
  if (!Array.isArray(remote) || remote.length === 0) return messages;
  return messages.map((message) => {
    const rows = remote.filter((row) => row && typeof row === 'object' && (row as { message_id?: string }).message_id === message.id) as Array<{
      reader_role?: string;
      seen_at?: string;
    }>;
    const seen = rows.find((row) => {
      const role = row.reader_role === 'provider' ? 'provider' : 'customer';
      return role !== message.from;
    });
    if (!seen?.seen_at) return message;
    if (message.seenAt && message.seenAt <= seen.seen_at) return message;
    return { ...message, seenAt: seen.seen_at, seenBy: seen.reader_role === 'provider' ? 'provider' : 'customer' };
  });
}

function mergeKbProposals(local: KbProposal[], remote: KbProposal[]): KbProposal[] {
  if (!remote.length) return local;
  const byId = new Map(local.map((row) => [row.id, row]));
  for (const row of remote) {
    const current = byId.get(row.id);
    if (!current) {
      byId.set(row.id, row);
      continue;
    }
    const remoteAt = Date.parse(row.history?.[row.history.length - 1]?.at || row.createdAt || '') || 0;
    const localAt = Date.parse(current.history?.[current.history.length - 1]?.at || current.createdAt || '') || 0;
    if (remoteAt >= localAt) byId.set(row.id, row);
  }
  return [...byId.values()];
}

// TODO(NATIVE_APP_MIGRATION): LOCAL_CACHE_OPTIMIZATION — Overlays phase4_pull onto the local visit/issue cache, including checklist timestamps. Native app should subscribe to visit_live and related tables as server state.
export function mergePhase4(state: State, remote: Record<string, unknown> | null): State {
  if (!remote) return state;
  const issues = Array.isArray(remote.issues) ? remote.issues : [];
  const reimbursements = Array.isArray(remote.reimbursements) ? remote.reimbursements : [];
  const pay = Array.isArray(remote.pay) ? remote.pay : [];
  const proposals = Array.isArray(remote.proposals) ? remote.proposals : [];
  const visitsLive = Array.isArray(remote.visits) ? remote.visits : [];
  const nextIssues = issues.flatMap((row) => {
    if (!row || typeof row !== 'object') return [];
    const item = row as Record<string, unknown>;
    const id = text(item.client_id) || text(item.id);
    if (!id) return [];
    return [{
      id,
      kind: (text(item.kind, 'issue') === 'restock' ? 'restock' : 'issue') as HouseIssue['kind'],
      title: text(item.title, 'Issue'),
      room: text(item.room),
      urgency: (text(item.urgency, 'soon') as HouseIssue['urgency']),
      status: (text(item.status, 'open') as HouseIssue['status']),
      spId: text(item.sp_id),
      visitId: text(item.visit_id) || undefined,
      note: text(item.note),
      createdAt: text(item.created_at, new Date().toISOString()),
      updatedAt: text(item.updated_at) || undefined,
    }];
  });
  const nextRei = reimbursements.flatMap((row) => {
    if (!row || typeof row !== 'object') return [];
    const item = row as Record<string, unknown>;
    const id = text(item.client_id) || text(item.id);
    if (!id) return [];
    return [{
      id,
      spId: text(item.sp_id),
      amount: Number(item.amount) || 0,
      note: text(item.note),
      status: text(item.status, 'submitted') as Reimbursement['status'],
      createdAt: text(item.created_at, new Date().toISOString()),
    }];
  });
  const nextPay = pay.flatMap((row) => {
    if (!row || typeof row !== 'object') return [];
    const item = row as Record<string, unknown>;
    const id = text(item.client_id) || text(item.id);
    if (!id) return [];
    return [{
      id,
      spId: text(item.sp_id),
      visitId: text(item.visit_id) || undefined,
      amount: Number(item.amount) || 0,
      memo: text(item.memo),
      status: text(item.status, 'requested') as PayRecord['status'],
      createdAt: text(item.created_at, new Date().toISOString()),
    }];
  });
  const nextProposals = proposals.filter((row): row is KbProposal => Boolean(row && typeof row === 'object' && typeof (row as KbProposal).id === 'string'));
  const remoteMedia = Array.isArray(remote.media) ? remote.media : [];
  const mediaByMessage = new Map(remoteMedia.flatMap((row) => {
    if (!row || typeof row !== 'object') return [];
    const item = row as Record<string, unknown>;
    const id = text(item.message_id);
    const path = text(item.media_path);
    return id && path ? [[id, item] as const] : [];
  }));
  const visitPatch = new Map(visitsLive.flatMap((row) => {
    if (!row || typeof row !== 'object') return [];
    const item = row as Record<string, unknown>;
    const id = text(item.visit_id);
    return id ? [[id, item] as const] : [];
  }));
  return {
    ...state,
    issues: Array.isArray(remote.issues)
      ? [
          ...nextIssues,
          ...(state.issues ?? []).filter((issue) => !nextIssues.some((row) => row.id === issue.id)),
        ]
      : state.issues,
    reimbursements: nextRei.length ? nextRei : state.reimbursements,
    payRecords: nextPay.length ? nextPay : state.payRecords,
    kbProposals: mergeKbProposals(state.kbProposals, nextProposals),
    messages: mergeRemoteReads(mergeRemoteReactions(state.messages, remote.reactions), remote.reads).map((message) => {
      const media = mediaByMessage.get(message.id);
      if (!media) return message;
      return {
        ...message,
        kind: message.kind ?? (text(media.kind) === 'voice' ? 'voice' : message.kind),
        media: {
          mediaId: message.media?.mediaId || message.id,
          mimeType: text(media.mime_type, message.media?.mimeType || 'audio/webm'),
          ...message.media,
          mediaPath: message.media?.mediaPath || text(media.media_path),
          transcript: message.media?.transcript || text(media.transcript) || undefined,
        },
      };
    }),
    visits: state.visits.map((visit) => {
      const live = visitPatch.get(visit.id);
      if (!live) return visit;
      const remoteAt = text(live.updated_at) || undefined;
      return {
        ...visit,
        checkedInAt: text(live.checked_in_at) || visit.checkedInAt,
        checkedOutAt: text(live.checked_out_at) || visit.checkedOutAt,
        checklist: mergeVisitChecklist(visit.checklist, tasks(live.checklist), visit.updatedAt, remoteAt) ?? visit.checklist,
        leaveChecklist: mergeVisitChecklist(visit.leaveChecklist, tasks(live.leave_checklist), visit.updatedAt, remoteAt) ?? visit.leaveChecklist,
        proof: proofs(live.proof) ?? visit.proof,
        updatedAt: remoteAt && (!visit.updatedAt || remoteAt > visit.updatedAt) ? remoteAt : visit.updatedAt,
      };
    }),
  };
}
