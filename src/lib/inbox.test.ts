import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { pickInvitedProviderHome } from './account';
import { conversationFor, inviteThreadPath } from './inbox';
import type { Message, State } from './types';

const base = {
  threads: [],
  messages: [] as Message[],
  visits: [],
  appointments: [],
} as Pick<State, 'threads' | 'messages' | 'visits' | 'appointments'>;

describe('conversationFor', () => {
  it('keeps a confirmation text that was sent before the inbox stored it', () => {
    const { messages } = conversationFor(
      {
        ...base,
        visits: [
          {
            id: 'visit-1',
            spId: 'sp-ada',
            clientId: 'home',
            start: '2026-12-14T14:00:00.000Z',
            end: '2026-12-14T16:00:00.000Z',
            status: 'awaiting',
            paymentStatus: 'unpaid',
            amount: 0,
            confirmSummary: 'Ada Cole · Cleaner · Thu 2:00 PM · 12 Oak',
          },
        ],
      },
      'sp-ada',
    );
    expect(messages.map((message) => message.body)).toEqual(['Confirmation link, not sent as a text: Ada Cole · Cleaner · Thu 2:00 PM · 12 Oak']);
  });

  it('does not repeat a confirmation that was already saved', () => {
    const summary = 'Ada Cole · Cleaner · Thu 2:00 PM · 12 Oak';
    const { threadId, messages } = conversationFor(
      {
        ...base,
        threads: [{ id: 'thread-sp-ada', spId: 'sp-ada', clientId: 'home' }],
        messages: [
          {
            id: 'msg-1',
            threadId: 'thread-sp-ada',
            from: 'customer',
            body: `${summary}\nHi Ada, tap the link below.`,
            createdAt: '2026-12-14T13:00:00.000Z',
          },
        ],
        visits: [
          {
            id: 'visit-1',
            spId: 'sp-ada',
            clientId: 'home',
            start: '2026-12-14T14:00:00.000Z',
            end: '2026-12-14T16:00:00.000Z',
            status: 'awaiting',
            paymentStatus: 'unpaid',
            amount: 0,
            confirmSummary: summary,
          },
        ],
      },
      'sp-ada',
    );
    expect(threadId).toBe('thread-sp-ada');
    expect(messages).toHaveLength(1);
    expect(messages[0]?.body).toContain('tap the link below');
  });
});

describe('invite landing', () => {
  it('opens the provider thread instead of the day screen', () => {
    const older = { id: 'home-old', role: 'provider' as const, sp_id: 'sp-old' };
    const joined = { id: 'home-new', role: 'provider' as const, sp_id: 'sp-ana' };
    const home = pickInvitedProviderHome(
      [older, joined],
      [{ home_id: 'home-new', sp_id: 'sp-ana' }],
    );
    expect(home?.id).toBe('home-new');
    expect(inviteThreadPath(home?.sp_id ?? '')).toBe('/messages/thread-sp-ana');
    expect(inviteThreadPath('sp-ana')).not.toBe('/sp');
  });

  it('does not send the password page back to the day screen', () => {
    const page = readFileSync(new URL('../pages/onboarding.tsx', import.meta.url), 'utf8');
    const start = page.indexOf('export function SetPasswordPage');
    const body = page.slice(start, page.indexOf('export function ResetPasswordPage'));
    expect(body).toContain('inviteThreadPath');
    expect(body).not.toContain('/?next=invite');
    expect(body).not.toContain("'/sp'");
  });
});
