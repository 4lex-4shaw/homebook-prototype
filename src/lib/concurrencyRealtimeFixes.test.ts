import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { emptyHomeState } from '../data/load';
import { isHomeAdminMeta } from './coOwner';
import { convergeHousehold, mergeHousehold, recordsFromState, type RemoteRecord } from './household';
import { mergePhase4 } from './providerRemote';
import { mergeVisitChecklist, mergeVisitRecords } from './visitMerge';
import type { Message, Visit } from './types';

const sql = readFileSync(new URL('../../supabase/migrations/20261226010000_concurrency_realtime_fixes.sql', import.meta.url), 'utf8');
const sync = readFileSync(new URL('./homeSync.tsx', import.meta.url), 'utf8');
const thread = readFileSync(new URL('../pages/messages.tsx', import.meta.url), 'utf8');
const joinPage = readFileSync(new URL('../pages/joinRequests.tsx', import.meta.url), 'utf8');
const vendorPage = readFileSync(new URL('../pages/vendorPass.tsx', import.meta.url), 'utf8');
const owners = readFileSync(new URL('../components/CoOwnerPanel.tsx', import.meta.url), 'utf8');
const welcome = readFileSync(new URL('../pages/welcome.tsx', import.meta.url), 'utf8');
const store = readFileSync(new URL('./store.tsx', import.meta.url), 'utf8');

const visit: Visit = {
  id: 'visit-1',
  spId: 'sp-maria',
  clientId: 'client-alex',
  start: '2026-12-26T15:00:00.000Z',
  end: '2026-12-26T17:00:00.000Z',
  status: 'scheduled',
  paymentStatus: 'unpaid',
  amount: 120,
  notes: 'Use the side door',
  createdAt: '2026-12-20T12:00:00.000Z',
  updatedAt: '2026-12-26T14:00:00.000Z',
};

function remoteVisit(payload: Visit, updatedAt: string): RemoteRecord {
  return { kind: 'visit', id: payload.id, payload: { ...payload }, updated_at: updatedAt, deleted_at: null };
}

describe('visit updatedAt stability and concurrent field merge', () => {
  it('does not restamp an unchanged visit to now when packing records', () => {
    const state = emptyHomeState();
    state.visits = [{ ...visit, updatedAt: undefined }];
    const first = recordsFromState(state, [], '2026-12-26T18:00:00.000Z');
    const second = recordsFromState(state, [], '2026-12-26T19:00:00.000Z');
    expect(first.records[0]?.updated_at).toBe(visit.createdAt);
    expect(second.records[0]?.updated_at).toBe(first.records[0]?.updated_at);
    expect(first.records[0]?.updated_at).not.toBe('2026-12-26T18:00:00.000Z');
  });

  it('keeps a stored visit updatedAt instead of inventing now', () => {
    const state = emptyHomeState();
    state.visits = [visit];
    const packed = recordsFromState(state, [], '2026-12-26T20:00:00.000Z');
    expect(packed.records[0]?.updated_at).toBe(visit.updatedAt);
  });

  it('lets an Owner schedule edit keep Provider check-in and live fields', () => {
    const local: Visit = {
      ...visit,
      start: '2026-12-26T16:00:00.000Z',
      end: '2026-12-26T18:00:00.000Z',
      notes: 'Park in the driveway',
      updatedAt: '2026-12-26T15:10:00.000Z',
    };
    const remote: Visit = {
      ...visit,
      checkedInAt: '2026-12-26T15:01:00.000Z',
      checklist: [{ id: 'task-1', label: 'Kitchen', done: true }],
      paymentStatus: 'requested',
      updatedAt: '2026-12-26T15:05:00.000Z',
    };
    const merged = mergeVisitRecords(local, remote);
    expect(merged.start).toBe(local.start);
    expect(merged.notes).toBe(local.notes);
    expect(merged.checkedInAt).toBe(remote.checkedInAt);
    expect(merged.checklist?.[0]?.done).toBe(true);
    expect(merged.paymentStatus).toBe('requested');
  });

  it('lets a Provider completion survive a newer Owner schedule row from the server', () => {
    const local: Visit = {
      ...visit,
      checkedInAt: '2026-12-26T15:01:00.000Z',
      checkedOutAt: '2026-12-26T16:40:00.000Z',
      status: 'completed',
      updatedAt: '2026-12-26T16:40:00.000Z',
    };
    const remote: Visit = {
      ...visit,
      start: '2026-12-26T16:30:00.000Z',
      notes: 'Owner moved the visit',
      updatedAt: '2026-12-26T16:45:00.000Z',
    };
    const merged = mergeHousehold({ ...emptyHomeState(), visits: [local] }, [remoteVisit(remote, remote.updatedAt!)]);
    expect(merged.visits[0]?.start).toBe(remote.start);
    expect(merged.visits[0]?.checkedInAt).toBe(local.checkedInAt);
    expect(merged.visits[0]?.checkedOutAt).toBe(local.checkedOutAt);
    expect(merged.visits[0]?.status).toBe('completed');
  });

  it('converges a concurrent Owner edit without dropping Provider live fields', () => {
    const local = {
      ...emptyHomeState(),
      visits: [{
        ...visit,
        start: '2026-12-26T16:00:00.000Z',
        notes: 'Owner note',
        updatedAt: '2026-12-26T15:20:00.000Z',
      }],
    };
    const remote = remoteVisit({
      ...visit,
      checkedInAt: '2026-12-26T15:02:00.000Z',
      updatedAt: '2026-12-26T15:02:00.000Z',
    }, '2026-12-26T15:02:00.000Z');
    const next = convergeHousehold(local, [remote], [], '2026-12-26T15:00:00.000Z');
    expect(next.visits[0]?.start).toBe('2026-12-26T16:00:00.000Z');
    expect(next.visits[0]?.checkedInAt).toBe('2026-12-26T15:02:00.000Z');
  });

  it('stamps makeVisit and visit CTAs with updatedAt', () => {
    expect(store).toContain('updatedAt: new Date().toISOString()');
    expect(store).toContain("status: 'completed', updatedAt: new Date().toISOString()");
  });
});

