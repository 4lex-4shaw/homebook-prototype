// Creates a signed magic invite and emails a passwordless link.
// Co-owner email invites use this function too, so the mail is sent here
// instead of stopping after the invite_co_owner row write.
// The service role key stays in the function environment.
import { createClient } from 'npm:@supabase/supabase-js@2.86.0';
import { inviteEmailAddress, isCoOwnerInvite, magicInviteCall, type MagicInviteRequest } from './plan.ts';

const REDIRECT = 'https://4lex-4shaw.github.io/homebook-prototype/';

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

type AdminAuth = {
  auth: {
    admin: {
      inviteUserByEmail: (email: string, options: { redirectTo: string }) => Promise<{ error: { message?: string; code?: string } | null }>;
    };
    signInWithOtp: (input: { email: string; options: { emailRedirectTo: string; shouldCreateUser: boolean } }) => Promise<{ error: { message?: string } | null }>;
  };
};

/** Co-owners get an Auth invite, then a magic link if that address already has an account. */
async function deliverInviteEmail(
  admin: AdminAuth,
  email: string,
  redirectTo: string,
  coOwner: boolean,
): Promise<{ emailed: boolean; emailError: string }> {
  if (coOwner) {
    const invited = await admin.auth.admin.inviteUserByEmail(email, { redirectTo });
    if (!invited.error) return { emailed: true, emailError: '' };
    const mailed = await admin.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: redirectTo, shouldCreateUser: !alreadyRegistered(invited.error) },
    });
    if (!mailed.error) return { emailed: true, emailError: '' };
    return { emailed: false, emailError: mailed.error.message || invited.error.message || 'The email could not be sent.' };
  }
  const mailed = await admin.auth.signInWithOtp({
    email,
    options: { emailRedirectTo: redirectTo, shouldCreateUser: true },
  });
  if (mailed.error) return { emailed: false, emailError: mailed.error.message || 'The email could not be sent.' };
  return { emailed: true, emailError: '' };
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
  let body: MagicInviteRequest;
  try {
    body = await req.json() as MagicInviteRequest;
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
  const call = magicInviteCall(body);
  const created = await userClient.rpc(call.rpc, call.args);
  if (created.error) return json({ ok: false, error: created.error.message }, 400);
  const row = created.data && typeof created.data === 'object' ? created.data as { token?: string; expires_at?: string } : {};
  const token = row.token ?? '';
  if (!token) return json({ ok: false, error: 'The invite token was not created.' }, 500);
  const inviteUrl = `${REDIRECT}#/invite/${token}`;
  const contact = (body.contact ?? '').trim();
  const email = inviteEmailAddress(contact);
  let emailed = false;
  let emailError = '';
  if (email) {
    const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
    const sent = await deliverInviteEmail(admin, email, inviteUrl, isCoOwnerInvite(body));
    emailed = sent.emailed;
    emailError = sent.emailError;
  }
  return json({
    ok: true,
    url: inviteUrl,
    token,
    expires_at: row.expires_at ?? '',
    emailed,
    emailError,
    channel: email ? 'email' : 'sms',
  });
});
