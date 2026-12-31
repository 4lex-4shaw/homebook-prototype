import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { HOME_SCREEN_APP_URL, HOME_SCREEN_STORAGE_COPY, shouldOfferInviteHomeScreenPrompt } from './inviteHomeScreen';
import {
  HOME_SCREEN_JOINED_LEDE,
  HOME_SCREEN_SIGN_IN_CLAIM_TITLE,
  HOME_SCREEN_SIGN_IN_COPY_BUTTON,
  HOME_SCREEN_SIGN_IN_PASTE_BUTTON,
  HOME_SCREEN_SIGN_IN_PROMPT_TITLE,
} from './restoreHoldCopy';

describe('invite Home Screen prompt', () => {
  it('offers the prompt in a phone browser and hides it in the installed app', () => {
    expect(shouldOfferInviteHomeScreenPrompt({ standalone: false, native: false, phone: true })).toBe(true);
    expect(shouldOfferInviteHomeScreenPrompt({ standalone: true, native: false, phone: true })).toBe(false);
    expect(shouldOfferInviteHomeScreenPrompt({ standalone: false, native: true, phone: true })).toBe(false);
    expect(shouldOfferInviteHomeScreenPrompt({ standalone: false, native: false, phone: false })).toBe(false);
  });

  it('names the GitHub Pages Home Screen app and the iPhone storage split', () => {
    expect(HOME_SCREEN_APP_URL).toBe('https://4lex-4shaw.github.io/homebook-prototype/');
    expect(HOME_SCREEN_STORAGE_COPY).toContain('separate sign-ins');
    expect(HOME_SCREEN_STORAGE_COPY).toContain('sign-in code');
    expect(HOME_SCREEN_STORAGE_COPY).not.toContain('paste the ticket');
  });

  it('uses Home Screen sign-in code copy instead of invite ticket wording', () => {
    const prompt = readFileSync(new URL('../components/InviteHomeScreenPrompt.tsx', import.meta.url), 'utf8');
    const invite = readFileSync(new URL('../pages/helperInvite.tsx', import.meta.url), 'utf8');
    const welcome = readFileSync(new URL('../pages/welcome.tsx', import.meta.url), 'utf8');
    expect(HOME_SCREEN_SIGN_IN_PROMPT_TITLE).toBe('Copy sign-in code for Home Screen');
    expect(HOME_SCREEN_SIGN_IN_COPY_BUTTON).toBe('Copy sign-in code');
    expect(HOME_SCREEN_SIGN_IN_CLAIM_TITLE).toBe('Have a Home Screen sign-in code?');
    expect(HOME_SCREEN_SIGN_IN_PASTE_BUTTON).toBe('Paste sign-in code');
    expect(HOME_SCREEN_JOINED_LEDE).toContain('signed in on Safari');
    expect(HOME_SCREEN_JOINED_LEDE).toContain('sign in with your email');
    expect(HOME_SCREEN_STORAGE_COPY).not.toContain('code below');
    expect(prompt).toContain('onAuthStateChange');
    expect(prompt).toContain('SIGNED_IN');
    expect(prompt).not.toContain('Home Screen ticket');
    expect(prompt).not.toContain('Paste the invite ticket');
    expect(invite).toContain('HOME_SCREEN_JOINED_LEDE');
    expect(invite).toContain('setHandoffEpoch');
    expect(invite).not.toContain('same access is available from the app icon');
    const signIn = readFileSync(new URL('../components/AccountSignIn.tsx', import.meta.url), 'utf8');
    expect(signIn).toContain('Sign in with email');
    expect(signIn).toContain('welcome-email-signin');
    expect(welcome).toContain('AccountSignIn');
    expect(welcome).toContain('standaloneHomeScreenStart');
  });
});
