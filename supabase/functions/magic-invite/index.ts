// Creates a signed magic invite and emails a passwordless link.
// The service role key stays in the function environment.
import { createClient } from 'npm:@supabase/supabase-js@2.86.0';

const REDIRECT = 'https://4lex-4shaw.github.io/homebook-prototype/';

interface InviteBody {
  homeId?: string;
  helperName?: string;
  role?: string;
  language?: string;
  contact?: string;
  spId?: string;
}

const corsHeaders: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function json(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'content-type': 'application/json' },
  });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ ok: false, error: 'POST only.' }, 405);
  const url = Deno.env.get('SUPABASE_URL') ?? '';
  const anon = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  if (!url || !anon || !service) {
    return json({ ok: false, error: 'The invite function is missing SUPABASE_URL, SUPABASE_ANON_KEY, or SUPABASE_SERVICE_ROLE_KEY.' }, 500);
  }
  const authHeader = req.headers.get('Authorization') ?? '';
  if (!authHeader.toLowerCase().startsWith('bearer ')) {
    return json({ ok: false, error: 'Sign in, then try again.' }, 401);
  }
  let body: InviteBody;
  try {
    body = await req.json() as InviteBody;
  } catch {
    return json({ ok: false, error: 'The invite request was empty.' }, 400);
  }
  const userClient = createClient(url, anon, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const jwt = authHeader.replace(/^Bearer\s+/i, '');
  const user = await userClient.auth.getUser(jwt);
  if (user.error || !user.data.user) {
    return json({ ok: false, error: 'Sign in, then try again.' }, 401);
  }
  const created = await userClient.rpc('create_magic_invite', {
    p_home_id: body.homeId ?? '',
    p_helper_name: body.helperName ?? '',
    p_role_label: body.role ?? '',
    p_language: body.language ?? 'en',
    p_contact: body.contact ?? '',
    p_sp_id: body.spId ?? null,
  });
  if (created.error) return json({ ok: false, error: created.error.message }, 400);
  const row = created.data && typeof created.data === 'object' ? created.data as { token?: string; expires_at?: string } : {};
  const token = row.token ?? '';
  if (!token) return json({ ok: false, error: 'The invite token was not created.' }, 500);
  const inviteUrl = `${REDIRECT}#/invite/${token}`;
  const contact = (body.contact ?? '').trim();
  let emailed = false;
  let emailError = '';
  if (contact.includes('@')) {
    const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
    const mailed = await admin.auth.signInWithOtp({
      email: contact.toLowerCase(),
      options: { emailRedirectTo: inviteUrl, shouldCreateUser: true },
    });
    if (mailed.error) emailError = mailed.error.message;
    else emailed = true;
  }
  return json({
    ok: true,
    url: inviteUrl,
    token,
    expires_at: row.expires_at ?? '',
    emailed,
    emailError,
    channel: contact.includes('@') ? 'email' : 'sms',
  });
});
