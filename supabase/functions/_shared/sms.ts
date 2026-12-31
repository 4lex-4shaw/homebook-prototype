// Shared SMS dispatch for invite texts and Auth OTP texts.
// Pingram is the default provider; Twilio stays available as a fallback.
// No Deno.serve or service-role access, so unit tests can import this file.

export interface TwilioEnv {
  accountSid: string;
  authToken: string;
  fromNumber: string;
}

export type SmsProviderName = 'pingram' | 'twilio';

export interface SmsEnv {
  provider: string;
  pingramApiKey: string;
  twilio: TwilioEnv | null;
}

export function readSmsEnv(get: (key: string) => string | undefined): SmsEnv {
  return {
    provider: (get('SMS_PROVIDER') ?? '').trim().toLowerCase(),
    pingramApiKey: (get('PINGRAM_API_KEY') ?? '').trim(),
    twilio: readTwilioEnv(get),
  };
}

/** SMS_PROVIDER wins when it is pingram or twilio. Otherwise prefer Pingram, then Twilio. */
export function selectSmsProvider(env: SmsEnv): SmsProviderName | null {
  if (env.provider === 'pingram' || env.provider === 'twilio') return env.provider;
  if (env.pingramApiKey) return 'pingram';
  if (env.twilio) return 'twilio';
  return null;
}

export function readTwilioEnv(get: (key: string) => string | undefined): TwilioEnv | null {
  const accountSid = (get('TWILIO_ACCOUNT_SID') ?? '').trim();
  const authToken = (get('TWILIO_AUTH_TOKEN') ?? '').trim();
  const fromNumber = (get('TWILIO_FROM_NUMBER') ?? '').trim();
  if (!accountSid || !authToken || !fromNumber) return null;
  return { accountSid, authToken, fromNumber };
}

export function readableTwilioError(status: number, payload: unknown): string {
  const row = payload && typeof payload === 'object' ? payload as { message?: unknown; code?: unknown } : {};
  const message = typeof row.message === 'string' ? row.message.trim() : '';
  const code = row.code == null ? '' : String(row.code).trim();
  if (message && code) return shorten(`${message} (${code})`);
  if (message) return shorten(message);
  if (status) return `Twilio returned ${status}.`;
  return 'Twilio could not send the text.';
}

function shorten(value: string, max = 180): string {
  const compact = value.replace(/\s+/g, ' ').trim();
  if (compact.length <= max) return compact;
  return `${compact.slice(0, max - 1).trimEnd()}…`;
}

export async function sendTwilioSms(input: {
  env: TwilioEnv;
  to: string;
  body: string;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: true; sid: string } | { ok: false; error: string }> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const url = `https://api.twilio.com/2010-04-01/Accounts/${input.env.accountSid}/Messages.json`;
  const params = new URLSearchParams();
  params.set('From', input.env.fromNumber);
  params.set('To', input.to);
  params.set('Body', input.body);
  try {
    const response = await fetchImpl(url, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${btoa(`${input.env.accountSid}:${input.env.authToken}`)}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: params.toString(),
    });
    const payload = await response.json().catch(() => null) as { sid?: unknown } | null;
    if (response.ok) {
      const sid = payload && typeof payload.sid === 'string' ? payload.sid : '';
      return { ok: true, sid };
    }
    return { ok: false, error: readableTwilioError(response.status, payload) };
  } catch {
    return { ok: false, error: 'The text could not reach Twilio.' };
  }
}

export function readablePingramError(status: number, payload: unknown): string {
  const row = payload && typeof payload === 'object' ? payload as { message?: unknown; error?: unknown } : {};
  const message = typeof row.message === 'string' ? row.message.trim() : typeof row.error === 'string' ? row.error.trim() : '';
  if (message) return shorten(message);
  if (status) return `Pingram returned ${status}.`;
  return 'Pingram could not send the text.';
}

export async function sendPingramSms(input: {
  apiKey: string;
  to: string;
  message: string;
  type?: string;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: true; sid: string | null } | { ok: false; error: string }> {
  if (!input.apiKey) return { ok: false, error: 'PINGRAM_API_KEY is not set.' };
  const fetchImpl = input.fetchImpl ?? fetch;
  try {
    const response = await fetchImpl('https://api.pingram.io/sms', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${input.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        type: input.type ?? 'homebook_invite',
        to: input.to,
        message: input.message,
      }),
    });
    const payload = await response.json().catch(() => null) as { trackingId?: unknown } | null;
    if (response.ok) {
      const sid = payload && typeof payload.trackingId === 'string' ? payload.trackingId : null;
      return { ok: true, sid };
    }
    return { ok: false, error: readablePingramError(response.status, payload) };
  } catch {
    return { ok: false, error: 'The text could not reach Pingram.' };
  }
}

