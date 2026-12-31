import { describe, expect, it, vi } from 'vitest';
import { authOtpSmsBody, deliverAuthOtp, deliverAuthSms, readSmsEnv } from '../../supabase/functions/_shared/sms';

describe('auth SMS hook delivery', () => {
  it('builds a 6-digit Homebook OTP message', () => {
    expect(authOtpSmsBody('123456')).toBe('Your Homebook code is 123456');
  });

  it('sends through Pingram with the homebook_otp type', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ trackingId: 'trk_1' }), { status: 200 }));
    const env = readSmsEnv((key) => (key === 'PINGRAM_API_KEY' ? 'pk_test' : undefined));
    const sent = await deliverAuthSms({ to: '+19175550100', otp: '123456', env, fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(sent.ok).toBe(true);
    expect(fetchImpl).toHaveBeenCalledOnce();
    const calls = fetchImpl.mock.calls as unknown as Array<[string, RequestInit]>;
    const body = JSON.parse(String(calls[0]?.[1]?.body ?? '{}'));
    expect(body.type).toBe('homebook_otp');
    expect(body.to).toBe('+19175550100');
    expect(body.message).toContain('123456');
  });

  it('fails over from Pingram to Twilio', async () => {
    const fetchImpl = vi.fn(async (url: string) => {
      if (String(url).includes('pingram')) return new Response(JSON.stringify({ message: 'no' }), { status: 500 });
      return new Response(JSON.stringify({ sid: 'SM123' }), { status: 200 });
    });
    const env = readSmsEnv((key) => {
      if (key === 'PINGRAM_API_KEY') return 'pk_test';
      if (key === 'TWILIO_ACCOUNT_SID') return 'ACxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx';
      if (key === 'TWILIO_AUTH_TOKEN') return 'token';
      if (key === 'TWILIO_FROM_NUMBER') return '+15551234567';
      return undefined;
    });
    const sent = await deliverAuthSms({ to: '+19175550100', otp: '123456', env, fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(sent.ok).toBe(true);
    if (sent.ok) expect(sent.provider).toBe('twilio');
  });

  it('sends WhatsApp through Twilio and falls back to SMS', async () => {
    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
      const body = String(init?.body ?? '');
      if (body.includes('whatsapp')) return new Response(JSON.stringify({ message: 'no whatsapp' }), { status: 400 });
      return new Response(JSON.stringify({ trackingId: 'trk_sms' }), { status: 200 });
    });
    const env = readSmsEnv((key) => {
      if (key === 'PINGRAM_API_KEY') return 'pk_test';
      if (key === 'TWILIO_ACCOUNT_SID') return 'ACxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx';
      if (key === 'TWILIO_AUTH_TOKEN') return 'token';
      if (key === 'TWILIO_FROM_NUMBER') return '+15551234567';
      return undefined;
    });
    const sent = await deliverAuthOtp({
      to: '+19175550100',
      otp: '123456',
      channel: 'whatsapp',
      env,
      whatsappFrom: '+15551234567',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(sent.ok).toBe(true);
    if (sent.ok) expect(sent.channel).toBe('sms');
  });
});
