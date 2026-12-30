import type { Visit, VisitProof, VisitTask } from './types';

export const DEFAULT_TASKS = ['Kitchen & espresso wand wipe', 'Wool laundry cold cycle', 'Double-lock deadbolt'];
export const LEAVE_TASKS = ['Lock the door', 'Set the alarm', 'Lights and appliances off'];

export function defaultChecklist(visitId: string): VisitTask[] {
  return DEFAULT_TASKS.map((label, index) => ({ id: `${visitId}-task-${index + 1}`, label, done: false }));
}

export function defaultLeaveChecklist(visitId: string): VisitTask[] {
  return LEAVE_TASKS.map((label, index) => ({ id: `${visitId}-leave-${index + 1}`, label, done: false }));
}

export function ensureVisitLists(visit: Visit): Visit {
  return {
    ...visit,
    checklist: visit.checklist?.length ? visit.checklist : defaultChecklist(visit.id),
    leaveChecklist: visit.leaveChecklist?.length ? visit.leaveChecklist : defaultLeaveChecklist(visit.id),
    proof: visit.proof ?? [],
  };
}

export function visitDeclined(visit: Pick<Visit, 'eventStatus' | 'confirmStatus'>): boolean {
  return visit.eventStatus === 'rejected' || visit.confirmStatus === 'no';
}

export function liveVisitLabel(visit: Visit): string {
  if (visit.checkedOutAt || visit.status === 'completed') return 'Checked out';
  if (visit.checkedInAt) return 'Here now';
  if (visit.status === 'cancelled') return 'Cancelled';
  if (visitDeclined(visit)) return 'Rejected';
  if (visit.eventStatus === 'confirmed') return 'Confirmed';
  if (visit.status === 'scheduled') return 'Scheduled';
  if (visit.eventStatus === 'pending') return 'Pending';
  if (visit.status === 'awaiting') return 'Waiting';
  return visit.status;
}

/** Section heading on the visit page. Matches the visit chip once work has started or finished. */
export function visitSectionLabel(visit: Visit): string {
  if (visit.checkedOutAt || visit.status === 'completed') return 'Checked out';
  if (visit.checkedInAt) return 'Live visit';
  return liveVisitLabel(visit);
}

export function checkInVisit(visit: Visit, at = new Date().toISOString()): Visit {
  if (visit.status === 'cancelled' || visit.status === 'completed' || visitDeclined(visit)) return visit;
  const ready = ensureVisitLists(visit);
  return { ...ready, checkedInAt: ready.checkedInAt ?? at, status: ready.status === 'awaiting' ? 'scheduled' : ready.status, updatedAt: at };
}

export function checkOutVisit(visit: Visit, at = new Date().toISOString()): Visit {
  if (!visit.checkedInAt) return visit;
  return { ...ensureVisitLists(visit), checkedOutAt: at, status: 'completed', updatedAt: at };
}

export function toggleVisitTask(visit: Visit, taskId: string, leave = false): Visit {
  const ready = ensureVisitLists(visit);
  const key = leave ? 'leaveChecklist' : 'checklist';
  const list = ready[key] ?? [];
  return {
    ...ready,
    updatedAt: new Date().toISOString(),
    [key]: list.map((task) => (task.id === taskId ? { ...task, done: !task.done } : task)),
  };
}

export function addVisitProof(visit: Visit, proof: VisitProof): Visit {
  const ready = ensureVisitLists(visit);
  const checklist = proof.taskId
    ? (ready.checklist ?? []).map((task) => (task.id === proof.taskId ? { ...task, done: true, photoSrc: proof.photoSrc, mediaId: proof.mediaId } : task))
    : ready.checklist;
  return { ...ready, checklist, proof: [...(ready.proof ?? []), proof], updatedAt: proof.createdAt || new Date().toISOString() };
}

export function leaveReady(visit: Visit): boolean {
  const list = visit.leaveChecklist?.length ? visit.leaveChecklist : defaultLeaveChecklist(visit.id);
  return list.every((task) => task.done);
}

export function markLeaveChecklistDone(visit: Visit): Visit {
  const ready = ensureVisitLists(visit);
  return {
    ...ready,
    updatedAt: new Date().toISOString(),
    leaveChecklist: (ready.leaveChecklist ?? []).map((task) => ({ ...task, done: true })),
  };
}

export function visitsInProgress(visits: Visit[]): Visit[] {
  return visits.filter((visit) => visit.checkedInAt && !visit.checkedOutAt && visit.status !== 'cancelled');
}
