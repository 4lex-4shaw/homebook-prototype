import { describe, expect, it } from 'vitest';
import {
  blockFromDatabaseError,
  deliveryWord,
  MESSAGE_LIMIT_COPY,
  explainDatabaseError,
  messageLengthProblem,
  gateFromRow,
  shouldEmail,
  threadNotice,
  type ThreadGate,
} from './homeMessages';
import { formatMessageTime, formatTime } from './time';
import type { Message } from './types';

const message = (patch: Partial<Message> = {}): Message => ({
  id: 'msg-1',
  threadId: 'thread-ana',
  from: 'customer',
  body: 'Hello',
  createdAt: '2026-12-15T15:00:00.000Z',
  ...patch,
});

describe('message timestamps', () => {
  it('uses the clock time for a message from the viewer’s local today', () => {
    const now = new Date(2026, 11, 15, 16, 5);
    const iso = new Date(2026, 11, 15, 9, 41).toISOString();
    expect(formatMessageTime(iso, now)).toBe(formatTime(iso));
    expect(formatMessageTime(iso, now)).not.toMatch(/Dec|Mon|Tue|Wed|Thu|Fri|Sat|Sun/);
  });

  it('uses the day and the time when the message is from another local day', () => {
    const now = new Date(2026, 11, 15, 16, 5);
    const iso = new Date(2026, 11, 14, 9, 41).toISOString();
    expect(formatMessageTime(iso, now)).toBe(`${new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric' }).format(new Date(iso))} · ${formatTime(iso)}`);
  });
});

describe('delivery status', () => {
  it('labels a server row as sent and a local row as only on this device', () => {
    expect(deliveryWord(message({ pending: false }), true)).toBe('Sent');
    expect(deliveryWord(message({ pending: false, from: 'provider' }), true, 'customer')).toBe('');
    expect(deliveryWord(message({ pending: false, from: 'customer' }), true, 'customer')).toBe('Sent');
    expect(deliveryWord(message({ pending: true }), true)).toBe('Only on this device');
    expect(deliveryWord(message(), true)).toBe('Only on this device');
    expect(deliveryWord(message({ id: 'sent-visit' }), true)).toBe('');
    expect(deliveryWord(message({ pending: true }), false)).toBe('');
  });

  it('names the fix when a message cannot leave the device', () => {
    const gate = (code: ThreadGate['code'], extra: Partial<ThreadGate> = {}): ThreadGate => ({
      code,
      email: 'ana@example.com',
      emailError: '',
      emailSent: false,
      member: false,
      ...extra,
    });
    expect(threadNotice('Ana', gate('sign_in')).action).toBe('sign-in');
    expect(threadNotice('Ana', gate('sign_in')).text).toMatch(/Sign in/);
    expect(threadNotice('Ana', gate('claim')).text).toMatch(/Claim/);
    expect(threadNotice('Ana', gate('no_email')).action).toBe('edit-email');
    expect(threadNotice('Ana', gate('invite', { emailError: 'smtp down' })).text).toMatch(/smtp down/);
    expect(threadNotice('Ana', gate('ok', { member: true })).text).toBe('');
    expect(threadNotice('Ana', gate('ok', { emailSent: true })).text).toMatch(/open the invite/);
    expect(shouldEmail(gate('invite'), false)).toBe(true);
    expect(shouldEmail(gate('invite', { emailError: 'smtp down' }), false)).toBe(false);
    expect(shouldEmail(gate('invite', { emailError: 'smtp down' }), true)).toBe(true);
    expect(shouldEmail(gate('ok', { member: true, emailSent: true }), true)).toBe(false);
  });

  it('keeps the server error instead of hiding it', () => {
    expect(explainDatabaseError('provider not invited')).toMatch(/not been invited/);
    expect(explainDatabaseError('unexpected boom')).toBe('unexpected boom');
    expect(explainDatabaseError('thread mismatch')).toMatch(/does not match this person/);
    expect(explainDatabaseError('empty message')).toMatch(/Write a message/);
    expect(explainDatabaseError('invalid message')).toBe(MESSAGE_LIMIT_COPY);
    expect(messageLengthProblem('a'.repeat(4000))).toBeNull();
    expect(messageLengthProblem(` ${'a'.repeat(4001)} `)).toBe(MESSAGE_LIMIT_COPY);
    expect(blockFromDatabaseError('claim this home')).toBe('claim');
    expect(blockFromDatabaseError('provider not invited')).toBe('invite');
    expect(gateFromRow({ code: 'invite', email: 'a@b.co', email_error: 'nope', email_sent: false, member: false })).toMatchObject({
      code: 'invite',
      emailError: 'nope',
    });
  });
});
