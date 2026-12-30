import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyHomeState } from '../data/load';
import {
  badgeCountNormalized,
  badgeDocumentTitle,
  buildBadgeFaviconDataUrl,
  syncAppBadge,
} from './appBadge';
import {
  MESSAGES_SEEN_EVENT,
  markMessagesSeen,
  messageReadState,
  threadUnreadCount,
  unreadMessageCount,
} from './homeMessages';
import { serviceWorkerSource } from './serviceWorkerSource';
import type { Message, Provider, State } from './types';

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
    removeItem: (key: string) => {
      data.delete(key);
    },
    clear: () => {
      data.clear();
    },
  };
}

function makeProvider(id: string, name: string): Provider {
  return {
    id,
    name,
    kind: 'cleaner',
    service: 'Cleaner',
    bio: '',
    rate: 45,
    durationMin: 120,
    venmo: '',
    zelle: '',
    phone: '9175550100',
    active: true,
    bookable: true,
    color: '#165B33',
    slotTemplates: [],
  };
}

function makeMessage(partial: Partial<Message> & Pick<Message, 'id' | 'threadId' | 'from'>): Message {
  return {
    body: 'Hello',
    createdAt: '2026-12-25T12:00:00.000Z',
    pending: false,
    ...partial,
  };
}

describe('unread message navbar counts, concurrent read/unread state, and home-screen app badge', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', memoryStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('counts every unread message across threads for owners and scopes to active provider for helpers', () => {
    const state: State = {
      ...emptyHomeState(),
      persona: 'customer',
      providers: [makeProvider('sp-maria', 'Maria'), makeProvider('sp-jordan', 'Jordan')],
      threads: [
        { id: 'thread-sp-maria', spId: 'sp-maria', clientId: 'self' },
        { id: 'thread-sp-jordan', spId: 'sp-jordan', clientId: 'self' },
      ],
      messages: [
        makeMessage({ id: 'm1', threadId: 'thread-sp-maria', from: 'provider' }),
        makeMessage({ id: 'm2', threadId: 'thread-sp-maria', from: 'provider' }),
        makeMessage({ id: 'm3', threadId: 'thread-sp-jordan', from: 'provider' }),
        makeMessage({ id: 'm4', threadId: 'thread-sp-jordan', from: 'customer' }),
        makeMessage({ id: 'm5', threadId: 'thread-sp-jordan', from: 'provider', seenAt: '2026-12-25T12:05:00.000Z' }),
        makeMessage({ id: 'm6', threadId: 'thread-sp-jordan', from: 'provider', readByMe: true }),
      ],
    };

    expect(threadUnreadCount(state.messages.filter((m) => m.threadId === 'thread-sp-maria'), 'customer', true)).toBe(2);
    expect(unreadMessageCount(state, true)).toBe(4);

    // Marking Maria's two messages seen as customer drops owner unread count from 3 to 1
    markMessagesSeen(['m1', 'm2'], 'customer');
    expect(unreadMessageCount(state, true)).toBe(2);

    // Provider only counts unread owner messages in their own thread, and owner seen markers never clear provider unread state
    const asJordan: State = { ...state, persona: 'provider', activeSpId: 'sp-jordan' };
    expect(unreadMessageCount(asJordan, true)).toBe(1);
    markMessagesSeen(['m4'], 'customer');
    expect(unreadMessageCount(asJordan, true)).toBe(1);
    markMessagesSeen(['m4'], 'provider');
    expect(unreadMessageCount(asJordan, true)).toBe(0);

    const asMaria: State = { ...state, persona: 'provider', activeSpId: 'sp-maria' };
    expect(unreadMessageCount(asMaria, true)).toBe(0);
  });

  it('counts another owner’s message as unread for the invited owner', () => {
    const message = makeMessage({
      id: 'm-other-owner',
      threadId: 'thread-sp-maria',
      from: 'customer',
      authorUserId: 'owner-a',
      readByMe: false,
    });
    expect(threadUnreadCount([message], 'customer', true, 'owner-b')).toBe(1);
    expect(threadUnreadCount([message], 'customer', true, 'owner-a')).toBe(0);
  });

  it('keeps a home-mode message unread for this viewer when another owner already opened it', () => {
    const message = makeMessage({
      id: 'm-owner',
      threadId: 'thread-sp-maria',
      from: 'provider',
      seenAt: '2026-12-25T12:05:00.000Z',
      readByMe: false,
    });
    expect(threadUnreadCount([message], 'customer', true, 'owner-b')).toBe(1);
    expect(threadUnreadCount([{ ...message, readByMe: true }], 'customer', true, 'owner-b')).toBe(0);
  });

  it('reports Read / Unread state identically for both sender and receiver', () => {
    const unreadMsg = makeMessage({ id: 'msg-u', threadId: 'thread-sp-maria', from: 'customer', pending: false });
    const readMsg = makeMessage({
      id: 'msg-r',
      threadId: 'thread-sp-maria',
      from: 'customer',
      pending: false,
      seenAt: '2026-12-25T12:02:00.000Z',
      seenBy: 'provider',
    });
    const pendingMsg = makeMessage({ id: 'msg-p', threadId: 'thread-sp-maria', from: 'customer', pending: true });

    // Sender and receiver both see Unread until read
    expect(messageReadState(unreadMsg, 'customer', true)).toBe('Unread');
    expect(messageReadState(unreadMsg, 'provider', true)).toBe('Unread');

    // Once read by at least one intended recipient, both sender and receiver see Read
    expect(messageReadState(readMsg, 'customer', true)).toBe('Read');
    expect(messageReadState(readMsg, 'provider', true)).toBe('Read');

    // Pending unsent message in live mode has no Read/Unread state yet
    expect(messageReadState(pendingMsg, 'customer', true)).toBeNull();
  });

  it('syncs in-app unread count to the App Badging API, service worker, title, and favicon', async () => {
    const setAppBadge = vi.fn(async () => undefined);
    const clearAppBadge = vi.fn(async () => undefined);
    const postMessage = vi.fn();
    const fakeDoc = {
      title: 'Homebook',
      querySelector: () => null,
    };
    vi.stubGlobal('document', fakeDoc);
    vi.stubGlobal('navigator', {
      setAppBadge,
      clearAppBadge,
      serviceWorker: { controller: { postMessage } },
    });

    await syncAppBadge(4);
    expect(setAppBadge).toHaveBeenCalledWith(4);
    expect(postMessage).toHaveBeenCalledWith({ type: 'SET_BADGE', count: 4 });
    expect(fakeDoc.title).toBe('(4) Homebook');

    await syncAppBadge(0);
    expect(clearAppBadge).toHaveBeenCalledTimes(1);
    expect(postMessage).toHaveBeenCalledWith({ type: 'SET_BADGE', count: 0 });
    expect(fakeDoc.title).toBe('Homebook');

    expect(badgeCountNormalized(-2)).toBe(0);
    expect(badgeCountNormalized(3.8)).toBe(3);
    expect(badgeDocumentTitle(2)).toBe('(2) Homebook');
    expect(badgeDocumentTitle(0)).toBe('Homebook');
    expect(buildBadgeFaviconDataUrl(5)).toContain('data:image/svg+xml,');
    expect(decodeURIComponent(buildBadgeFaviconDataUrl(5))).toContain('>5<');
    expect(MESSAGES_SEEN_EVENT).toBe('homebook:messages-seen');
  });

  it('handles SET_BADGE in the service worker and enables realtime for household.message_reads', () => {
    const sw = serviceWorkerSource('/homebook-prototype/', 'test-build');
    expect(sw).toContain("type === 'SET_BADGE'");
    expect(sw).toContain('setAppBadge');
    expect(sw).toContain('clearAppBadge');

    const sql = readFileSync(new URL('../../supabase/migrations/20261225120000_realtime_message_reads.sql', import.meta.url), 'utf8');
    expect(sql).toContain('household.message_reads');
    expect(sql).toContain('supabase_realtime');
    expect(sql).toContain('can_read_home_message');

    const badgeSql = readFileSync(new URL('../../supabase/migrations/20261229182516_unread_message_badge.sql', import.meta.url), 'utf8');
    expect(badgeSql).toContain('my_unread_message_count');
    expect(badgeSql).toContain('reader_user_id');
    expect(badgeSql).toContain('NOT applied live');

    const paritySql = readFileSync(new URL('../../supabase/migrations/20261225130000_owner_parity_and_realtime_reads.sql', import.meta.url), 'utf8');
    expect(paritySql).toContain('grant select on table household.message_reads to authenticated');
    expect(paritySql).toContain('replica identity full');
    expect(paritySql).toContain('p_as_provider boolean default false');
    expect(paritySql).toContain('public.remove_co_owner');
    expect(paritySql).toContain('public.leave_co_owner');
    expect(paritySql).toContain('public.accept_home_transfer');
    expect(paritySql).toContain('last_owner');
  });
});
