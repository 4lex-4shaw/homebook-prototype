import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { markThreadSeen } from './inboxRich';
import type { Message } from './types';

const message = (patch: Partial<Message> = {}): Message => ({
  id: 'msg-1',
  threadId: 'thread-pat',
  from: 'provider',
  body: 'On my way',
  createdAt: '2026-12-23T12:00:00.000Z',
  ...patch,
});

describe('in-app messaging fixes', () => {
  it('does not rewrite messages that are already marked seen', () => {
    const seen = [message({ seenAt: '2026-12-23T12:01:00.000Z', seenBy: 'customer' })];
    expect(markThreadSeen(seen, 'thread-pat', 'customer')).toBe(seen);
  });

  it('keeps the message list poll under the live 600-per-hour cap and listens for media updates', () => {
    const sync = readFileSync(new URL('./homeSync.tsx', import.meta.url), 'utf8');
    expect(sync).toContain('}, 12_000);');
    expect(sync).not.toContain('}, 4_000);');
    expect(sync).toContain("event: 'UPDATE', schema: 'household', table: 'home_messages'");
  });

  it('lets a thread send a photo and keeps the bottom tabs on message screens', () => {
    const thread = readFileSync(new URL('../components/blocks.tsx', import.meta.url), 'utf8');
    const shell = readFileSync(new URL('../components/Shell.tsx', import.meta.url), 'utf8');
    const nav = readFileSync(new URL('../components/BottomNav.tsx', import.meta.url), 'utf8');
    const signedOut = readFileSync(new URL('../components/SignedOutFrame.tsx', import.meta.url), 'utf8');
    const app = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');
    const voice = readFileSync(new URL('../pages/day1.tsx', import.meta.url), 'utf8');
    expect(thread).toContain('data-testid="chat-photo"');
    expect(thread).toContain("kind: 'photo'");
    expect(thread).toContain('data-testid="reaction-row"');
    expect(thread).not.toContain('data-testid="reaction-row" hidden');
    expect(thread).toContain('reactToMessage(message.id, emoji)');
    expect(nav).toContain('<nav className="bottom-nav" aria-label="Primary">');
    expect(shell).toContain('<BottomNav persona={state.persona} badgeFor={badgeFor} />');
    expect(shell).not.toContain('phoneTabs ?');
    expect(shell).not.toContain('function showPhoneTabs');
    expect(signedOut).toContain('<BottomNav signedOut />');
    expect(app).toContain('<SignedOutFrame>');
    expect(voice).toContain('deliverUnsent({ provider, messages: [sent] })');
  });
});
