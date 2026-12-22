import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { mergePhase4 } from './providerRemote';
import { emptyHomeState } from '../data/load';

describe('provider writes and booking', () => {
  it('ships provider write RPCs and extends phase4_pull with proposals', () => {
    const sql = readFileSync(new URL('../../supabase/migrations/20261222192000_provider_writes.sql', import.meta.url), 'utf8');
    expect(sql).toContain('function public.provider_visit_save');
    expect(sql).toContain('function public.house_issue_save');
    expect(sql).toContain('function public.reimbursement_save');
    expect(sql).toContain('function public.pay_record_save');
    expect(sql).toContain('function public.kb_proposal_save');
    expect(sql).toContain("'proposals'");
    expect(sql).toContain('Apply after 20261222191000_provider_privacy_and_leave_home.sql');
  });

  it('merges remote issues onto the household state', () => {
    const next = mergePhase4(emptyHomeState(), {
      issues: [{ client_id: 'iss-1', kind: 'restock', title: 'Soap', room: 'Bath', urgency: 'soon', status: 'open', sp_id: 'sp-pat', note: '', created_at: '2026-12-22T12:00:00.000Z' }],
    });
    expect(next.issues?.[0]?.id).toBe('iss-1');
    expect(next.issues?.[0]?.title).toBe('Soap');
  });

  it('blocks past slots, waits for confirmation, and makes the yes link tappable', () => {
    const book = readFileSync(new URL('../pages/people.tsx', import.meta.url), 'utf8');
    const visits = readFileSync(new URL('../pages/visits.tsx', import.meta.url), 'utf8');
    const thread = readFileSync(new URL('../components/blocks.tsx', import.meta.url), 'utf8');
    const store = readFileSync(new URL('./store.tsx', import.meta.url), 'utf8');
    expect(book).toContain("described.state === 'past'");
    expect(book).toContain('Waiting for them to confirm');
    expect(visits).toContain('Confirm this visit');
    expect(thread).toContain('function MessageBody');
    expect(store).toContain('saveProviderVisit');
    expect(store).toContain('That time has already passed.');
  });
});
