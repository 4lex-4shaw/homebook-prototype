import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { houseRuleDraft, markThreadSeen, receiptWord, saveMessageAsHouseRule, toggleReaction } from './inboxRich';
import { cameraAvailable, filesystemReady, isNativePlatform, pushReady, shareText } from './native';
import { payHandoffs, reimbursementProblem, reviewReimbursement, helperSeesReimbursement, ownerCanReviewPay } from './pay';
import {
  helperCanCheckIn,
  helperSeesPay,
  helperSeesReimbursementPay,
  roleCanResolveIssue,
  roleCanReviewReimbursement,
} from './permissions';
import { flagIssue, helperCanFlag, openFixIssues, openIssues, ownerCanResolve, setIssueStatus } from './restock';
import { ensurePhase4State } from './phase4State';
import { emptyHomeState, freshState } from '../data/load';
import {
  checkInVisit,
  checkOutVisit,
  defaultLeaveChecklist,
  leaveReady,
  liveVisitLabel,
  toggleVisitTask,
} from './visitLive';
import type { Message, Visit } from './types';

const visit: Visit = {
  id: 'visit-live',
  spId: 'sp-maria',
  clientId: 'client-alex',
  start: '2026-12-21T16:00:00.000Z',
  end: '2026-12-21T19:00:00.000Z',
  status: 'scheduled',
  paymentStatus: 'unpaid',
  amount: 145,
};

const message: Message = {
  id: 'msg-rule',
  threadId: 'thread-maria',
  from: 'customer',
  body: 'Always leave the balcony door locked.',
  createdAt: '2026-12-21T12:00:00.000Z',
};

describe('inbox reactions, read receipts, and save as house rule', () => {
  it('toggles a reaction and marks the other side as seen', () => {
    const reacted = toggleReaction(undefined, '👍', 'customer', '2026-12-21T12:01:00.000Z');
    expect(reacted).toEqual([{ emoji: '👍', by: 'customer', at: '2026-12-21T12:01:00.000Z' }]);
    expect(toggleReaction(reacted, '👍', 'customer')).toEqual([]);
    const seen = markThreadSeen([message, { ...message, id: 'msg-2', from: 'provider' }], 'thread-maria', 'customer', '2026-12-21T12:02:00.000Z');
    expect(seen[0]?.seenAt).toBeUndefined();
    expect(seen[1]?.seenAt).toBe('2026-12-21T12:02:00.000Z');
    expect(markThreadSeen(seen, 'thread-maria', 'customer', '2026-12-21T12:03:00.000Z')).toBe(seen);
    expect(receiptWord({ ...message, seenAt: '2026-12-21T12:02:00.000Z' }, 'customer')).toBe('Seen');
  });

  it('turns any message into a saved house rule', () => {
    const state = { ...emptyHomeState(), messages: [message], threads: [{ id: 'thread-maria', spId: 'sp-maria', clientId: 'self' }] };
    const saved = saveMessageAsHouseRule(state, message.id);
    expect(saved?.itemId).toBeTruthy();
    expect(saved?.state.items[0]?.body).toContain('balcony door');
    expect(saved?.state.items[0]?.providerIds).toEqual(['sp-maria']);
    expect(saved?.state.items[0]?.audience).not.toEqual(['all']);
    expect(saved?.state.messages[0]?.savedAsKbItemId).toBe(saved?.itemId);
    expect(houseRuleDraft(message).title).toMatch(/balcony/i);
  });
});

describe('live visit check-in and checklists', () => {
  it('checks in, toggles tasks, and checks out after Before You Leave', () => {
    const arrived = checkInVisit(visit, '2026-12-21T16:01:00.000Z');
    expect(arrived.checkedInAt).toBe('2026-12-21T16:01:00.000Z');
    expect(liveVisitLabel(arrived)).toBe('Here now');
    const first = arrived.checklist?.[0];
    expect(first).toBeTruthy();
    const checked = toggleVisitTask(arrived, first!.id);
    expect(checked.checklist?.[0]?.done).toBe(true);
    expect(leaveReady(checked)).toBe(false);
    let leaving = checked;
    for (const task of defaultLeaveChecklist(visit.id)) leaving = toggleVisitTask(leaving, task.id, true);
    expect(leaveReady(leaving)).toBe(true);
    const done = checkOutVisit(leaving, '2026-12-21T18:50:00.000Z');
    expect(done.status).toBe('completed');
    expect(liveVisitLabel(done)).toBe('Checked out');
  });
});

