import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('every signup surface requires both email and phone', () => {
  const welcome = readFileSync(new URL('../pages/welcome.tsx', import.meta.url), 'utf8');
  const home = readFileSync(new URL('../pages/home.tsx', import.meta.url), 'utf8');
  const invite = readFileSync(new URL('../pages/helperInvite.tsx', import.meta.url), 'utf8');
  const capture = readFileSync(new URL('../pages/providerInviteCapture.tsx', import.meta.url), 'utf8');
  const providerForm = readFileSync(new URL('../pages/providerForm.tsx', import.meta.url), 'utf8');
  const sql = readFileSync(new URL('../../supabase/migrations/20261225220000_signup_requires_email_and_phone.sql', import.meta.url), 'utf8');
  const edge = readFileSync(new URL('../../supabase/functions/accept-magic-invite/index.ts', import.meta.url), 'utf8');

  it('requires both contacts on new owner and provider account signup', () => {
    expect(welcome).toContain('SignupContactFields');
    expect(welcome).toContain('signupContactsProblem({ email: contact, phone: signupPhone })');
    expect(welcome).toContain('signupContactsReady({ email: contact, phone: signupPhone })');
    expect(welcome).toContain('persistAccountContacts');
    expect(welcome).toContain('Create your account');
    expect(welcome).toContain('Use a password');
  });

  it('requires both contacts when creating or adding a home', () => {
    expect(welcome).toContain('signupContactsProblem({ email, phone })');
    expect(home).toContain('signupContactsProblem({ email, phone })');
    expect(home).toContain('SignupContactFields');
  });

  it('requires both contacts on co-owner and provider invite acceptance', () => {
    expect(invite).toContain('invite-email-input');
    expect(invite).toContain('invite-phone-input');
    expect(invite).toContain('requireSignupContacts');
    expect(invite).toContain('completeOneTapCoOwnerJoin(current.token, contacts');
    expect(invite).toContain('acceptLiveHelperInvite(invite.token, contacts)');
    expect(invite).toContain('Add both your email address and phone number to join');
  });

  it('requires both contacts on provider QR capture and leaves Add Service Provider as phone or email', () => {
    expect(capture).toContain('Email Address (required)');
    expect(capture).toContain('Phone number (required)');
    expect(capture).toContain('signupContactsReady');
    expect(providerForm).toContain('Add a phone number or an email. At least one is required.');
    expect(providerForm).toContain('requiredProviderContactProblem');
  });

  it('enforces both contacts in the local migration and invite Edge Function without applying them live', () => {
    expect(sql).toContain('Add both your email address and phone number.');
    expect(sql).toContain('household.require_signup_contacts');
    expect(sql).toContain('create or replace function public.accept_magic_invite');
    expect(sql).toContain('p_email text default');
    expect(sql).toContain('p_phone text default');
    expect(sql).toContain('create or replace function public.capture_provider_invite_session');
    expect(sql).toContain('Do not run this from the coding agent against production');
    expect(edge).toContain('signupContactsProblem');
    expect(edge).toContain('submittedEmail');
    expect(edge).toContain('submittedPhone');
    expect(edge).toContain('phone: contacts.phone');
  });
});
