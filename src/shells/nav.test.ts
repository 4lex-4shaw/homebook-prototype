import { describe, expect, it } from 'vitest';
import { phoneTabCount, primaryNav } from './nav';

describe('shell navigation', () => {
  it('keeps a symmetrical five-tab phone bar', () => {
    expect(phoneTabCount('customer')).toBe(5);
    expect(phoneTabCount('provider')).toBe(5);
    expect(primaryNav('customer', 'phone').map((item) => item.label)).toEqual(['Homebook', 'Schedule', 'People', 'Messages', 'Wallet']);
    expect(primaryNav('customer', 'desktop').map((item) => item.label)).toEqual(['Homebook', 'Schedule', 'People', 'Messages', 'Wallet']);
    expect(primaryNav('customer', 'phone').map((item) => item.to)).toContain('/house');
    expect(primaryNav('customer', 'phone').map((item) => item.to)).toContain('/schedule');
    expect(primaryNav('customer', 'phone').map((item) => item.to)[3]).toBe('/messages');
    expect(primaryNav('provider', 'phone').map((item) => item.label)).toEqual(['Today', 'Homes', 'Schedule', 'Messages', 'Wallet']);
    expect(primaryNav('provider', 'desktop').map((item) => item.label)).toEqual(['Today', 'Homes', 'Schedule', 'Messages', 'Wallet']);
    expect(primaryNav('provider', 'phone').map((item) => item.to)).toEqual(['/sp', '/sp/homes', '/sp/schedule', '/messages', '/sp/payments']);
  });

  it('does not put backup or export in the phone tab bar', () => {
    const tos = primaryNav('customer', 'phone').map((item) => item.to);
    expect(tos).not.toContain('/backup');
    expect(tos).not.toContain('/export');
    expect(tos).toContain('/messages');
  });
});