describe('ThreadPage functional merge and checklist pulls', () => {
  it('merges phase4 against the latest store state so concurrent messages survive', () => {
    const stale = emptyHomeState();
    stale.messages = [{
      id: 'msg-old',
      threadId: 'thread-maria',
      from: 'customer',
      body: 'Earlier',
      createdAt: '2026-12-26T12:00:00.000Z',
    }];
    const latest = {
      ...stale,
      messages: [
        ...stale.messages,
        {
          id: 'msg-new',
          threadId: 'thread-maria',
          from: 'provider' as const,
          body: 'Arrived while the thread opened',
          createdAt: '2026-12-26T12:01:00.000Z',
        } satisfies Message,
      ],
    };
    const remote = { reads: [{ message_id: 'msg-old', reader_role: 'provider', seen_at: '2026-12-26T12:02:00.000Z' }] };
    const staleMerge = mergePhase4(stale, remote);
    const latestMerge = mergePhase4(latest, remote);
    expect(staleMerge.messages.map((row) => row.id)).toEqual(['msg-old']);
    expect(latestMerge.messages.map((row) => row.id)).toEqual(['msg-old', 'msg-new']);
    expect(thread).toContain('updateState((latest) => mergePhase4(latest, remote))');
    expect(thread).not.toContain('replaceState(mergePhase4(state, remote))');
  });

  it('does not let a stale phase4 pull uncheck a completed task', () => {
    const local = {
      ...emptyHomeState(),
      visits: [{
        ...visit,
        updatedAt: '2026-12-26T15:30:00.000Z',
        checklist: [{ id: 'task-1', label: 'Kitchen', done: true }],
      }],
    };
    const next = mergePhase4(local, {
      visits: [{
        visit_id: visit.id,
        updated_at: '2026-12-26T15:10:00.000Z',
        checklist: [{ id: 'task-1', label: 'Kitchen', done: false }],
      }],
    });
    expect(next.visits[0]?.checklist?.[0]?.done).toBe(true);
  });

  it('keeps a completed checklist item when timestamps are missing', () => {
    const merged = mergeVisitChecklist(
      [{ id: 'task-1', label: 'Kitchen', done: true }],
      [{ id: 'task-1', label: 'Kitchen', done: false }],
    );
    expect(merged?.[0]?.done).toBe(true);
  });
});

