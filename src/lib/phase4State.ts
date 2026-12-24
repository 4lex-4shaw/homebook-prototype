import { demoWaveform } from './voiceMemo';
import { defaultChecklist, defaultLeaveChecklist } from './visitLive';
import type { HouseIssue, Message, PayRecord, Reimbursement, State, Visit } from './types';

export function emptyPhase4(): Pick<State, 'issues' | 'reimbursements' | 'payRecords'> {
  return { issues: [], reimbursements: [], payRecords: [] };
}

function demoMessages(existing: Message[]): Message[] {
  if (existing.some((row) => row.id === 'msg-maria-voice')) return existing;
  const extra: Message[] = [
    {
      id: 'msg-maria-voice',
      threadId: 'thread-maria',
      from: 'provider',
      body: 'Voice memo',
      createdAt: new Date(Date.now() - 36 * 60_000).toISOString(),
      kind: 'voice',
      media: {
        mediaId: 'voice-maria-demo',
        mimeType: 'audio/webm',
        durationSec: 6,
        waveform: demoWaveform(11),
        transcript: 'The espresso machine is wiped dry. I left the wand uncovered so it can air.',
      },
      reactions: [{ emoji: '👍', by: 'customer', at: new Date(Date.now() - 30 * 60_000).toISOString() }],
      seenAt: new Date(Date.now() - 28 * 60_000).toISOString(),
      seenBy: 'customer',
    },
    {
      id: 'msg-maria-markup',
      threadId: 'thread-maria',
      from: 'customer',
      body: 'Please wipe only this side of the espresso machine.',
      createdAt: new Date(Date.now() - 24 * 60_000).toISOString(),
      kind: 'photo',
      media: {
        mediaId: 'markup-espresso-demo',
        mimeType: 'image/svg+xml',
        photoSrc: 'images/espresso.svg',
        markup: true,
      },
      reactions: [{ emoji: '✅', by: 'provider', at: new Date(Date.now() - 20 * 60_000).toISOString() }],
      seenAt: new Date(Date.now() - 18 * 60_000).toISOString(),
      seenBy: 'provider',
    },
    {
      id: 'msg-maria-card-visit',
      threadId: 'thread-maria',
      from: 'provider',
      body: 'Visit summary',
      createdAt: new Date(Date.now() - 16 * 60_000).toISOString(),
      kind: 'card',
      card: {
        kind: 'visit_summary',
        title: 'Today’s clean is underway',
        body: 'Kitchen and plants are done. Bathrooms next.',
        visitId: 'visit-maria-alex-today',
      },
    },
    {
      id: 'msg-maria-card-restock',
      threadId: 'thread-maria',
      from: 'provider',
      body: 'Dish soap is running low.',
      createdAt: new Date(Date.now() - 12 * 60_000).toISOString(),
      kind: 'card',
      card: {
        kind: 'restock_alert',
        title: 'Dish soap is low',
        body: 'Kitchen · soon',
        issueId: 'iss-soap',
      },
    },
    {
      id: 'msg-maria-rule',
      threadId: 'thread-maria',
      from: 'customer',
      body: 'Always leave the balcony door locked, even for a short walk.',
      createdAt: new Date(Date.now() - 8 * 60_000).toISOString(),
    },
  ];
  return [...existing, ...extra];
}

export function demoIssues(): HouseIssue[] {
  return [
    {
      id: 'iss-soap',
      kind: 'restock',
      title: 'Dish soap is low',
      room: 'Kitchen',
      urgency: 'soon',
      status: 'open',
      spId: 'sp-maria',
      visitId: 'visit-maria-alex-today',
      note: 'The blue bottle is almost empty.',
      createdAt: new Date(Date.now() - 12 * 60_000).toISOString(),
    },
    {
      id: 'iss-latch',
      kind: 'issue',
      title: 'Balcony latch sticks',
      room: 'Entry',
      urgency: 'today',
      status: 'open',
      spId: 'sp-maria',
      note: 'Needs a firm lift to lock.',
      createdAt: new Date(Date.now() - 50 * 60_000).toISOString(),
    },
  ];
}

function demoReimbursements(): Reimbursement[] {
  return [
    {
      id: 'rei-bags',
      spId: 'sp-maria',
      amount: 12.4,
      note: 'Trash bags from the corner shop.',
      receiptSrc: 'images/vacuum.svg',
      status: 'submitted',
      createdAt: new Date(Date.now() - 90 * 60_000).toISOString(),
    },
  ];
}

function demoPayRecords(): PayRecord[] {
  return [
    {
      id: 'pay-maria-c',
      spId: 'sp-maria',
      visitId: 'visit-maria-alex-c',
      amount: 145,
      method: 'venmo',
      memo: 'Homebook · Clean · last visit',
      status: 'paid',
      createdAt: new Date(Date.now() - 20 * 60 * 60_000).toISOString(),
    },
  ];
}

function withTodayVisit(visits: Visit[]): Visit[] {
  if (visits.some((visit) => visit.id === 'visit-maria-alex-today')) {
    return visits.map((visit) =>
      visit.id === 'visit-maria-alex-today'
        ? {
            ...visit,
            checklist: visit.checklist?.length ? visit.checklist : defaultChecklist(visit.id),
            leaveChecklist: visit.leaveChecklist?.length ? visit.leaveChecklist : defaultLeaveChecklist(visit.id),
          }
        : visit,
    );
  }
  const start = new Date();
  start.setHours(16, 0, 0, 0);
  const end = new Date();
  end.setHours(19, 0, 0, 0);
  const visit: Visit = {
    id: 'visit-maria-alex-today',
    spId: 'sp-maria',
    clientId: 'client-alex',
    start: start.toISOString(),
    end: end.toISOString(),
    status: 'scheduled',
    paymentStatus: 'unpaid',
    amount: 145,
    checklist: defaultChecklist('visit-maria-alex-today'),
    leaveChecklist: defaultLeaveChecklist('visit-maria-alex-today'),
    proof: [],
  };
  return [...visits, visit];
}

export function ensurePhase4State(state: State, demo: boolean): State {
  const next: State = {
    ...state,
    issues: Array.isArray(state.issues) ? state.issues : [],
    reimbursements: Array.isArray(state.reimbursements) ? state.reimbursements : [],
    payRecords: Array.isArray(state.payRecords) ? state.payRecords : [],
    providers: state.providers.map((provider) =>
      provider.id === 'sp-maria' && !provider.appleCash ? { ...provider, appleCash: 'maria.alvarez@email.test' } : provider,
    ),
  };
  if (!demo) return next;
  return {
    ...next,
    messages: demoMessages(next.messages),
    visits: withTodayVisit(next.visits),
    issues: Array.isArray(state.issues) ? next.issues : demoIssues(),
    reimbursements: next.reimbursements.length ? next.reimbursements : demoReimbursements(),
    payRecords: next.payRecords.length ? next.payRecords : demoPayRecords(),
  };
}
