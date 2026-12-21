import { describe, expect, it, vi } from 'vitest';
import { deliverInviteSms, inviteSmsBody, isSmsInvite, normalizeE164, readTwilioEnv, sendTwilioSms } from '../../supabase/functions/magic-invite/plan';
import { smsInviteNotice } from './inviteSms';

const twilio = {
  accountSid: 'ACxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx',
  authToken: 'secret-token',
  fromNumber: '+15551234567',
};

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
  it('treats helper and co-owner phone invites as SMS', () => {
    expect(isSmsInvite({ kind: 'helper', contact: '5083082958' })).toBe(true);
    expect(isSmsInvite({ kind: 'co_owner', contact: '5083082958', channel: 'sms' })).toBe(true);
    expect(isSmsInvite({ kind: 'co_owner', contact: 'jamie@example.com', channel: 'email' })).toBe(false);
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
      env: twilio,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(result).toEqual({ texted: true, sms_sid: 'SMsuccess' });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('texts a co-owner invite the same way as a helper invite', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ sid: 'SMco' }), { status: 201 }));
    const result = await deliverInviteSms({
      body: { kind: 'co_owner', role: 'co_owner', contact: '(508) 308-2958', channel: 'sms' },
      homeName: 'Chelsea apartment',
      inviteUrl: 'https://example.test/#/invite/tok-co',
      env: twilio,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(result).toEqual({ texted: true, sms_sid: 'SMco' });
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
      env: twilio,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(result.texted).toBe(false);
    expect(result.sms_error).toMatch(/unverified/i);
    expect(result.sms_error).toContain('21608');
  });

  it('returns texted false without sms_error when Twilio secrets are missing', async () => {
    expect(readTwilioEnv(() => undefined)).toBeNull();
    const fetchImpl = vi.fn();
    const result = await deliverInviteSms({
      body: { contact: '5083082958', channel: 'sms' },
      homeName: 'Chelsea apartment',
      inviteUrl: 'https://example.test/#/invite/tok-sms',
      env: null,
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
