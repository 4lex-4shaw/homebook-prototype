// Pure planning and SMS dispatch for the magic-invite function.
// Pingram is the default provider; Twilio stays available as a fallback.
// No Deno.serve or service-role access, so unit tests can import this file.

export interface MagicInviteRequest {
  homeId?: string;
  homeName?: string;
  helperName?: string;
  name?: string;
  role?: string;
  kind?: string;
  language?: string;
  contact?: string;
  channel?: string;
  spId?: string | null;
  email?: string;
  phone?: string;
}

export interface MagicInviteCall {
  rpc: 'invite_co_owner' | 'create_magic_invite' | 'create_account_invite';
  args: Record<string, string | null>;
}

function normalizeRole(value: string | undefined): string {
  return (value ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_');
}

export function isCoOwnerInvite(body: MagicInviteRequest): boolean {
  const role = normalizeRole(body.role);
  const kind = normalizeRole(body.kind);
  return role === 'co_owner' || kind === 'co_owner';
}

export function isOwnerAccountInvite(body: MagicInviteRequest): boolean {
  const role = normalizeRole(body.role);
  const kind = normalizeRole(body.kind);
  return role === 'owner' || kind === 'owner';
}

export function isUnattachedProviderInvite(body: MagicInviteRequest): boolean {
  const kind = normalizeRole(body.kind);
  const homeId = (body.homeId ?? '').trim();
  return !homeId && (kind === 'provider' || kind === 'unattached_provider');
}

export function magicInviteCall(body: MagicInviteRequest): MagicInviteCall {
  const contact = (body.contact ?? '').trim();
  const homeId = (body.homeId ?? '').trim();
  if (isCoOwnerInvite(body)) {
    const name = (body.helperName || body.name || 'Owner').trim() || 'Owner';
    return {
      rpc: 'invite_co_owner',
      args: {
        p_home_id: homeId,
        p_email: contact,
        p_name: name,
        p_delivery: (body.channel ?? '').trim() || null,
      },
    };
  }
  if (isOwnerAccountInvite(body) || isUnattachedProviderInvite(body)) {
    const email = (body.email ?? (contact.includes('@') ? contact : '')).trim();
    const phone = (body.phone ?? (!contact.includes('@') ? contact : '')).trim();
    return {
      rpc: 'create_account_invite',
      args: {
        p_kind: isOwnerAccountInvite(body) ? 'owner' : 'provider',
        p_email: email,
        p_phone: phone,
        p_role_label: isOwnerAccountInvite(body) ? 'owner' : (body.role ?? ''),
        p_helper_name: (body.helperName || body.name || '').trim(),
        p_contact: contact,
      },
    };
  }
  return {
    rpc: 'create_magic_invite',
    args: {
      p_home_id: homeId,
      p_helper_name: body.helperName ?? '',
      p_role_label: body.role ?? '',
      p_language: body.language ?? 'en',
      p_contact: contact,
      p_sp_id: body.spId ? body.spId : null,
    },
  };
}

export function inviteEmailAddress(contact: string): string | null {
  const trimmed = contact.trim().toLowerCase();
  if (!trimmed.includes('@')) return null;
  return trimmed;
}

/** Automated SMS only when the client asked for SMS. WhatsApp invites stay on the free one-tap route. */
export function isSmsInvite(body: MagicInviteRequest): boolean {
  return (body.channel ?? '').trim().toLowerCase() === 'sms';
}

export function isWhatsAppInvite(body: MagicInviteRequest): boolean {
  return (body.channel ?? '').trim().toLowerCase() === 'whatsapp';
}

/**
 * Normalize a phone number to E.164 for Twilio.
 * Strip spaces, dashes, dots, and parentheses. 10 US digits get +1.
 * 11 digits starting with 1 get +. A leading + keeps the remaining digits.
 */
export function normalizeE164(phone: string): string | null {
  const trimmed = phone.trim();
  if (!trimmed) return null;
  const hadPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 10 || digits.length > 15) return null;
  if (hadPlus) return `+${digits}`;
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith('1')) return `+${digits}`;
  return `+${digits}`;
}

export function inviteSmsBody(homeName: string, inviteUrl: string): string {
  const home = homeName.trim() || 'this home';
  return `You're invited to ${home} on Homebook: ${inviteUrl}`;
}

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

export interface SmsDelivery {
  texted: boolean;
  sms_provider?: SmsProviderName;
  sms_sid?: string | null;
  sms_error?: string;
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
        type: 'homebook_invite',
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

/** Send an invite SMS with Pingram or Twilio. Invite creation still succeeds if the text fails. */
export async function deliverInviteSms(input: {
  body: MagicInviteRequest;
  homeName: string;
  inviteUrl: string;
  env: SmsEnv | null;
  fetchImpl?: typeof fetch;
}): Promise<SmsDelivery> {
  if (!isSmsInvite(input.body)) return { texted: false };
  if (!input.env) return { texted: false };
  const provider = selectSmsProvider(input.env);
  if (!provider) return { texted: false };
  const to = normalizeE164(input.body.contact ?? '');
  if (!to) return { texted: false, sms_provider: provider, sms_error: 'That phone number could not be used for a text.' };
  const message = inviteSmsBody(input.homeName, input.inviteUrl);
  if (provider === 'pingram') {
    const sent = await sendPingramSms({
      apiKey: input.env.pingramApiKey,
      to,
      message,
      fetchImpl: input.fetchImpl,
    });
    if (sent.ok) return { texted: true, sms_provider: 'pingram', sms_sid: sent.sid };
    return { texted: false, sms_provider: 'pingram', sms_error: sent.error };
  }
  if (!input.env.twilio) {
    return { texted: false, sms_provider: 'twilio', sms_error: 'Twilio is not configured.' };
  }
  const sent = await sendTwilioSms({
    env: input.env.twilio,
    to,
    body: message,
    fetchImpl: input.fetchImpl,
  });
  if (sent.ok) return { texted: true, sms_provider: 'twilio', sms_sid: sent.sid };
  return { texted: false, sms_provider: 'twilio', sms_error: sent.error };
}
