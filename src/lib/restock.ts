import { uid } from './time';
import type { HouseIssue, IssueKind, IssueStatus, IssueUrgency, State } from './types';

export const ISSUE_ROOMS = ['Kitchen', 'Bath', 'Laundry', 'Entry', 'Pets', 'Other'] as const;

export function issueTitle(kind: IssueKind, room: string, note: string): string {
  const clean = note.trim();
  if (clean) return clean;
  return kind === 'restock' ? `${room} supply is low` : `${room} needs a fix`;
}

export function flagIssue(input: {
  kind: IssueKind;
  room: string;
  urgency: IssueUrgency;
  spId: string;
  visitId?: string;
  note?: string;
  photoSrc?: string;
  mediaId?: string;
}): HouseIssue {
  const room = input.room.trim() || 'Kitchen';
  return {
    id: uid('iss'),
    kind: input.kind,
    title: issueTitle(input.kind, room, input.note ?? ''),
    room,
    urgency: input.urgency,
    status: 'open',
    spId: input.spId,
    visitId: input.visitId,
    photoSrc: input.photoSrc,
    mediaId: input.mediaId,
    note: (input.note ?? '').trim(),
    createdAt: new Date().toISOString(),
  };
}

export function openIssues(issues: HouseIssue[] | undefined): HouseIssue[] {
  return (issues ?? []).filter((row) => row.status === 'open' || row.status === 'ordered');
}

/** Open maintenance issues shown in the Fix Queue. Legacy restock rows stay in persisted state. */
export function openFixIssues(issues: HouseIssue[] | undefined): HouseIssue[] {
  return openIssues(issues).filter((row) => row.kind === 'issue');
}

export function setIssueStatus(issue: HouseIssue, status: IssueStatus): HouseIssue {
  return { ...issue, status, updatedAt: new Date().toISOString() };
}

export function helperCanFlag(persona: State['persona'], spId: string, activeSpId: string): boolean {
  return persona === 'provider' && Boolean(spId) && spId === activeSpId;
}

export function ownerCanResolve(persona: State['persona']): boolean {
  return persona === 'customer';
}
