import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { passwordProblem } from './account';
import { csvCell } from './csv';
import { friendlyHomeError } from './household';
import { inviteNotice, mergeRemoteMessages } from './homeMessages';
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
    expect(passwordProblem('abcdefgh')).toBeNull();
  });

  it('does not claim an invite email was sent', () => {
    expect(inviteNotice('a@b.co', 'invited')).toMatch(/did not email/);
    expect(inviteNotice('a@b.co', 'already_member')).toMatch(/already on this home/);
    expect(inviteNotice('a@b.co', 'already_invited')).toMatch(/did not send an email/);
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
  const access = readFileSync(new URL('../../supabase/migrations/20261215230000_member_access.sql', import.meta.url), 'utf8');
  const grants = readFileSync(new URL('../../supabase/migrations/20261215231000_feedback_grants.sql', import.meta.url), 'utf8');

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
