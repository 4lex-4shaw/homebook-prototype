import { describe, expect, it } from 'vitest';
import { unreadBadgeCount } from './unreadBadge';

describe('unread Messages navbar badge count', () => {
  it('normalizes the server unread count for the alert bubble', () => {
    expect(unreadBadgeCount(3)).toBe(3);
    expect(unreadBadgeCount('2')).toBe(2);
    expect(unreadBadgeCount(0)).toBe(0);
    expect(unreadBadgeCount(-4)).toBe(0);
    expect(unreadBadgeCount(null)).toBe(0);
  });
});
