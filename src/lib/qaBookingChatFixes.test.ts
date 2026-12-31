import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { describeSlot } from './schedule';
import { messageAuthorLabel } from './messageAuthor';
import { recordsFromState } from './household';
import { emptyHomeState } from '../data/load';
import { clearHomeCache } from './householdCache';
import { VENDOR_PASS_KEY } from './vendorPass';
import type { Visit } from './types';

describe('retest fixes for booking, chat, and leftover observations', () => {
  it('closes a slot whose start time has already passed', () => {
    const start = new Date(Date.now() - 2 * 60 * 60_000).toISOString();
    const end = new Date(Date.now() + 30 * 60_000).toISOString();
    expect(describeSlot([], [], { start, end, clientId: 'alex' }).state).toBe('past');
  });

  it('names the author instead of You or Home for another person', () => {
    expect(messageAuthorLabel({
      message: { from: 'customer', authorUserId: 'user-b', authorName: 'Riley' },
      viewerUserId: 'user-a',
      persona: 'customer',
      demo: false,
      providerFirst: 'Pat',
    })).toBe('Riley');
    expect(messageAuthorLabel({
      message: { from: 'customer', authorUserId: 'user-a', authorName: 'Alex' },
      viewerUserId: 'user-a',
      persona: 'customer',
      demo: false,
      providerFirst: 'Pat',
    })).toBe('Alex');
    expect(messageAuthorLabel({
      message: { from: 'customer', authorUserId: 'user-a', authorName: 'fv5z2nvm+pm2conf' },
      viewerUserId: 'user-b',
      persona: 'customer',
      demo: false,
      providerFirst: 'Pat',
    })).toBe('Homeowner');
  });

  it('keeps confirmProfile off the household backup payload', () => {
    const state = emptyHomeState();
    const visit = {
      id: 'visit-1',
      spId: 'sp-pat',
      clientId: 'self',
      start: '2026-12-22T15:00:00.000Z',
      end: '2026-12-22T16:00:00.000Z',
      status: 'awaiting',
      paymentStatus: 'unpaid',
      amount: 0,
      confirmProfile: { notes: 'Pays late' },
    } as Visit;
    state.visits = [visit];
    const packed = recordsFromState(state, [], visit.start);
    expect(packed.records[0]?.payload.confirmProfile).toBeUndefined();
  });

  it('points Book a visit at People, names Schedule, and keeps Settings off the backup page', () => {
    const home = readFileSync(new URL('../pages/home.tsx', import.meta.url), 'utf8');
    const people = readFileSync(new URL('../pages/people.tsx', import.meta.url), 'utf8');
    const settings = readFileSync(new URL('../pages/settings.tsx', import.meta.url), 'utf8');
    const welcome = readFileSync(new URL('../pages/welcome.tsx', import.meta.url), 'utf8');
    const visits = readFileSync(new URL('../pages/visits.tsx', import.meta.url), 'utf8');
    const invite = readFileSync(new URL('../pages/helperInvite.tsx', import.meta.url), 'utf8');
    const sync = readFileSync(new URL('./homeSync.tsx', import.meta.url), 'utf8');
    const sql = readFileSync(new URL('../../supabase/migrations/20261222200000_message_authors_and_visit_privacy.sql', import.meta.url), 'utf8');
    expect(home).toContain('to="/people"');
    expect(home).not.toContain('to="/schedule" className="btn btn-ghost">Book a visit');
    expect(people).not.toContain('visits page');
    expect(settings).toContain('to="/backup"');
    expect(settings).toContain('LogOutButton');
    expect(welcome).toContain('Send link');
    expect(welcome).not.toContain('Send code');
    expect(visits).toContain('listedProvider');
    expect(invite).toContain('You are signed in. Open the home packet.');
    expect(sync).toContain('next = await absorbMessages(next);\n          next = materializeAcceptedVisits(next);\n          next = mergePhase4(next, await pullPhase4()');
    expect(sync).toContain('next = await absorbMessages(stateRef.current);\n        next = materializeAcceptedVisits(next);\n        next = mergePhase4(next, await pullPhase4()');
    expect(sql).toContain("'authorUserId'");
    expect(sql).toContain("payload - 'confirmProfile'");
    expect(sql).toContain('Apply after 20261222195000_message_reactions.sql');
  });

  it('clears cached vendor passes when the home cache is cleared', () => {
    const memory = new Map<string, string>();
    const storage = {
      getItem: (key: string) => memory.get(key) ?? null,
      setItem: (key: string, value: string) => {
        memory.set(key, value);
      },
      removeItem: (key: string) => {
        memory.delete(key);
      },
    };
    const previous = globalThis.localStorage;
    Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true });
    memory.set(VENDOR_PASS_KEY, JSON.stringify([{ token: 'door', entryNotes: [{ body: 'Code 1948' }] }]));
    clearHomeCache();
    expect(memory.get(VENDOR_PASS_KEY)).toBeUndefined();
    Object.defineProperty(globalThis, 'localStorage', { value: previous, configurable: true });
  });
});
