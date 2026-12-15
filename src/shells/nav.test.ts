import { describe, expect, it } from 'vitest';
import { phoneTabCount, primaryNav } from './nav';

describe('shell navigation', () => {
  it('keeps the phone tab bar to four destinations', () => {
    expect(phoneTabCount('customer')).toBe(4);
    expect(phoneTabCount('provider')).toBe(4);
    expect(primaryNav('customer', 'phone').map((item) => item.label)).toEqual(['Home', 'House', 'Schedule', 'People']);
    expect(primaryNav('provider', 'phone').map((item) => item.to)).not.toContain('/sp/payments');
  });

  it('does not put backup or export in the phone tab bar', () => {
    const tos = primaryNav('customer', 'phone').map((item) => item.to);
    expect(tos).not.toContain('/backup');
    expect(tos).not.toContain('/export');
    expect(tos).not.toContain('/messages');
  });

  it('gives the provider desktop shell a pay destination the phone reaches from a visit', () => {
    expect(primaryNav('provider', 'desktop').map((item) => item.to)).toContain('/sp/payments');
  });
});
