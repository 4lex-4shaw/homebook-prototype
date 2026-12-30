import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { applyYes } from './confirmVisit';
import { applyEventRequestDecision, applyTypedEventReply } from './eventRequest';
import { visitEvents, visitOnConfirmedCalendar } from './calendar';
import { emptyHomeState } from '../data/load';
import type { Visit } from './types';

const sql = readFileSync(new URL('../../supabase/migrations/20261230180000_confirmed_visit_calendar.sql', import.meta.url), 'utf8');
const calendarPage = readFileSync(new URL('../pages/calendar.tsx', import.meta.url), 'utf8');

const pending: Visit = {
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
  confirmToken: 'token-piano',
};

describe('confirmed visit calendar migration', () => {
  it('stores confirmed occurrences for owners and the assigned provider without rewriting visit rows', () => {
    expect(sql).toContain('create table if not exists household.calendar_entries');
    expect(sql).toContain('household.visit_on_confirmed_calendar');
    expect(sql).toContain('household.replace_visit_calendar_entries');
    expect(sql).toContain('household.expand_visit_windows');
    expect(sql).toContain('occurrenceExceptions');
    expect(sql).toContain('records_calendar_sync');
    expect(sql).toContain('after insert or update of payload, deleted_at');
    expect(sql).toContain('grant select on table household.calendar_entries to authenticated');
    expect(sql).toContain('replica identity full');
    expect(sql).toContain('alter publication supabase_realtime add table household.calendar_entries');
    expect(sql).toContain('household.caller_is_home_admin(home_id)');
    expect(sql).toContain('sp_id = (select household.caller_sp_id(home_id))');
    expect(sql).toContain('Visit payloads stay unchanged');
    expect(sql).toContain('Do not apply this from the coding agent against production');
    expect(sql).toContain('Apply after 20261230170000');
    expect(sql).not.toContain('create or replace function public.member_push');
    expect(sql).not.toContain('create or replace function public.home_push');
    expect(sql).not.toContain('create or replace function public.accept_magic_invite');
    expect(sql).not.toContain('create or replace function household.sync_event_request_from_visit');
    expect(sql).not.toContain('update household.records');
  });

  it('removes the Schedule add-to-calendar prompt that downloaded an ics file', () => {
    expect(calendarPage).not.toContain('Add to my calendar');
    expect(calendarPage).not.toContain('eventIcs');
    expect(calendarPage).not.toContain('Calendar file downloaded');
  });
});

describe('confirmation paths put the visit on the calendar', () => {
  it('adds the visit after the provider taps Confirm', () => {
    const next = applyEventRequestDecision({ ...emptyHomeState(), visits: [pending] }, pending.id, 'confirmed');
    expect(visitOnConfirmedCalendar(next.visits[0]!)).toBe(true);
    expect(visitEvents(next.visits, () => 'Lena')[0]?.confirmed).toBe(true);
  });

  it('adds the visit after the provider replies YES in chat', () => {
    const state = {
      ...emptyHomeState(),
      persona: 'provider' as const,
      activeSpId: 'sp-lena',
      visits: [pending],
      threads: [{ id: 'thread-sp-lena', spId: 'sp-lena', clientId: 'home' }],
      messages: [{
        id: 'er-visit-piano1',
        threadId: 'thread-sp-lena',
        from: 'customer' as const,
        body: 'Lena, Alex has requested a one-time appointment. Please reply YES to confirm, or NO to reject.',
        createdAt: '2026-12-29T12:00:00.000Z',
        proposal: { kind: 'event_request' as const, status: 'pending' as const, visitId: pending.id, slots: [{ start: pending.start, end: pending.end }] },
      }],
    };
    const next = applyTypedEventReply(state, 'thread-sp-lena', 'YES');
    expect(next.visits[0]?.eventStatus).toBe('confirmed');
    expect(visitOnConfirmedCalendar(next.visits[0]!)).toBe(true);
  });

  it('adds the visit after a phone YES', () => {
    const next = applyYes({ ...emptyHomeState(), visits: [pending], appointments: [] }, 'token-piano');
    expect(next.visits[0]?.eventStatus).toBe('confirmed');
    expect(visitOnConfirmedCalendar(next.visits[0]!)).toBe(true);
  });

  it('puts a provider-created scheduled visit on the calendar without a confirm prompt', () => {
    const created: Visit = {
      ...pending,
      status: 'scheduled',
      eventStatus: undefined,
      confirmStatus: undefined,
      confirmToken: undefined,
    };
    expect(visitOnConfirmedCalendar(created)).toBe(true);
  });

  it('takes a later reject off the confirmed calendar', () => {
    const confirmed = applyEventRequestDecision({ ...emptyHomeState(), visits: [pending] }, pending.id, 'confirmed');
    const rejected = {
      ...confirmed.visits[0]!,
      eventStatus: 'rejected' as const,
      confirmStatus: 'no' as const,
    };
    expect(visitOnConfirmedCalendar(rejected)).toBe(false);
  });
});
