import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { passwordProblem } from './account';
import { csvCell } from './csv';
import { friendlyHomeError } from './household';
import { inviteSentence, inviteWaitMessage, mergeRemoteMessages, type InviteEmailResult } from './homeMessages';
import type { Message } from './types';

describe('security helpers', () => {
  it('neutralizes spreadsheet formulas in CSV cells', () => {
    expect(csvCell('=1+1 HB test')).toBe(`"'=1+1 HB test"`);
    expect(csvCell('+cmd')).toBe(`"'+cmd"`);
    expect(csvCell('-2+3')).toBe(`"'-2+3"`);
    expect(csvCell('@sum')).toBe(`"'@sum"`);
    expect(csvCell('normal')).toBe('"normal"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
  });

  it('turns database errors into sentences a customer can use', () => {
    expect(friendlyHomeError('invalid household key')).toMatch(/doesn’t look right/);
    expect(friendlyHomeError('home not found')).toMatch(/doesn’t match a home/);
    expect(friendlyHomeError('this home already belongs to an account')).toMatch(/another account|already belongs/);
    expect(friendlyHomeError('sign in first')).toMatch(/Sign in/);
    expect(friendlyHomeError('not allowed')).toMatch(/owner/);
  });

  it('requires a longer password than the project default of 6', () => {
    expect(passwordProblem('abc')).toMatch(/8/);
    expect(passwordProblem('password')).toMatch(/too easy to guess/);
    expect(passwordProblem('abcdefgh')).toBeNull();
  });

  it('reports whether the invite email was sent', () => {
    const sent: InviteEmailResult = { ok: true, status: 'invited', error: '', account: 'created' };
    const failed: InviteEmailResult = { ok: false, status: 'failed', error: 'rate limit exceeded', account: 'none' };
    expect(inviteSentence('Ana', 'a@b.co', sent)).toMatch(/emailed a@b.co/);
    expect(inviteSentence('Ana', 'a@b.co', sent)).not.toMatch(/set a password|sign-in link/);
    expect(inviteSentence('Ana', 'a@b.co', { ...sent, account: 'existing' })).toBe(inviteSentence('Ana', 'a@b.co', sent));
    expect(inviteSentence('Ana', 'a@b.co', failed)).toMatch(/could not email a@b.co/);
    expect(inviteSentence('Ana', 'a@b.co', failed)).toMatch(/rate limit exceeded/);
    expect(inviteSentence('Ana', 'a@b.co', { ok: true, status: 'already_member', error: '', account: 'existing' })).toMatch(/already has access/);
    const wait = 'For security purposes, you can only request this after 57 seconds.';
    expect(inviteWaitMessage(wait)).toBe('An invite was already sent. You can send another in 57 s.');
    expect(inviteSentence('Ana', 'a@b.co', { ok: false, status: 'failed', error: wait, account: 'none' })).not.toMatch(/For security purposes/);
  });

  it('keeps an unsent message pending when the server does not have it', () => {
    const local: Message[] = [{ id: 'local', threadId: 't', from: 'customer', body: 'offline', createdAt: '2026-12-15T00:00:00.000Z', pending: true }];
    const remote: Message[] = [{ id: 'server', threadId: 't', from: 'provider', body: 'hi', createdAt: '2026-12-15T00:00:01.000Z' }];
    const merged = mergeRemoteMessages(local, remote);
    expect(merged.find((message) => message.id === 'local')?.pending).toBe(true);
    expect(merged.find((message) => message.id === 'server')?.pending).toBe(false);
  });
});

describe('member access migration', () => {
  const access = readFileSync(new URL('../../supabase/migrations/20261215225805_member_access.sql', import.meta.url), 'utf8');
  const grants = readFileSync(new URL('../../supabase/migrations/20261215225807_feedback_grants.sql', import.meta.url), 'utf8');

  it('seals recovery keys and withholds them from providers', () => {
    expect(access).toContain('pgp_sym_encrypt');
    expect(access).toContain('when m.role = \'customer\' then household.reveal_recovery_key');
    expect(access).toContain('household.require_owner');
    expect(access).toContain('public.remove_provider');
    expect(access).toContain('public.provider_pull');
  });

  it('derives message authorship from membership and filters provider threads', () => {
    expect(access).toContain('p_role is ignored');
    expect(access).toContain('author_user_id');
    expect(access).toContain("v_role = 'customer' or m.sp_id = v_sp");
  });

  it('does not key rate limits on the first X-Forwarded-For entry', () => {
    expect(access).toContain('cardinality(v_parts)');
    expect(access).not.toMatch(/split_part\([\s\S]*x-forwarded-for[\s\S]*1\)/);
    expect(access).toContain('create:global');
    expect(access).toContain("interval '3 hours'");
  });

  it('revokes excess feedback grants and forces reviewer_email', () => {
    expect(grants).toContain('revoke all on table public.feedback_tickets');
    expect(grants).toContain('grant insert on table public.feedback_tickets to anon');
    expect(grants).not.toContain('grant update');
    expect(grants).not.toContain('grant delete');
    expect(grants).not.toContain('grant truncate');
    expect(grants).toContain('force_reviewer_email');
    expect(grants).toContain('drop table public.app_reviewers');
    expect(grants).toContain('limit_feedback_insert');
  });
});

describe('message delivery', () => {
  const delivery = readFileSync(new URL('../../supabase/migrations/20261215233906_message_delivery.sql', import.meta.url), 'utf8');
  const invite = readFileSync(new URL('../../supabase/functions/invite-provider/index.ts', import.meta.url), 'utf8');
  const client = readFileSync(new URL('./homeMessages.ts', import.meta.url), 'utf8');

  it('stores a customer message only after an invite email or a provider membership', () => {
    expect(delivery).toContain('provider not invited');
    expect(delivery).toContain('email_sent_at is not null');
    expect(delivery).toContain('p_role is ignored');
    expect(delivery).toContain('author_user_id');
    expect(delivery).toContain("m.role = 'provider' and m.sp_id is not null and m.sp_id = home_messages.sp_id");
    expect(delivery).toContain('grant select on table household.home_messages to authenticated');
    expect(delivery).not.toContain('grant select on table household.home_messages to anon');
    expect(delivery).toContain('supabase_realtime');
    expect(delivery).toContain("is distinct from 'service_role'");
    expect(delivery).not.toContain('recovery_key');
  });

  it('answers the browser preflight before any other method', () => {
    const options = invite.indexOf("req.method === 'OPTIONS'");
    const postOnly = invite.indexOf("req.method !== 'POST'");
    expect(options).toBeGreaterThan(-1);
    expect(options).toBeLessThan(postOnly);
    expect(invite).toContain("'Access-Control-Allow-Origin': '*'");
    expect(invite).toContain('authorization, x-client-info, apikey, content-type');
  });

  it('sends Auth email from the function environment and not from the client', () => {
    expect(invite).toContain('inviteUserByEmail');
    expect(invite).toContain('signInWithOtp');
    expect(invite).toContain('https://4lex-4shaw.github.io/homebook-prototype/?next=invite');
    expect(invite).toContain("Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')");
    expect(invite).not.toMatch(/eyJ[A-Za-z0-9_-]{20,}/);
    expect(client).toContain("functions.invoke('invite-provider'");
    expect(client).not.toContain('inviteUserByEmail');
    expect(client).not.toContain('SERVICE_ROLE');
  });
});

describe('anon execute', () => {
  const sql = readFileSync(new URL('../../supabase/migrations/20261216001054_anon_execute.sql', import.meta.url), 'utf8');

  it('revokes anon from signed-in functions and leaves public backup calls alone', () => {
    for (const name of [
      'public.thread_gate(uuid, text)',
      'public.prepare_provider_invite(uuid, text, text)',
      'public.provider_pull(uuid)',
      'public.remove_provider(text, text)',
      'public.join_confirmed_home(text)',
      'public.claim_home(text)',
      'public.accept_invites()',
      'public.invite_provider(text, text, text)',
      'public.invite_provider(text, text)',
    ]) {
      expect(sql).toContain(`revoke execute on function ${name} from anon`);
    }
    expect(sql).not.toContain('home_pull');
    expect(sql).not.toContain('home_push');
    expect(sql).not.toContain('confirmation_create');
    expect(sql).not.toContain('confirmation_status');
    expect(sql).not.toContain('feedback_tickets');
  });
});

describe('message read policy', () => {
  const sql = readFileSync(new URL('../../supabase/migrations/20261216011604_message_read.sql', import.meta.url), 'utf8');

  it('lets Realtime check membership without a select grant', () => {
    expect(sql).toContain('security definer');
    expect(sql).toContain("set search_path = ''");
    expect(sql).toContain('revoke all on function household.can_read_home_message(uuid, text) from public, anon');
    expect(sql).toContain('grant execute on function household.can_read_home_message(uuid, text) to authenticated');
    expect(sql).toContain('(select household.can_read_home_message(home_id, sp_id))');
    expect(sql).not.toMatch(/grant select on (table )?household\.memberships/i);
    expect(sql).toContain("m.role = 'customer'");
    expect(sql).toContain('m.sp_id is not null');
    expect(sql).toContain('m.sp_id = p_sp');
  });
});

describe('address claim migration', () => {
  const sql = readFileSync(new URL('../../supabase/migrations/20261216015350_address_claim.sql', import.meta.url), 'utf8');

  it('normalizes the address and refuses a second owned home', () => {
    expect(sql).toContain('household.normalize_address');
    expect(sql).toContain('\\m(street|st)\\M');
    expect(sql).toContain('\\m(apartment|apt)\\M');
    expect(sql).toContain('address_key');
    expect(sql).toContain("raise exception 'address_owned'");
    expect(sql).toContain("raise exception 'home_claimed'");
    const find = sql.slice(sql.indexOf('function public.find_home_by_address'), sql.indexOf('function public.request_join_home'));
    expect(find).toContain("'exists_owned'");
    expect(find).not.toContain("'id'");
    expect(find).not.toContain('email');
  });

  it('keeps a typed address from opening the home', () => {
    const request = sql.slice(sql.indexOf('function public.request_join_home'), sql.indexOf('function public.my_join_requests'));
    expect(request).not.toContain('insert into household.memberships');
    expect(request).toContain("status', 'pending'");
    expect(sql).toContain('revoke all on function public.find_home_by_address(text, text, text, text, text) from public, anon');
    expect(sql).toContain('grant execute on function public.find_home_by_address(text, text, text, text, text) to authenticated');
    expect(sql).toContain('enable row level security');
    expect(sql).toContain('home_join_requests_one_pending');
    expect(sql).toContain('key_hash = household.key_hash(v_key)');
    expect(sql).toContain('delete from household.memberships');
  });

  it('grandfathers existing duplicate addresses and still allows a second customer on the same home', () => {
    expect(sql).toContain('is not distinct from household.normalize_address(old.address)');
    expect(sql).toContain('user_id = new.user_id');
    expect(sql).toContain('and user_id = v_uid and role = \'customer\'');
    expect(sql).toContain('grandfathered duplicates keep syncing');
    const claim = sql.slice(sql.indexOf('function public.claim_home'), sql.indexOf('function public.find_home_by_address'));
    expect(claim).toContain('not exists');
    expect(claim).toContain('address_owned');
    expect(sql).toContain('Apply after 20261216011604_message_read.sql');
  });
});

describe('privacy notes and transfer', () => {
  const sql = readFileSync(new URL('../../supabase/migrations/20261217180000_privacy_notes_and_transfer.sql', import.meta.url), 'utf8');

  it('hides owner notes and follows trade tags instead of a blanket all', () => {
    expect(sql).toContain('household.note_visible_to_provider');
    expect(sql).toContain("assigned.id <> 'all'");
    expect(sql).toContain("r.payload - 'notes' - 'rate' - 'venmo' - 'zelle' - 'bio'");
    expect(sql).toContain('deviceOnly');
    expect(sql).toContain("code', 'not_allowed'");
    expect(sql).not.toContain("'claim'");
    const finder = sql.slice(sql.indexOf('function public.find_home_by_address'), sql.indexOf('function public.request_join_home'));
    expect(finder).toContain("'exists_owned', false");
    expect(finder).not.toContain('address_is_owned');
    const request = sql.slice(sql.indexOf('function public.request_join_home'), sql.indexOf('create table if not exists household.home_transfers'));
    expect(request).toContain("'status', 'received'");
    expect(request).not.toContain('address_not_owned');
  });

  it('stores a transfer until the recipient accepts', () => {
    const instant = sql.slice(sql.indexOf('function public.transfer_home'), sql.indexOf('function public.request_home_transfer'));
    expect(instant).toContain("raise exception 'acceptance_required'");
    expect(instant).not.toContain('insert into household.memberships');
    expect(sql).toContain('function public.request_home_transfer');
    expect(sql).toContain('function public.accept_home_transfer');
    expect(sql).toContain('function public.cancel_home_transfer');
    expect(sql).toContain("raise exception 'recipient_is_provider'");
    expect(sql).toContain('enable row level security');
    expect(sql).toContain('revoke all on household.home_transfers from public, anon, authenticated');
    expect(sql).not.toContain('p_requester :=');
    const accept = sql.slice(sql.indexOf('function public.accept_home_transfer'), sql.indexOf('comment on function public.accept_home_transfer'));
    expect(accept).toContain('household.key_hash(v_key)');
    expect(accept).toContain('delete from household.memberships');
  });
});

describe('stored secret note scrub', () => {
  const sql = readFileSync(new URL('../../supabase/migrations/20261218140000_scrub_stored_secret_notes.sql', import.meta.url), 'utf8');

  it('clears pre-fix secret bodies without moving updated_at', () => {
    expect(sql).toContain('household.note_holds_device_secret');
    expect(sql).toContain('household.scrub_device_note');
    expect(sql).toContain('v_existing_at = v_updated');
    expect(sql).toContain("payload->>'deviceOnly' = 'true'");
    expect(sql).toContain('coalesce(v_old, 0) + 256');
    expect(sql).toContain('Leave updated_at alone');
    const backfill = sql.slice(sql.lastIndexOf('update household.records'), sql.lastIndexOf('update household.stats'));
    expect(backfill).toContain('set payload = household.scrub_device_note(payload)');
    expect(backfill).not.toContain('updated_at =');
    expect(sql).toContain("set search_path = ''");
    expect(sql).toContain('revoke all on function household.scrub_device_note(jsonb) from public, anon, authenticated');
    expect(sql).not.toContain('grant execute on function household.note_holds_device_secret');
  });

  it('hides a stored secret from provider_pull and accepts a same-timestamp scrub', () => {
    const pull = sql.slice(sql.indexOf('function public.provider_pull'));
    expect(pull).toContain('household.scrub_device_note(r.payload)');
    expect(pull).toContain('household.note_holds_device_secret(r.payload)');
    expect(pull).toContain('grant execute on function public.provider_pull(uuid) to authenticated');
    const push = sql.slice(sql.indexOf('function public.home_push'), sql.indexOf('comment on function public.home_push'));
    expect(push).toContain('household.scrub_device_note(v_payload)');
    expect(push).toContain('A newer row still wins');
    expect(sql).toContain('grant execute on function public.home_push(text, jsonb, jsonb) to anon, authenticated');
  });
});

describe('member owner and message checks', () => {
  const sql = readFileSync(new URL('../../supabase/migrations/20261217200000_member_owner_and_message_checks.sql', import.meta.url), 'utf8');

  it('withholds the recovery key, delete, and transfer from an approved member', () => {
    expect(sql).toContain('is_owner');
    expect(sql).toContain('memberships_one_owner');
    const homes = sql.slice(sql.indexOf('function public.my_homes'), sql.indexOf('function public.member_pull'));
    expect(homes).toContain('when m.role = \'customer\' and m.is_owner then household.reveal_recovery_key');
    expect(homes).toContain('else null');
    const deleted = sql.slice(sql.indexOf('function public.home_delete'), sql.indexOf('function public.list_join_requests'));
    expect(deleted).toContain('household.caller_is_owner');
    expect(deleted).toContain("raise exception 'not allowed'");
    const approve = sql.slice(sql.indexOf('function public.approve_join_request'), sql.indexOf('function public.deny_join_request'));
    expect(approve).toContain("'customer', false");
    expect(approve).not.toContain('reveal_recovery_key');
    expect(sql).toContain('function public.list_home_members');
    expect(sql).toContain('function public.remove_home_member');
    const transfer = sql.slice(sql.indexOf('function public.request_home_transfer'), sql.indexOf('function public.my_outgoing_transfers'));
    expect(transfer).toContain('household.caller_is_owner');
    expect(transfer).toContain("raise exception 'invalid email'");
    expect(transfer).toContain("raise exception 'already_owner'");
    expect(transfer).toContain('household.transfer_email_ok');
    const outgoing = sql.slice(sql.indexOf('function public.my_outgoing_transfers'), sql.indexOf('function public.cancel_home_transfer'));
    expect(outgoing).not.toContain('t.from_user = v_uid');
    expect(outgoing).toContain("t.status = 'pending'");
  });

  it('refuses a mismatched thread and a whitespace-only message', () => {
    const post = sql.slice(sql.indexOf('function public.post_home_message'), sql.indexOf('comment on function public.post_home_message'));
    expect(post).toContain("'thread-' || p_sp_id");
    expect(post).toContain("raise exception 'thread mismatch'");
    expect(post).toContain("raise exception 'empty message'");
    expect(post).toContain('[[:space:]]');
    expect(sql).toContain('p_role is ignored');
  });
});

describe('address claim follow-up', () => {
  const sql = readFileSync(new URL('../../supabase/migrations/20261216021311_address_claim_followup.sql', import.meta.url), 'utf8');

  it('refuses a provider recipient and does not say whether an email has an account', () => {
    const transfer = sql.slice(sql.indexOf('function public.transfer_home'), sql.indexOf('comment on function public.transfer_home'));
    expect(transfer).toContain("raise exception 'recipient_is_provider'");
    expect(transfer).toContain("raise exception 'not allowed'");
    expect(transfer).not.toContain('account not found');
    expect(transfer).not.toContain('sp_id = null');
    expect(transfer).toContain("hit_limit('transfer:'");
    expect(transfer).toContain(", 10,");
    expect(transfer).toContain("role = 'provider'");
    expect(sql).toContain('One membership row cannot be both provider and customer');
  });

  it('returns the address the requester typed and not the home id', () => {
    const mine = sql.slice(sql.indexOf('function public.my_join_requests'), sql.indexOf('function public.transfer_home'));
    expect(mine).toContain("'address', r.submitted_address");
    expect(mine).not.toContain('home_id');
    expect(mine).not.toContain('email');
    const request = sql.slice(sql.indexOf('function public.request_join_home'), sql.indexOf('function public.my_join_requests'));
    expect(request).toContain('submitted_address');
    expect(request).not.toContain('insert into household.memberships');
    expect(sql).toContain('Follow-up to 20261216015350_address_claim.sql');
  });
});
