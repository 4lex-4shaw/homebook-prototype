// Supabase Auth Send SMS Hook. Auth calls this instead of a built-in SMS vendor.
// verify_jwt must stay false: Auth signs the body with SEND_SMS_HOOK_SECRET.
import { createClient } from 'npm:@supabase/supabase-js@2.86.0';
import { Webhook } from 'https://esm.sh/standardwebhooks@1.0.0';
import { deliverAuthOtp, readSmsEnv, readTwilioWhatsAppFrom, type SmsEnv } from '../_shared/sms.ts';
import { smsHookChannel, smsHookDestination, smsHookOtp } from '../_shared/smsHook.ts';

function json(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function hookSecret(): string {
  return (Deno.env.get('SEND_SMS_HOOK_SECRET') ?? '').replace(/^v1,whsec_/, '');
}

async function resolveSmsEnv(): Promise<SmsEnv> {
  const env = readSmsEnv((key) => Deno.env.get(key));
  if (env.pingramApiKey || env.twilio) return env;
  const url = Deno.env.get('SUPABASE_URL') ?? '';
  const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  if (!url || !service) return env;
  try {
    const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
    const res = await admin.rpc('get_vault_secret', { secret_name: 'PINGRAM_API_KEY' });
    if (!res.error && typeof res.data === 'string' && res.data.trim()) {
      return { ...env, pingramApiKey: res.data.trim() };
    }
  } catch {
    /* Fall back cleanly if vault lookup fails. */
  }
  return env;
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: { http_code: 405, message: 'POST only.' } }, 405);
  const secret = hookSecret();
  if (!secret) {
    return json({ error: { http_code: 500, message: 'SEND_SMS_HOOK_SECRET is not set.' } }, 500);
  }
  const payload = await req.text();
  const headers = Object.fromEntries(req.headers);
  let event: { user?: { phone?: string }; sms?: { otp?: string; phone?: string; channel?: string }; channel?: string };
  try {
    event = new Webhook(secret).verify(payload, headers) as typeof event;
  } catch {
    return json({ error: { http_code: 401, message: 'The SMS hook signature was not valid.' } }, 401);
  }
  const phone = smsHookDestination(event);
  const otp = smsHookOtp(event);
  if (!phone || !/^\d{6}$/.test(otp)) {
    return json({ error: { http_code: 400, message: 'The SMS hook payload was incomplete.' } }, 400);
  }
  const env = await resolveSmsEnv();
  let channel = smsHookChannel(event);
  if (!channel) {
    const url = Deno.env.get('SUPABASE_URL') ?? '';
    const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    if (url && service) {
      try {
        const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
        const hinted = await admin.rpc('consume_otp_channel', { p_phone: phone });
        if (!hinted.error && (hinted.data === 'whatsapp' || hinted.data === 'sms')) channel = hinted.data;
      } catch {
        /* Fall back to SMS if the channel hint cannot be read. */
      }
    }
  }
  const sent = await deliverAuthOtp({
    to: phone,
    otp,
    channel: channel === 'whatsapp' ? 'whatsapp' : 'sms',
    env,
    whatsappFrom: readTwilioWhatsAppFrom((key) => Deno.env.get(key), env.twilio),
  });
  if (!sent.ok) {
    return json({ error: { http_code: 500, message: sent.error } }, 500);
  }
  return json({});
});
