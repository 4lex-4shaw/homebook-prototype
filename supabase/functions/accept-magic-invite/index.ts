// One-tap co-owner acceptance. The WhatsApp invite token is the capability:
// the recipient does not sign in or enter an email code.
// Deploy with verify_jwt false so an unsigned phone can open the link.
// household tables are closed to service_role, so this function uses
// service-only RPCs through the admin client.
import { createClient } from 'npm:@supabase/supabase-js@2.86.0';
import {
  alreadyAcceptedDecision,
  contactLooksLikeEmail,
  INVITE_ENDED_ERROR,
  INVITE_USED_ERROR,
  inviteEmailForContact,
  inviteIsLiveCoOwner,
  inviteTokenHash,
  readInviteRow,
  readMembership,
  signupContactsProblem,
} from './plan.ts';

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

function bearerToken(header: string): string {
  if (!header.toLowerCase().startsWith('bearer ')) return '';
  return header.replace(/^Bearer\s+/i, '').trim();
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

  let token = '';
  let submittedEmail = '';
  let submittedPhone = '';
  try {
    const body = await req.json() as { token?: unknown; email?: unknown; phone?: unknown };
    token = typeof body.token === 'string' ? body.token.trim() : '';
    submittedEmail = typeof body.email === 'string' ? body.email.trim() : '';
    submittedPhone = typeof body.phone === 'string' ? body.phone.trim() : '';
  } catch {
    return json({ ok: false, error: 'The invite request was empty.' }, 400);
  }
  if (token.length < 8) return json({ ok: false, error: INVITE_ENDED_ERROR }, 410);

  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
  const tokenHash = await inviteTokenHash(token);
  const lookedUp = await admin.rpc('service_magic_invite_by_hash', { p_token_hash: tokenHash });
  const invite = readInviteRow(lookedUp.data);
  if (lookedUp.error || !inviteIsLiveCoOwner(invite)) {
    return json({ ok: false, error: INVITE_ENDED_ERROR }, 410);
  }
  const row = invite!;

  const jwt = bearerToken(req.headers.get('Authorization') ?? '');
  let callerId: string | null = null;
  if (jwt && jwt !== anon) {
    const userClient = createClient(url, anon, {
      global: { headers: { Authorization: `Bearer ${jwt}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const user = await userClient.auth.getUser(jwt);
    if (!user.error && user.data.user?.id) callerId = user.data.user.id;
  }

  let membership = null;
  if (callerId) {
    const emailOk = await admin.rpc('service_user_email_ok', { p_user_id: callerId });
    if (emailOk.error || emailOk.data !== true) {
      return json({
        ok: false,
        status: 'add_email_required',
        error: 'Add and verify an email address.',
      }, 403);
    }
    const member = await admin.rpc('service_membership_for_user', { p_home_id: row.home_id, p_user_id: callerId });
    membership = readMembership(member.data);
  }

  const accepted = alreadyAcceptedDecision({
    acceptedAt: row.accepted_at,
    acceptedBy: row.accepted_by,
    callerId,
    membership,
  });
  if (membership?.role === 'customer' && membership.is_owner) {
    return json({ ok: false, error: 'This invite is for the person you invited. Send them the link.' }, 409);
  }
  if (accepted === 'already_signed_in' && callerId && membership?.role === 'co_owner') {
    return json({
      ok: true,
      status: 'accepted',
      home_id: row.home_id,
      already_signed_in: true,
    });
  }
  if (accepted === 'already_signed_in' && callerId) {
    const restored = await admin.rpc('service_accept_co_owner_invite', {
      p_invite_id: row.id,
      p_user_id: callerId,
    });
    if (restored.error) {
      return json({ ok: false, error: restored.error.message || 'The owner invite could not be accepted.' }, 400);
    }
    const restoredRow = restored.data && typeof restored.data === 'object' ? restored.data as { status?: string } : null;
    if (restoredRow?.status === 'add_email_required') {
      return json({
        ok: false,
        status: 'add_email_required',
        error: 'Add and verify an email address.',
      }, 403);
    }
    return json({
      ok: true,
      status: 'accepted',
      home_id: row.home_id,
      already_signed_in: true,
    });
  }
  if (accepted === 'used') {
    return json({ ok: false, error: INVITE_USED_ERROR }, 410);
  }

  let userId = callerId;
  let userEmail = '';
  let hashedToken: string | null = null;
  let existingPhone = '';
  if (callerId) {
    const current = await admin.auth.admin.getUserById(callerId);
    userEmail = current.data.user?.email ?? '';
    existingPhone = typeof current.data.user?.user_metadata?.phone === 'string' ? current.data.user.user_metadata.phone : '';
  }
  const contacts = {
    email: submittedEmail || (contactLooksLikeEmail(row.contact) ? row.contact : '') || userEmail,
    phone: submittedPhone || existingPhone || (!contactLooksLikeEmail(row.contact) && !row.contact.startsWith('qr-') ? row.contact : ''),
  };
  const contactIssue = signupContactsProblem(contacts);
  if (contactIssue) {
    return json({ ok: false, error: contactIssue === 'Add your email address.' || contactIssue === 'Add your phone number.' ? 'Add both your email address and phone number.' : contactIssue }, 400);
  }

  if (!userId) {
    const ensured = await findOrCreateInviteUser(admin, row, contacts);
    if ('error' in ensured) return json({ ok: false, error: ensured.error }, 500);
    userId = ensured.userId;
    userEmail = ensured.email;
    const linked = await admin.auth.admin.generateLink({ type: 'magiclink', email: userEmail });
    hashedToken = linked.data.properties?.hashed_token ?? null;
    if (linked.error || !hashedToken) {
      return json({ ok: false, error: linked.error?.message || 'The sign-in session could not be created.' }, 500);
    }
  } else {
    userEmail = contacts.email;
    await admin.auth.admin.updateUserById(userId, { user_metadata: { email: contacts.email, phone: contacts.phone } });
  }

  const written = await admin.rpc('service_accept_co_owner_invite', {
    p_invite_id: row.id,
    p_user_id: userId,
  });
  if (written.error) {
    const message = written.error.message ?? '';
    if (message.includes('invite used')) return json({ ok: false, error: INVITE_USED_ERROR }, 410);
    if (message.includes('invite ended')) return json({ ok: false, error: INVITE_ENDED_ERROR }, 410);
    return json({ ok: false, error: message || 'The owner invite could not be accepted.' }, 400);
  }
  const writtenRow = written.data && typeof written.data === 'object' ? written.data as { status?: string } : null;
  if (writtenRow?.status === 'add_email_required') {
    return json({
      ok: false,
      status: 'add_email_required',
      error: 'Add and verify an email address.',
    }, 403);
  }

  return json({
    ok: true,
    status: 'accepted',
    home_id: row.home_id,
    role: 'co_owner',
    email: userEmail,
    token_hash: hashedToken,
  });
});

async function findOrCreateInviteUser(
  admin: ReturnType<typeof createClient>,
  row: { id: string; contact: string; helper_name: string },
  contacts: { email: string; phone: string },
): Promise<{ userId: string; email: string } | { error: string }> {
  const email = contacts.email.trim().toLowerCase() || inviteEmailForContact(row.contact, row.id);
  const existing = await admin.rpc('auth_user_id_by_email', { p_email: email });
  if (!existing.error && typeof existing.data === 'string' && existing.data) {
    await admin.auth.admin.updateUserById(existing.data, { user_metadata: { email, phone: contacts.phone } });
    return { userId: existing.data, email };
  }
  const created = await admin.auth.admin.createUser({
    email,
    email_confirm: true,
    user_metadata: { full_name: row.helper_name, email, phone: contacts.phone, invite_id: row.id },
  });
  if (created.data.user?.id) return { userId: created.data.user.id, email };
  if (alreadyRegistered(created.error)) {
    const again = await admin.rpc('auth_user_id_by_email', { p_email: email });
    if (!again.error && typeof again.data === 'string' && again.data) {
      return { userId: again.data, email };
    }
  }
  return { error: created.error?.message || 'The owner account could not be created.' };
}