describe('join-approved member admin parity', () => {
  it('treats co-owner and cached join-approved members as home admins', () => {
    expect(isHomeAdminMeta({ key: '', homeId: 'home-1', role: 'co_owner', coOwner: true })).toBe(true);
    expect(isHomeAdminMeta({ key: '', homeId: 'home-1', role: 'customer', isOwner: false })).toBe(true);
    expect(isHomeAdminMeta({ key: 'recovery', homeId: 'home-1', role: 'customer', isOwner: true })).toBe(true);
    expect(isHomeAdminMeta({ key: '', homeId: 'home-1', role: 'provider' })).toBe(false);
  });

  it('pushes member edits for home admins, including join-approved members', () => {
    expect(sync).toContain('if (isHomeAdminMeta(current))');
    expect(sync).not.toContain("if (current.role === 'co_owner' || current.coOwner)");
  });

  it('approves join requests as co_owner and backfills without demoting owners', () => {
    expect(sql).toContain("values (v_row.home_id, v_row.requester_id, 'co_owner', false)");
    expect(sql).toContain("household.memberships.role = 'customer' and household.memberships.is_owner = false");
    expect(sql).toContain("m.role = 'customer'");
    expect(sql).toContain('m.is_owner = false');
    expect(sql).toContain("r.status = 'approved'");
    expect(sql).not.toContain("set role = 'customer'");
  });
});

describe('Realtime publication, provider records RLS, and live subscriptions', () => {
  it('adds provider record SELECT, publication tables, and home-scoped policies', () => {
    expect(sql).toContain('create policy records_provider_select');
    expect(sql).toContain('household.caller_can_select_provider_record');
    expect(sql).toContain("p_kind = 'provider'");
    expect(sql).toContain("p_kind = 'visit'");
    expect(sql).toContain("p_kind is distinct from 'note'");
    expect(sql).toContain('household.note_visible_to_provider');
    expect(sql).toContain('household.provider_sp_id');
    for (const table of [
      'magic_invites',
      'vendor_passes',
      'home_join_requests',
      'home_transfers',
      'visit_live',
      'house_issues',
      'reimbursements',
      'pay_records',
      'kb_proposals',
      'message_reactions',
      'message_media',
      'invites',
    ]) {
      expect(sql).toContain(`'${table}'`);
      expect(sql).toContain(`grant select on table household.${table} to authenticated`);
    }
    expect(sql).toContain('not exists');
    expect(sql).toContain('alter publication supabase_realtime add table household.%I');
    expect(sql).toContain('create policy home_join_requests_select');
    expect(sql).toContain('create policy vendor_passes_admin_select');
    expect(sql).toContain('create policy magic_invites_admin_select');
    expect(sql).toContain('create policy home_transfers_select');
  });

  it('subscribes HomeSync to homes, records, and phase4 tables and tears down on home switch', () => {
    expect(sync).toContain("table: 'records'");
    expect(sync).toContain("table: 'homes', filter: `id=eq.${homeListen}`");
    expect(sync).toContain("table: 'visit_live'");
    expect(sync).toContain("table: 'house_issues'");
    expect(sync).toContain('removeChannel(channel)');
    expect(sync).toContain('handle?.unsubscribe()');
  });

  it('wires page-level Realtime with teardown for join requests, passes, invites, and transfers', () => {
    expect(joinPage).toContain("table: 'home_join_requests'");
    expect(joinPage).toContain('handle.unsubscribe()');
    expect(vendorPage).toContain("table: 'vendor_passes'");
    expect(vendorPage).toContain('handle.unsubscribe()');
    expect(owners).toContain("table: 'magic_invites'");
    expect(owners).toContain('stopInvites.unsubscribe()');
    expect(welcome).toContain("table: 'home_transfers'");
    expect(welcome).toContain("table: 'memberships'");
    expect(welcome).toContain('handle.unsubscribe()');
  });
});

const realtime = vi.hoisted(() => {
  const channelOn = vi.fn().mockReturnThis();
  const channelSubscribe = vi.fn();
  const channel = { on: channelOn, subscribe: channelSubscribe };
  const removeChannel = vi.fn();
  return { channelOn, channelSubscribe, channel, removeChannel };
});

vi.mock('./supabaseClient', () => ({
  supabase: {
    channel: vi.fn(() => realtime.channel),
    removeChannel: (...args: unknown[]) => realtime.removeChannel(...args),
  },
}));

describe('homeRealtime subscribe and teardown', () => {
  afterEach(() => {
    realtime.channelOn.mockClear();
    realtime.channelSubscribe.mockClear();
    realtime.removeChannel.mockClear();
  });

  it('subscribes to the requested household tables and removes the channel', async () => {
    const { watchHomeTables } = await import('./homeRealtime');
    const handle = watchHomeTables('homes-home-1', [
      { table: 'homes', filter: 'id=eq.home-1' },
      { table: 'records', filter: 'home_id=eq.home-1' },
    ], () => undefined);
    expect(realtime.channelOn).toHaveBeenCalledTimes(2);
    expect(realtime.channelSubscribe).toHaveBeenCalled();
    handle.unsubscribe();
    expect(realtime.removeChannel).toHaveBeenCalledWith(realtime.channel);
  });
});
