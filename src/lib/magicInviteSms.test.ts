import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { deliverInviteSms, inviteSmsBody, isSmsInvite, isWhatsAppInvite, normalizeE164, readSmsEnv, readTwilioEnv, selectSmsProvider, sendPingramSms, sendTwilioSms, type SmsEnv } from '../../supabase/functions/magic-invite/plan';
import { smsInviteNotice, whatsappInviteNotice } from './inviteSms';

const twilio = {
  accountSid: 'ACxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx',
  authToken: 'secret-token',
  fromNumber: '+15551234567',
};

const pingramKey = 'pk_test_homebook';

function smsEnv(partial: Partial<SmsEnv> = {}): SmsEnv {
  return {
    provider: '',
    pingramApiKey: '',
    twilio: null,
    ...partial,
  };
}

describe('E.164 phone normalization', () => {
  it('strips punctuation and prefixes US numbers for Twilio', () => {
    expect(normalizeE164('5083082958')).toBe('+15083082958');
    expect(normalizeE164('(508) 308-2958')).toBe('+15083082958');
    expect(normalizeE164('508.308.2958')).toBe('+15083082958');
    expect(normalizeE164('1 508 308 2958')).toBe('+15083082958');
    expect(normalizeE164('+1 508-308-2958')).toBe('+15083082958');
    expect(normalizeE164('+44 7700 900123')).toBe('+447700900123');
    expect(normalizeE164('555-0100')).toBeNull();
  });
});

