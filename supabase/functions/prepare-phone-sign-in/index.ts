// Attach a stored phone to the one matching Auth user before phone OTP.
// The response is the same whether or not an account exists.
import { createClient } from 'npm:@supabase/supabase-js@2.86.0';

const corsHeaders: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const GENERIC = { ok: true };

function json(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'content-type': 'application/json' },
  });
}

function digitsOf(phone: string): string {
  return phone.replace(/\D/g, '');
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ ok: false, error: 'POST only.' }, 405);
  const url = Deno.env.get('SUPABASE_URL') ?? '';
  const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  if (!url || !service) return json(GENERIC);
  let phone = '';
  try {
    const body = await req.json() as { phone?: unknown };
    phone = typeof body.phone === 'string' ? body.phone.trim() : '';
  } catch {
    return json(GENERIC);
  }
  const digits = digitsOf(phone);
  if (digits.length < 10 || digits.length > 15) return json(GENERIC);

  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
  const allowed = await admin.rpc('phone_otp_prepare_allowed', { p_phone: phone });
  if (allowed.error || allowed.data !== true) {
    return json({ ok: false, error: 'Too many attempts. Please try again in a little while.' }, 429);
  }

  const decided = await admin.rpc('phone_signin_decision', { p_phone: phone });
  const decision = decided.data && typeof decided.data === 'object'
    ? decided.data as { decision?: string; user_id?: string; e164?: string }
    : {};
  if (decision.decision === 'attach' && decision.user_id && decision.e164) {
    await admin.auth.admin.updateUserById(decision.user_id, {
      phone: decision.e164,
      phone_confirm: false,
    });
  }
  return json(GENERIC);
});
