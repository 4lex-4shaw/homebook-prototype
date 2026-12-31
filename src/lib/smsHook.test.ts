import { describe, expect, it } from 'vitest';
import { smsHookChannel, smsHookDestination, smsHookOtp } from '../../supabase/functions/_shared/smsHook';

const signup = {
  user: { phone: '19175550100' },
  sms: { otp: '111111', phone: '19175550100' },
};

const signIn = {
  user: { phone: '19175550100', phone_confirmed_at: '2026-12-30T00:00:00Z' },
  sms: { otp: '222222', phone: '19175550100' },
};

const phoneChange = {
  user: { phone: '19175550100', phone_change: '19175550999' },
  sms: { otp: '333333', phone: '19175550999' },
};

describe('Send SMS hook destination', () => {
  it('sends signup and sign-in codes to sms.phone', () => {
    expect(smsHookDestination(signup)).toBe('+19175550100');
    expect(smsHookDestination(signIn)).toBe('+19175550100');
    expect(smsHookOtp(signup)).toBe('111111');
  });

  it('sends a phone_change code to the new number in sms.phone', () => {
    expect(smsHookDestination(phoneChange)).toBe('+19175550999');
    expect(smsHookDestination(phoneChange)).not.toBe('+19175550100');
  });

  it('falls back to user.phone only when sms.phone is missing', () => {
    expect(smsHookDestination({ user: { phone: '19175550100' }, sms: { otp: '444444' } })).toBe('+19175550100');
  });

  it('reads sms.channel only when Auth includes it', () => {
    expect(smsHookChannel({ sms: { channel: 'whatsapp' } })).toBe('whatsapp');
    expect(smsHookChannel({ sms: {} })).toBe('');
  });
});
