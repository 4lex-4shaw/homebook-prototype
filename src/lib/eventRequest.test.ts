import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  applyEventRequestDecision,
  eventRequestMessageId,
  eventRequestStatusFromProposal,
  eventRequestStatusOf,
  isOwnerCreatedEvent,
  eventRequestBody,
  localEventRequestMessage,
  stampVisitEventStatus,
} from './eventRequest';
import { formatOneTimeWhen } from './eventRequestCopy';
import { emptyHomeState } from '../data/load';
import type { Visit } from './types';

const sql = readFileSync(new URL('../../supabase/migrations/20261230110000_event_request_confirm_reject.sql', import.meta.url), 'utf8');

const visit: Visit = {
  id: 'visit-piano1',
  spId: 'sp-lena',
  clientId: 'home',
  start: '2026-12-30T18:00:00.000Z',
  end: '2026-12-30T19:00:00.000Z',
  status: 'awaiting',
  paymentStatus: 'unpaid',
  amount: 0,
  title: 'Piano lesson',
  kind: 'booking',
  eventStatus: 'pending',
  confirmStatus: 'awaiting',
};

describe('event request confirmation', () => {
  it('treats titled owner events as confirmable and skips visits with no provider', () => {
    expect(isOwnerCreatedEvent(visit)).toBe(true);
    expect(eventRequestStatusOf(visit)).toBe('pending');
    expect(eventRequestStatusOf({ ...visit, spId: '', eventStatus: undefined, confirmStatus: undefined, status: 'scheduled', kind: 'adhoc' })).toBeNull();
    expect(eventRequestMessageId(visit.id)).toBe('er-visit-piano1');
  });

  it('applies confirm once and ignores a later reject on the same device cache', () => {
    const state = {
      ...emptyHomeState(),
      visits: [visit],
      messages: [localEventRequestMessage(visit, 'thread-sp-lena')],
    };
    const confirmed = applyEventRequestDecision(state, visit.id, 'confirmed', '2026-12-29T18:00:00.000Z');
    expect(confirmed.visits[0]?.eventStatus).toBe('confirmed');
    expect(confirmed.visits[0]?.status).toBe('scheduled');
    expect(confirmed.messages[0]?.proposal?.status).toBe('accepted');
    const again = applyEventRequestDecision(confirmed, visit.id, 'rejected', '2026-12-29T18:01:00.000Z');
    expect(again.visits[0]?.eventStatus).toBe('confirmed');
    expect(eventRequestStatusFromProposal(again.messages[0]?.proposal)).toBe('confirmed');
  });

  it('keeps a rejected event on the calendar as scheduled with a rejected stamp', () => {
    const rejected = stampVisitEventStatus(visit, 'rejected', '2026-12-29T18:00:00.000Z');
    expect(rejected.status).toBe('scheduled');
    expect(rejected.eventStatus).toBe('rejected');
    expect(rejected.confirmStatus).toBe('no');
  });

  it('creates the request on the server and lets the first confirm or reject win', () => {
    expect(sql).toContain('create table if not exists household.event_requests');
    expect(sql).toContain('on conflict (home_id, visit_id) do nothing');
    expect(sql).toContain('on conflict (home_id, id) do nothing');
    expect(sql).toContain("and status = 'pending'");
    expect(sql).toContain('respond_event_request');
    expect(sql).toContain('grant select on table household.event_requests to authenticated');
    expect(sql).toContain('replica identity full');
    expect(sql).toContain('Do not apply this from the coding agent against production');
    expect(sql).toContain('household.caller_is_home_admin(p_home_id)');
    expect(sql).toContain("tg_op is distinct from 'INSERT'");
    expect(sql).not.toContain('to anon');
    expect(sql).toContain('Apply after 20261229193000_visit_occurrence_exceptions.sql');
    expect(sql).toContain("tg_op is distinct from 'INSERT'");
    expect(sql).toContain('apply_phone_confirmation_to_event_request');
    expect(sql).not.toContain('create or replace function household.expand_visit_windows');
    expect(sql).not.toContain('create or replace function public.provider_pull');
    expect(sql).not.toContain('create or replace function household.assigned_event_provider');
    expect(sql).toContain('Please reply YES to confirm, or NO to reject.');
    expect(sql).toContain('home_messages_event_reply');
    expect(sql).toContain('finish_event_request_decision');
  });

  it('treats an owner Request a visit booking as confirmable', () => {
    expect(isOwnerCreatedEvent({ ...visit, title: undefined, kind: 'booking' })).toBe(true);
    expect(eventRequestBody({ ...visit, title: undefined }, 'Lena QA', 'Alex')).toBe(
      `Lena, Alex has requested a one-time appointment for ${formatOneTimeWhen(visit.start, visit.end)}. Please reply YES to confirm, or NO to reject.`,
    );
  });

  it('does not treat an older awaiting visit as a new confirmation request', () => {
    expect(eventRequestStatusOf({
      ...visit,
      eventStatus: undefined,
      confirmStatus: 'awaiting',
      status: 'awaiting',
    })).toBeNull();
  });
});
