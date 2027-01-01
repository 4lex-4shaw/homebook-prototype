import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  isPasskeyCancelled,
  isPasskeyDisabled,
  passkeyErrorCode,
  passkeyRegisterErrorCopy,
  passkeySetupLabel,
  passkeySignInErrorCopy,
  passkeySignInLabel,
  PASSKEY_LAST_DELETE_COPY,
  PASSKEY_NOT_FOUND_COPY,
} from './passkeyAuth';

describe('passkey sign-in copy and errors', () => {
  it('uses Face ID wording on iPhone and a generic label elsewhere', () => {
    expect(passkeySignInLabel('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)')).toBe('Sign in with Face ID');
    expect(passkeySignInLabel('Mozilla/5.0 (Linux; Android 14)')).toBe('Sign in with fingerprint or face');
    expect(passkeySignInLabel('Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe('Sign in with Face ID or passkey');
    expect(passkeySetupLabel('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)')).toBe('Set up Face ID');
  });

  it('treats a cancelled Face ID prompt as a quiet return', () => {
    expect(isPasskeyCancelled({ name: 'NotAllowedError', message: 'The operation either timed out or was not allowed.' })).toBe(true);
    expect(isPasskeyCancelled({ code: 'ERROR_CEREMONY_ABORTED', message: 'Ceremony aborted' })).toBe(true);
    expect(passkeySignInErrorCopy({ name: 'NotAllowedError', message: 'The operation either timed out or was not allowed.' })).toBeNull();
  });

  it('points a missing credential at phone sign-in and hides a disabled project', () => {
    expect(passkeySignInErrorCopy({ code: 'webauthn_credential_not_found', message: 'not found' })).toBe(PASSKEY_NOT_FOUND_COPY);
    expect(PASSKEY_NOT_FOUND_COPY.toLowerCase()).toContain('phone');
    expect(isPasskeyDisabled({ code: 'passkey_disabled', message: 'Passkeys are disabled' })).toBe(true);
    expect(passkeySignInErrorCopy({ code: 'passkey_disabled' })).toBeNull();
    expect(passkeyErrorCode({ code: 'webauthn_challenge_expired' })).toBe('webauthn_challenge_expired');
    expect(passkeyRegisterErrorCopy({ code: 'webauthn_credential_exists' })).toContain('already has');
    expect(PASSKEY_LAST_DELETE_COPY).toContain('text or email codes');
  });

  it('wires Face ID into every sign-in, setup, home, and settings surface', () => {
    const client = readFileSync(new URL('./supabaseClient.ts', import.meta.url), 'utf8');
    const signIn = readFileSync(new URL('../components/AccountSignIn.tsx', import.meta.url), 'utf8');
    const welcome = readFileSync(new URL('../pages/welcome.tsx', import.meta.url), 'utf8');
    const invite = readFileSync(new URL('../pages/helperInvite.tsx', import.meta.url), 'utf8');
    const qr = readFileSync(new URL('../pages/providerInviteCapture.tsx', import.meta.url), 'utf8');
    const success = readFileSync(new URL('../components/InviteJoinedSuccess.tsx', import.meta.url), 'utf8');
    const home = readFileSync(new URL('../pages/home.tsx', import.meta.url), 'utf8');
    const work = readFileSync(new URL('../pages/work.tsx', import.meta.url), 'utf8');
    const house = readFileSync(new URL('../pages/houseHome.tsx', import.meta.url), 'utf8');
    const settings = readFileSync(new URL('../pages/settings.tsx', import.meta.url), 'utf8');
    const messages = readFileSync(new URL('../pages/messages.tsx', import.meta.url), 'utf8');
    const privacy = readFileSync(new URL('../../public/privacy.html', import.meta.url), 'utf8');
    const welcomeSource = welcome;
    expect(client).toContain('experimental: { passkey: true }');
    expect(signIn).toContain('PasskeySignInButton');
    expect(signIn).toContain('welcome-password-signin');
    const button = readFileSync(new URL('../components/PasskeySignInButton.tsx', import.meta.url), 'utf8');
    const phone = readFileSync(new URL('../components/PhoneSignInPanel.tsx', import.meta.url), 'utf8');
    const auth = readFileSync(new URL('./passkeyAuth.ts', import.meta.url), 'utf8');
    expect(button).toContain('webAuthnAvailable()');
    expect(button).toContain('startConditionalPasskeySignIn');
    expect(button).toContain('abortConditionalPasskeyRequest');
    expect(button).toContain('stopConditionalPasskeySignIn');
    expect(button).toContain('isConditionalMediationAvailable');
    const prompt = readFileSync(new URL('../components/PasskeyPromptCard.tsx', import.meta.url), 'utf8');
    expect(prompt).not.toContain('subscribeAccountOnboarding');
    expect(auth).toContain('passkeyListInflight');
    expect(phone).toContain('username webauthn');
    expect(auth).toContain('cached === true');
    expect(welcome).toContain('PasskeySignInButton');
    expect(welcome).toContain('PasskeySetupStep');
    expect(invite).toContain('AccountSignIn');
    expect(success).toContain('PasskeySetupStep');
    expect(qr).toContain('PasskeySetupStep');
    expect(qr).toContain('AccountSignIn');
    expect(home).toContain('PasskeyPromptCard');
    expect(work).toContain('PasskeyPromptCard');
    expect(house).toContain('PasskeyPromptCard');
    expect(settings).toContain('PasskeySettings');
    expect(messages).toContain('PasskeyPromptCard');
    expect(welcomeSource).not.toContain('holdPasskeySetup');
    expect(privacy).toContain('credential id, name, and usage dates');
    expect(privacy).toContain('never leave the device');
  });
});
