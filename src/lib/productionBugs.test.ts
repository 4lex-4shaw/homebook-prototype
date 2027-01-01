import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { isCoOwnerInvite, magicInviteCall } from '../../supabase/functions/magic-invite/plan';

describe('co-owner magic invite', () => {
  it('calls invite_co_owner and still sends mail for an email address', () => {
    expect(isCoOwnerInvite({ role: 'co_owner', contact: 'jamie@example.com' })).toBe(true);
    expect(isCoOwnerInvite({ kind: 'co-owner', contact: 'jamie@example.com' })).toBe(true);
    expect(magicInviteCall({
      kind: 'owner',
      role: 'owner',
      email: 'new.owner@example.com',
      phone: '5083082958',
      contact: 'new.owner@example.com',
    }).rpc).toBe('create_account_invite');
    expect(magicInviteCall({
      homeId: 'home-1',
      helperName: 'Jamie Chen',
      role: 'co_owner',
      kind: 'co_owner',
      contact: 'jamie@example.com',
    })).toEqual({
      rpc: 'invite_co_owner',
      args: {
        p_home_id: 'home-1',
        p_email: 'jamie@example.com',
        p_name: 'Jamie Chen',
        p_delivery: null,
      },
    });
    const source = readFileSync(new URL('../../supabase/functions/magic-invite/index.ts', import.meta.url), 'utf8');
    expect(source).toContain('inviteUserByEmail');
    expect(source).toContain('signInWithOtp');
    expect(source).toContain('emailed');
    expect(source).toContain('isCoOwnerInvite');
    expect(source).toContain('deliverInviteSms');
    expect(source).toContain('isSmsInvite');
    const plan = readFileSync(new URL('../../supabase/functions/magic-invite/plan.ts', import.meta.url), 'utf8');
    expect(plan).toContain('api.pingram.io/sms');
    expect(plan).toContain('PINGRAM_API_KEY');
    expect(plan).toContain('api.twilio.com');
    expect(plan).toContain('TWILIO_ACCOUNT_SID');
    expect(plan).toContain('TWILIO_AUTH_TOKEN');
    expect(plan).toContain('TWILIO_FROM_NUMBER');
    expect(source).toContain('readSmsEnv');
    expect(source).toContain('isWhatsAppInvite');
    expect(source).toContain("channel: 'whatsapp'");
  });
});

describe('my_homes volatility', () => {
  const sql = readFileSync(new URL('../../supabase/migrations/20261221220000_my_homes_volatile.sql', import.meta.url), 'utf8');

  it('alters my_homes to volatile and leaves read-only stable RPCs alone', () => {
    expect(sql.toLowerCase()).toContain('alter function public.my_homes() volatile');
    expect(sql).toContain('hit_limit');
    expect(sql).toContain('public.open_magic_invite');
    expect(sql).toContain('public.peek_magic_invite');
    expect(sql).toContain('public.open_vendor_pass');
    expect(sql).not.toMatch(/alter function public\.open_magic_invite/i);
  });
});

describe('list_home_messages volatility', () => {
  const sql = readFileSync(new URL('../../supabase/migrations/20261222180000_list_home_messages_volatile.sql', import.meta.url), 'utf8');
  const parity = readFileSync(new URL('../../supabase/migrations/20261222170000_option_a_helper_provider_co_owner_parity.sql', import.meta.url), 'utf8');

  it('alters list_home_messages to volatile after the STABLE redefinition that calls hit_limit', () => {
    expect(sql.toLowerCase()).toContain('alter function public.list_home_messages(text, uuid) volatile');
    expect(sql).toContain('hit_limit');
    const listFn = parity.slice(
      parity.indexOf('create or replace function public.list_home_messages'),
      parity.indexOf('revoke all on function public.list_home_messages'),
    );
    expect(listFn).toMatch(/\bstable\b/);
    expect(listFn).toContain('household.hit_limit');
  });
});

describe('invite URL wrapping', () => {
  const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');

  it('wraps long invite and pass URLs inside the modal', () => {
    const block = css.slice(css.indexOf('.invite-url-text'), css.indexOf('.invite-url-text') + 240);
    expect(block).toContain('overflow-wrap: anywhere');
    expect(block).toContain('word-break: break-word');
    const sheet = readFileSync(new URL('../components/MagicInviteSheet.tsx', import.meta.url), 'utf8');
    const coOwner = readFileSync(new URL('../components/CoOwnerPanel.tsx', import.meta.url), 'utf8');
    const pass = readFileSync(new URL('../pages/vendorPass.tsx', import.meta.url), 'utf8');
    expect(sheet).toContain('invite-url-text');
    expect(coOwner).toContain('invite-url-text');
    expect(coOwner).toContain('emailSentNotice');
    expect(pass).toContain('invite-url-text');
  });
});
