// Supabase Auth Send SMS Hook. Auth calls this instead of a built-in SMS vendor.
// verify_jwt must stay false: Auth signs the body with SEND_SMS_HOOK_SECRET.
import { Webhook } from 'https://esm.sh/standardwebhooks@1.0.0';
import { deliverAuthSms, readSmsEnv } from '../_shared/sms.ts';

function json(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function hookSecret(): string {
  return (Deno.env.get('SEND_SMS_HOOK_SECRET') ?? '').replace(/^v1,whsec_/, '');
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: { http_code: 405, message: 'POST only.' } }, 405);
  const secret = hookSecret();
  if (!secret) {
    return json({ error: { http_code: 500, message: 'SEND_SMS_HOOK_SECRET is not set.' } }, 500);
  }
  const payload = await req.text();
  const headers = Object.fromEntries(req.headers);
  let event: { user?: { phone?: string }; sms?: { otp?: string } };
  try {
    event = new Webhook(secret).verify(payload, headers) as typeof event;
  } catch {
    return json({ error: { http_code: 401, message: 'The SMS hook signature was not valid.' } }, 401);
  }
  const phone = (event.user?.phone ?? '').trim();
  const otp = (event.sms?.otp ?? '').trim();
  if (!phone || !/^\d{6}$/.test(otp)) {
    return json({ error: { http_code: 400, message: 'The SMS hook payload was incomplete.' } }, 400);
  }
  const to = phone.startsWith('+') ? phone : `+${phone}`;
  const sent = await deliverAuthSms({
    to,
    otp,
    env: readSmsEnv((key) => Deno.env.get(key)),
  });
  if (!sent.ok) {
    return json({ error: { http_code: 500, message: sent.error } }, 500);
  }
  return json({});
});