describe('fix queue', () => {
  it('lets a helper flag an issue and an owner mark it resolved', () => {
    expect(helperCanFlag('provider', 'sp-maria', 'sp-maria')).toBe(true);
    expect(helperCanFlag('provider', 'sp-jordan', 'sp-maria')).toBe(false);
    expect(ownerCanResolve('customer')).toBe(true);
    expect(ownerCanResolve('provider')).toBe(false);
    const issue = flagIssue({ kind: 'issue', room: 'Entry', urgency: 'today', spId: 'sp-maria', note: 'Balcony latch sticks' });
    expect(issue.title).toBe('Balcony latch sticks');
    expect(openFixIssues([issue])).toHaveLength(1);
    expect(setIssueStatus(issue, 'resolved').status).toBe('resolved');
    expect(openFixIssues([setIssueStatus(issue, 'resolved')])).toHaveLength(0);
  });

  it('keeps legacy restock rows loadable without listing them in the fix queue', () => {
    const restock = flagIssue({ kind: 'restock', room: 'Kitchen', urgency: 'soon', spId: 'sp-maria', note: 'Dish soap is low' });
    expect(restock.kind).toBe('restock');
    expect(openIssues([restock])).toHaveLength(1);
    expect(openFixIssues([restock])).toHaveLength(0);
    expect(setIssueStatus(restock, 'restocked').status).toBe('restocked');
  });
});

describe('reimbursements and payment deep links', () => {
  it('builds Venmo, Zelle, and Apple Cash handoff rows and keeps helper pay private', () => {
    expect(reimbursementProblem(0, 'Bags')).toMatch(/amount/i);
    expect(reimbursementProblem(12.4, '')).toMatch(/note/i);
    expect(reimbursementProblem(12.4, 'Trash bags')).toBeNull();
    const rows = payHandoffs({ venmo: 'maria-cleans', zelle: 'maria.alvarez@email.test', appleCash: 'maria.alvarez@email.test' }, 12.4, 'Homebook receipt');
    expect(rows.map((row) => row.label)).toEqual(['Venmo', 'Zelle', 'Apple Cash']);
    expect(rows[0]?.href).toContain('venmo.com/maria-cleans');
    expect(rows[0]?.href).toContain('amount=12.40');
    expect(rows[1]?.copy).toContain('maria.alvarez@email.test');
    expect(rows[2]?.href).toContain('wallet.apple.com');
    const submitted = { id: 'rei-1', spId: 'sp-maria', amount: 12.4, note: 'Bags', status: 'submitted' as const, createdAt: visit.start };
    expect(reviewReimbursement(submitted, 'approved').status).toBe('approved');
    expect(helperSeesReimbursement('sp-maria', submitted)).toBe(true);
    expect(helperSeesReimbursement('sp-jordan', submitted)).toBe(false);
    expect(ownerCanReviewPay('customer')).toBe(true);
    expect(ownerCanReviewPay('provider')).toBe(false);
  });
});

describe('native plugin web fallbacks', () => {
  it('stays on web-safe adapters when Capacitor is not native', async () => {
    expect(isNativePlatform()).toBe(false);
    expect(await cameraAvailable()).toBe(true);
    expect(await filesystemReady()).toBe('web');
    expect(await pushReady()).toMatch(/web|unavailable/);
    const shared = await shareText({ title: 'Homebook', text: 'Pay Maria' });
    expect(['shared', 'copied', 'failed']).toContain(shared);
  });
});

describe('RLS and permission boundaries', () => {
  it('keeps check-in, issues, reimbursements, and pay on the right role', () => {
    expect(helperCanCheckIn('sp-maria', visit)).toBe(true);
    expect(helperCanCheckIn('sp-jordan', visit)).toBe(false);
    expect(helperSeesPay('sp-jordan', visit)).toBe(false);
    expect(helperSeesReimbursementPay('sp-jordan', { spId: 'sp-maria' })).toBe(false);
    expect(roleCanResolveIssue('helper')).toBe(false);
    expect(roleCanResolveIssue('owner')).toBe(true);
    expect(roleCanResolveIssue('co_owner')).toBe(true);
    expect(roleCanReviewReimbursement('helper')).toBe(false);
    expect(roleCanReviewReimbursement('co_owner')).toBe(true);
  });

  it('hydrates demo Phase 4 rows for inbox, visit, queue, and pay', () => {
    const demo = freshState();
    expect(demo.messages.some((row) => row.kind === 'voice')).toBe(true);
    expect(demo.messages.some((row) => row.media?.markup)).toBe(true);
    expect(demo.visits.some((row) => row.id === 'visit-maria-alex-today')).toBe(true);
    expect(demo.issues.length).toBeGreaterThan(0);
    expect(demo.reimbursements.length).toBeGreaterThan(0);
    const home = ensurePhase4State(emptyHomeState(), false);
    expect(home.issues).toEqual([]);
  });
});

describe('phase 4 migration', () => {
  const sql = readFileSync(new URL('../../supabase/migrations/20261221200000_phase4_inbox_visits_restock_pay.sql', import.meta.url), 'utf8');

  it('adds reactions, reads, media, live visits, issues, reimbursements, and pay with RLS', () => {
    expect(sql).toContain('household.message_reactions');
    expect(sql).toContain('household.message_reads');
    expect(sql).toContain('household.message_media');
    expect(sql).toContain('household.visit_live');
    expect(sql).toContain('household.house_issues');
    expect(sql).toContain('household.reimbursements');
    expect(sql).toContain('household.pay_records');
    expect(sql).toContain('enable row level security');
    expect(sql).toContain('caller_is_home_admin');
    expect(sql).toContain('caller_sp_id');
    expect(sql).toContain('reimbursement_review');
    expect(sql).not.toContain('service_role');
  });
});
