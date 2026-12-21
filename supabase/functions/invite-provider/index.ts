// Sends a Supabase Auth invite or magic link. The service role key is read from
// the function environment (SUPABASE_SERVICE_ROLE_KEY). It is not in the repo.
import { createClient } from 'npm:@supabase/supabase-js@2.86.0';

const REDIRECT = 'https://4lex-4shaw.github.io/homebook-prototype/?next=invite';
// Magic links land on the passwordless helper page. No password setup wall.

interface InviteBody {
  homeId?: string;
  email?: string;
  spId?: string;
  resend?: boolean;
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

function alreadyRegistered(error: { message?: string; code?: string } | null): boolean {
  if (!error) return false;
  const code = (error.code ?? '').toLowerCase();
  const message = (error.message ?? '').toLowerCase();
  return code === 'email_exists'
    || code === 'user_already_exists'
    || message.includes('already been registered')
    || message.includes('already registered');
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return json({ ok: false, status: 'failed', error: 'POST only.', account: 'none' }, 405);
  }
  const url = Deno.env.get('SUPABASE_URL') ?? '';
  const anon = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  if (!url || !anon || !service) {
    return json({
      ok: false,
      status: 'failed',
      error: 'The invite function is missing SUPABASE_URL, SUPABASE_ANON_KEY, or SUPABASE_SERVICE_ROLE_KEY.',
      account: 'none',
    });
  }
  const authHeader = req.headers.get('Authorization') ?? '';
  if (!authHeader.toLowerCase().startsWith('bearer ')) {
    return json({ ok: false, status: 'failed', error: 'Sign in, then try again.', account: 'none' });
  }
  let body: InviteBody;
  try {
    body = await req.json() as InviteBody;
  } catch {
    return json({ ok: false, status: 'failed', error: 'The invite request was empty.', account: 'none' });
  }
  const homeId = typeof body.homeId === 'string' ? body.homeId : '';
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const spId = typeof body.spId === 'string' ? body.spId : '';
  const resend = body.resend === true;

  const userClient = createClient(url, anon, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const jwt = authHeader.replace(/^Bearer\s+/i, '');
  const user = await userClient.auth.getUser(jwt);
  if (user.error || !user.data.user) {
    return json({ ok: false, status: 'failed', error: user.error?.message || 'Sign in, then try again.', account: 'none' });
  }

  const prepared = await userClient.rpc('prepare_provider_invite', {
    p_home_id: homeId,
    p_email: email,
    p_sp_id: spId,
  });
  if (prepared.error) {
    return json({ ok: false, status: 'failed', error: prepared.error.message, account: 'none' });
  }
  const row = prepared.data && typeof prepared.data === 'object' ? prepared.data as { status?: string; email_sent?: boolean } : {};
  const status = row.status ?? '';
  if (status === 'already_member') {
    return json({ ok: true, status: 'already_member', error: '', account: 'existing' });
  }
  if (status === 'already_invited' && row.email_sent && !resend) {
    return json({ ok: true, status: 'already_sent', error: '', account: 'existing' });
  }

  const admin = createClient(url, service, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  let account: 'sent' = 'sent';
  let mailError = '';
  const invited = await admin.auth.admin.inviteUserByEmail(email, { redirectTo: REDIRECT });
  if (invited.error && alreadyRegistered(invited.error)) {
    const magic = await admin.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: REDIRECT, shouldCreateUser: false },
    });
    if (magic.error) mailError = magic.error.message;
  } else if (invited.error) {
    mailError = invited.error.message;
  }

  const noted = await admin.rpc('note_invite_mail', {
    p_home_id: homeId,
    p_email: email,
    p_sent: mailError === '',
    p_error: mailError,
  });
  if (noted.error) {
    const detail = mailError
      ? `${mailError} The invite record also failed: ${noted.error.message}`
      : `The email was handed to the mailer, then the invite record failed: ${noted.error.message}`;
    return json({ ok: false, status: 'failed', error: detail, account });
  }
  if (mailError) {
    return json({ ok: false, status: 'failed', error: mailError, account });
  }
  return json({
    ok: true,
    status: status === 'already_invited' ? 'resent' : 'invited',
    error: '',
    account,
  });
});
