import { describe, expect, it, vi } from 'vitest';
import { authOtpSmsBody, deliverAuthSms, readSmsEnv } from '../../supabase/functions/_shared/sms';

describe('auth SMS hook delivery', () => {
  it('builds a 6-digit Homebook OTP message', () => {
    expect(authOtpSmsBody('123456')).toContain('123456');
    expect(authOtpSmsBody('123456')).toContain('Homebook');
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
});
