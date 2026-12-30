import type { Visit, VisitTask } from './types';

function timeOf(value: string | null | undefined): number {
  const parsed = Date.parse(value ?? '');
  return Number.isFinite(parsed) ? parsed : 0;
}

function laterStamp(left?: string, right?: string): string | undefined {
  if (!left) return right;
  if (!right) return left;
  return timeOf(left) >= timeOf(right) ? left : right;
}

function earlierStamp(left?: string, right?: string): string | undefined {
  if (!left) return right;
  if (!right) return left;
  return timeOf(left) <= timeOf(right) ? left : right;
}

function mergePayment(local: Visit['paymentStatus'], remote: Visit['paymentStatus']): Visit['paymentStatus'] {
  const rank = { unpaid: 0, requested: 1, paid: 2 } as const;
  return (rank[local] ?? 0) >= (rank[remote] ?? 0) ? local : remote;
}

function mergeStatus(local: Visit, remote: Visit): Visit['status'] {
  if (local.status === 'cancelled' || remote.status === 'cancelled') return 'cancelled';
  if (local.checkedOutAt || remote.checkedOutAt || local.status === 'completed' || remote.status === 'completed') {
    return 'completed';
  }
  if (local.checkedInAt || remote.checkedInAt) {
    return local.status === 'awaiting' || remote.status === 'awaiting' ? 'scheduled' : (timeOf(local.updatedAt) >= timeOf(remote.updatedAt) ? local.status : remote.status);
  }
  return timeOf(local.updatedAt) >= timeOf(remote.updatedAt) ? local.status : remote.status;
}

/** Keep a completed task completed. A stale pull must not uncheck newer work. */
// TODO(NATIVE_APP_MIGRATION): LOCAL_CACHE_OPTIMIZATION — Monotonic checklist merge stops a stale local/remote pull from unchecking newer completions. Native app should store per-task server revisions.
export function mergeVisitChecklist(
  local: VisitTask[] | undefined,
  remote: VisitTask[] | undefined,
  localAt?: string,
  remoteAt?: string,
): VisitTask[] | undefined {
  if (!local?.length) return remote ?? local;
  if (!remote?.length) return local;
  const localTime = timeOf(localAt);
  const remoteTime = timeOf(remoteAt);
  const remoteIsStale = remoteTime > 0 && localTime > remoteTime;
  const byId = new Map(local.map((task) => [task.id, task]));
  for (const incoming of remote) {
    const current = byId.get(incoming.id);
    if (!current) {
      byId.set(incoming.id, incoming);
      continue;
    }
    if (remoteIsStale) {
      byId.set(incoming.id, {
        ...incoming,
        ...current,
        done: current.done || incoming.done,
        photoSrc: current.photoSrc || incoming.photoSrc,
        mediaId: current.mediaId || incoming.mediaId,
      });
      continue;
    }
    byId.set(incoming.id, {
      ...current,
      ...incoming,
      done: incoming.done || current.done,
      photoSrc: incoming.photoSrc || current.photoSrc,
      mediaId: incoming.mediaId || current.mediaId,
    });
  }
  return [...byId.values()];
}

/**
 * Field-level visit merge. Owner schedule edits keep Provider live check-in,
 * check-out, completion, checklist, proof, and payment fields, and vice versa.
 */
// TODO(NATIVE_APP_MIGRATION): LOCAL_CACHE_OPTIMIZATION — Field-level visit merge exists because Owner and Provider writes race through separate local caches. Native app should apply concurrent field patches on the server.
export function mergeVisitRecords(local: Visit | undefined, incoming: Visit): Visit {
  if (!local) return incoming;
  const localTime = timeOf(local.updatedAt);
  const remoteTime = timeOf(incoming.updatedAt);
  const schedule = localTime > remoteTime ? local : incoming;
  const other = schedule === local ? incoming : local;
  return {
    ...other,
    ...schedule,
    confirmProfile: incoming.confirmProfile ?? local.confirmProfile,
    checkedInAt: earlierStamp(local.checkedInAt, incoming.checkedInAt),
    checkedOutAt: laterStamp(local.checkedOutAt, incoming.checkedOutAt),
    checklist: mergeVisitChecklist(local.checklist, incoming.checklist, local.updatedAt, incoming.updatedAt),
    leaveChecklist: mergeVisitChecklist(local.leaveChecklist, incoming.leaveChecklist, local.updatedAt, incoming.updatedAt),
    proof: (local.proof?.length ?? 0) >= (incoming.proof?.length ?? 0) ? (local.proof ?? incoming.proof) : (incoming.proof ?? local.proof),
    paymentStatus: mergePayment(local.paymentStatus, incoming.paymentStatus),
    feedback: local.feedback && incoming.feedback
      ? (timeOf(local.feedback.createdAt) >= timeOf(incoming.feedback.createdAt) ? local.feedback : incoming.feedback)
      : (local.feedback ?? incoming.feedback),
    status: mergeStatus(local, incoming),
    eventStatus: mergeEventStatus(local.eventStatus, incoming.eventStatus, incoming),
    confirmStatus: mergeConfirmStatus(local.confirmStatus, incoming.confirmStatus),
    updatedAt: laterStamp(local.updatedAt, incoming.updatedAt) ?? incoming.updatedAt ?? local.updatedAt,
  };
}

function mergeEventStatus(local: Visit['eventStatus'] | undefined, remote: Visit['eventStatus'] | undefined, incoming: Visit): Visit['eventStatus'] {
  if (remote === 'pending' || remote === 'confirmed' || remote === 'rejected') return remote;
  if (!incoming.spId || incoming.status === 'cancelled') return undefined;
  return local;
}

function mergeConfirmStatus(local?: Visit['confirmStatus'], remote?: Visit['confirmStatus']): Visit['confirmStatus'] {
  if (remote === 'awaiting' || remote === 'yes' || remote === 'no') return remote;
  return local;
}

export function stableVisitStamp(visit: Pick<Visit, 'updatedAt' | 'createdAt' | 'start'>): string {
  return visit.updatedAt || visit.createdAt || visit.start || '1970-01-01T00:00:00.000Z';
}