export function authOtpSmsBody(otp: string): string {
  return `Your Homebook code is ${otp}`;
}

export function readTwilioWhatsAppFrom(get: (key: string) => string | undefined, twilio: TwilioEnv | null): string {
  const dedicated = (get('TWILIO_WHATSAPP_FROM') ?? '').trim();
  if (dedicated) return dedicated.replace(/^whatsapp:/, '');
  return twilio?.fromNumber ?? '';
}

export async function sendTwilioWhatsApp(input: {
  env: TwilioEnv;
  fromNumber: string;
  to: string;
  body: string;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: true; sid: string } | { ok: false; error: string }> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const url = `https://api.twilio.com/2010-04-01/Accounts/${input.env.accountSid}/Messages.json`;
  const params = new URLSearchParams();
  params.set('From', input.fromNumber.startsWith('whatsapp:') ? input.fromNumber : `whatsapp:${input.fromNumber}`);
  params.set('To', input.to.startsWith('whatsapp:') ? input.to : `whatsapp:${input.to}`);
  params.set('Body', input.body);
  try {
    const response = await fetchImpl(url, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${btoa(`${input.env.accountSid}:${input.env.authToken}`)}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: params.toString(),
    });
    const payload = await response.json().catch(() => null) as { sid?: unknown } | null;
    if (response.ok) {
      const sid = payload && typeof payload.sid === 'string' ? payload.sid : '';
      return { ok: true, sid };
    }
    return { ok: false, error: readableTwilioError(response.status, payload) };
  } catch {
    return { ok: false, error: 'The WhatsApp message could not reach Twilio.' };
  }
}

/** Send one Auth OTP text. Prefer Pingram, then fail over to Twilio. */
export async function deliverAuthSms(input: {
  to: string;
  otp: string;
  env: SmsEnv | null;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: true; provider: SmsProviderName; sid: string | null } | { ok: false; error: string }> {
  if (!input.env) return { ok: false, error: 'SMS is not configured.' };
  const message = authOtpSmsBody(input.otp);
  const preferTwilio = input.env.provider === 'twilio';
  const errors: string[] = [];

  const tryPingram = async () => {
    if (!input.env?.pingramApiKey) return false;
    const sent = await sendPingramSms({
      apiKey: input.env.pingramApiKey,
      to: input.to,
      message,
      type: 'homebook_otp',
      fetchImpl: input.fetchImpl,
    });
    if (sent.ok) return { ok: true as const, provider: 'pingram' as const, sid: sent.sid };
    errors.push(sent.error);
    return false;
  };

  const tryTwilio = async () => {
    if (!input.env?.twilio) return false;
    const sent = await sendTwilioSms({
      env: input.env.twilio,
      to: input.to,
      body: message,
      fetchImpl: input.fetchImpl,
    });
    if (sent.ok) return { ok: true as const, provider: 'twilio' as const, sid: sent.sid };
    errors.push(sent.error);
    return false;
  };

  if (preferTwilio) {
    const twilio = await tryTwilio();
    if (twilio) return twilio;
    const pingram = await tryPingram();
    if (pingram) return pingram;
  } else {
    const pingram = await tryPingram();
    if (pingram) return pingram;
    const twilio = await tryTwilio();
    if (twilio) return twilio;
  }
  return { ok: false, error: errors[0] || 'SMS is not configured.' };
}

/** WhatsApp through Twilio, then the same SMS path used for text codes. Pingram has no WhatsApp API. */
export async function deliverAuthOtp(input: {
  to: string;
  otp: string;
  channel: 'sms' | 'whatsapp';
  env: SmsEnv | null;
  whatsappFrom?: string;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: true; provider: SmsProviderName | 'twilio-whatsapp'; sid: string | null; channel: 'sms' | 'whatsapp' } | { ok: false; error: string }> {
  if (input.channel === 'whatsapp' && input.env?.twilio && input.whatsappFrom) {
    const sent = await sendTwilioWhatsApp({
      env: input.env.twilio,
      fromNumber: input.whatsappFrom,
      to: input.to,
      body: authOtpSmsBody(input.otp),
      fetchImpl: input.fetchImpl,
    });
    if (sent.ok) return { ok: true, provider: 'twilio-whatsapp', sid: sent.sid, channel: 'whatsapp' };
  }
  const sms = await deliverAuthSms({
    to: input.to,
    otp: input.otp,
    env: input.env,
    fetchImpl: input.fetchImpl,
  });
  if (!sms.ok) return sms;
  return { ...sms, channel: 'sms' };
}