describe('magic-invite Twilio SMS dispatch', () => {
  it('treats only an explicit SMS channel as an automated text invite', () => {
    expect(isSmsInvite({ kind: 'helper', contact: '5083082958' })).toBe(false);
    expect(isSmsInvite({ kind: 'helper', contact: '5083082958', channel: 'whatsapp' })).toBe(false);
    expect(isSmsInvite({ kind: 'co_owner', contact: '5083082958', channel: 'sms' })).toBe(true);
    expect(isSmsInvite({ kind: 'co_owner', contact: 'jamie@example.com', channel: 'email' })).toBe(false);
    expect(isWhatsAppInvite({ kind: 'helper', contact: '5083082958', channel: 'whatsapp' })).toBe(true);
    expect(isWhatsAppInvite({ kind: 'co_owner', contact: '5083082958', channel: 'sms' })).toBe(false);
  });

  it('does not call Pingram or Twilio for a WhatsApp invite', async () => {
    const fetchImpl = vi.fn();
    const result = await deliverInviteSms({
      body: { kind: 'helper', contact: '5083082958', channel: 'whatsapp' },
      homeName: 'Chelsea apartment',
      inviteUrl: 'https://example.test/#/invite/tok-wa',
      env: smsEnv({ pingramApiKey: pingramKey, twilio }),
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(result).toEqual({ texted: false });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('returns texted true and the Twilio sid when Messages.json succeeds', async () => {
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      expect(url).toBe(`https://api.twilio.com/2010-04-01/Accounts/${twilio.accountSid}/Messages.json`);
      expect(init?.method).toBe('POST');
      const headers = new Headers(init?.headers);
      expect(headers.get('Authorization')).toBe(`Basic ${btoa(`${twilio.accountSid}:${twilio.authToken}`)}`);
      expect(headers.get('Content-Type')).toBe('application/x-www-form-urlencoded');
      const params = new URLSearchParams(String(init?.body ?? ''));
      expect(params.get('From')).toBe('+15551234567');
      expect(params.get('To')).toBe('+15083082958');
      expect(params.get('Body')).toBe("You're invited to Chelsea apartment on Homebook: https://example.test/#/invite/tok-sms");
      return new Response(JSON.stringify({ sid: 'SMsuccess' }), { status: 201 });
    });
    const result = await deliverInviteSms({
      body: { kind: 'helper', contact: '5083082958', channel: 'sms' },
      homeName: 'Chelsea apartment',
      inviteUrl: 'https://example.test/#/invite/tok-sms',
      env: smsEnv({ twilio }),
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(result).toEqual({ texted: true, sms_provider: 'twilio', sms_sid: 'SMsuccess' });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('texts a co-owner invite the same way as a helper invite', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ sid: 'SMco' }), { status: 201 }));
    const result = await deliverInviteSms({
      body: { kind: 'co_owner', role: 'co_owner', contact: '(508) 308-2958', channel: 'sms' },
      homeName: 'Chelsea apartment',
      inviteUrl: 'https://example.test/#/invite/tok-co',
      env: smsEnv({ twilio }),
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(result).toEqual({ texted: true, sms_provider: 'twilio', sms_sid: 'SMco' });
  });

  it('keeps the invite and returns sms_error when Twilio rejects a trial number', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({
      code: 21608,
      message: 'The number +15083082958 is unverified. Trial accounts cannot send messages to unverified numbers.',
    }), { status: 400 }));
    const result = await deliverInviteSms({
      body: { contact: '5083082958', channel: 'sms' },
      homeName: 'Chelsea apartment',
      inviteUrl: 'https://example.test/#/invite/tok-sms',
      env: smsEnv({ twilio }),
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(result.texted).toBe(false);
    expect(result.sms_provider).toBe('twilio');
    expect(result.sms_error).toMatch(/unverified/i);
    expect(result.sms_error).toContain('21608');
  });

  it('returns texted false without sms_error when SMS secrets are missing', async () => {
    expect(readTwilioEnv(() => undefined)).toBeNull();
    expect(selectSmsProvider(readSmsEnv(() => undefined))).toBeNull();
    const fetchImpl = vi.fn();
    const result = await deliverInviteSms({
      body: { contact: '5083082958', channel: 'sms' },
      homeName: 'Chelsea apartment',
      inviteUrl: 'https://example.test/#/invite/tok-sms',
      env: smsEnv(),
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(result).toEqual({ texted: false });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('returns a short error when the Twilio request fails on the network', async () => {
    const sent = await sendTwilioSms({
      env: twilio,
      to: '+15083082958',
      body: inviteSmsBody('Chelsea apartment', 'https://example.test/#/invite/tok-sms'),
      fetchImpl: (async () => {
        throw new Error('offline');
      }) as typeof fetch,
    });
    expect(sent).toEqual({ ok: false, error: 'The text could not reach Twilio.' });
  });
});

describe('magic-invite Pingram SMS dispatch', () => {
  it('posts the invite to Pingram and maps trackingId to sms_sid', async () => {
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      expect(url).toBe('https://api.pingram.io/sms');
      expect(init?.method).toBe('POST');
      const headers = new Headers(init?.headers);
      expect(headers.get('Authorization')).toBe(`Bearer ${pingramKey}`);
      expect(headers.get('Content-Type')).toBe('application/json');
      expect(JSON.parse(String(init?.body ?? ''))).toEqual({
        type: 'homebook_invite',
        to: '+15083082958',
        message: "You're invited to Chelsea apartment on Homebook: https://example.test/#/invite/tok-sms",
      });
      return new Response(JSON.stringify({ trackingId: 'trk_123' }), { status: 200 });
    });
    const result = await deliverInviteSms({
      body: { kind: 'helper', contact: '5083082958', channel: 'sms' },
      homeName: 'Chelsea apartment',
      inviteUrl: 'https://example.test/#/invite/tok-sms',
      env: smsEnv({ pingramApiKey: pingramKey }),
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(result).toEqual({ texted: true, sms_provider: 'pingram', sms_sid: 'trk_123' });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('keeps the invite and returns sms_error when Pingram rejects the send', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({
      message: 'The destination number is not allowed.',
    }), { status: 400 }));
    const result = await deliverInviteSms({
      body: { contact: '5083082958', channel: 'sms' },
      homeName: 'Chelsea apartment',
      inviteUrl: 'https://example.test/#/invite/tok-sms',
      env: smsEnv({ pingramApiKey: pingramKey }),
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(result).toEqual({
      texted: false,
      sms_provider: 'pingram',
      sms_error: 'The destination number is not allowed.',
    });
  });

  it('returns a short error when the Pingram request fails on the network', async () => {
    const sent = await sendPingramSms({
      apiKey: pingramKey,
      to: '+15083082958',
      message: inviteSmsBody('Chelsea apartment', 'https://example.test/#/invite/tok-sms'),
      fetchImpl: (async () => {
        throw new Error('offline');
      }) as typeof fetch,
    });
    expect(sent).toEqual({ ok: false, error: 'The text could not reach Pingram.' });
  });
});

describe('SMS provider priority', () => {
  it('prefers Pingram over Twilio when both are configured', async () => {
    const env = readSmsEnv((key) => {
      if (key === 'PINGRAM_API_KEY') return pingramKey;
      if (key === 'TWILIO_ACCOUNT_SID') return twilio.accountSid;
      if (key === 'TWILIO_AUTH_TOKEN') return twilio.authToken;
      if (key === 'TWILIO_FROM_NUMBER') return twilio.fromNumber;
      return undefined;
    });
    expect(selectSmsProvider(env)).toBe('pingram');
    const fetchImpl = vi.fn(async (url: string) => {
      expect(url).toBe('https://api.pingram.io/sms');
      return new Response(JSON.stringify({ trackingId: 'trk_pref' }), { status: 201 });
    });
    const result = await deliverInviteSms({
      body: { contact: '5083082958', channel: 'sms' },
      homeName: 'Chelsea apartment',
      inviteUrl: 'https://example.test/#/invite/tok-sms',
      env,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(result).toEqual({ texted: true, sms_provider: 'pingram', sms_sid: 'trk_pref' });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('uses Twilio when SMS_PROVIDER is twilio even if Pingram is also set', async () => {
    const env = readSmsEnv((key) => {
      if (key === 'SMS_PROVIDER') return 'twilio';
      if (key === 'PINGRAM_API_KEY') return pingramKey;
      if (key === 'TWILIO_ACCOUNT_SID') return twilio.accountSid;
      if (key === 'TWILIO_AUTH_TOKEN') return twilio.authToken;
      if (key === 'TWILIO_FROM_NUMBER') return twilio.fromNumber;
      return undefined;
    });
    expect(selectSmsProvider(env)).toBe('twilio');
    const fetchImpl = vi.fn(async (url: string) => {
      expect(url).toContain('api.twilio.com');
      return new Response(JSON.stringify({ sid: 'SMoverride' }), { status: 201 });
    });
    const result = await deliverInviteSms({
      body: { contact: '5083082958', channel: 'sms' },
      homeName: 'Chelsea apartment',
      inviteUrl: 'https://example.test/#/invite/tok-sms',
      env,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(result).toEqual({ texted: true, sms_provider: 'twilio', sms_sid: 'SMoverride' });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});

describe('SMS invite confirmation copy', () => {
  it('names the phone when the text was sent and stays honest when it was not', () => {
    expect(smsInviteNotice({ texted: true, phone: '5083082958' })).toBe('Text sent to 5083082958');
    expect(smsInviteNotice({
      texted: false,
      smsError: 'The number +15083082958 is unverified. (21608)',
      phone: '5083082958',
    })).toBe("Couldn't text automatically — The number +15083082958 is unverified. (21608). Use Open in Messages or Copy link below.");
    expect(smsInviteNotice({ texted: false, phone: '5083082958' })).toBe('Invite saved. Text the link, or copy it if Messages does not open.');
  });
});

describe('WhatsApp invite confirmation copy', () => {
  it('asks the owner to tap WhatsApp instead of warning about an automatic text', () => {
    expect(whatsappInviteNotice('5083082958')).toBe('The invite was not sent. WhatsApp did not open. Tap WhatsApp below to send it to 5083082958.');
    const source = readFileSync(new URL('../../supabase/functions/magic-invite/index.ts', import.meta.url), 'utf8');
    expect(source).toContain("channel: 'whatsapp'");
    expect(source).toContain('isWhatsAppInvite');
    expect(source).toContain('texted: false');
    expect(source).toContain('isSmsInvite');
  });
});
