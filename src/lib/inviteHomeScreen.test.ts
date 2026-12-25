import { describe, expect, it } from 'vitest';
import {
  HOME_SCREEN_APP_URL,
  HOME_SCREEN_PROVIDER_ANDROID_COPY,
  HOME_SCREEN_PROVIDER_IOS_COPY,
  HOME_SCREEN_STORAGE_COPY,
  inviteHomeScreenStorageCopy,
  shouldOfferInviteHomeScreenPrompt,
} from './inviteHomeScreen';
import { readFileSync } from 'node:fs';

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
    expect(HOME_SCREEN_STORAGE_COPY).toContain('paste the ticket');
  });

  it('keeps provider Home Screen copy free of ticket paste steps', () => {
    expect(inviteHomeScreenStorageCopy({ ios: true, ticket: false })).toBe(HOME_SCREEN_PROVIDER_IOS_COPY);
    expect(inviteHomeScreenStorageCopy({ ios: false, ticket: false })).toBe(HOME_SCREEN_PROVIDER_ANDROID_COPY);
    expect(HOME_SCREEN_PROVIDER_IOS_COPY.toLowerCase()).not.toContain('paste');
    expect(HOME_SCREEN_PROVIDER_IOS_COPY.toLowerCase()).not.toContain('ticket');
    expect(HOME_SCREEN_PROVIDER_ANDROID_COPY.toLowerCase()).not.toContain('paste');
    expect(HOME_SCREEN_PROVIDER_ANDROID_COPY.toLowerCase()).not.toContain('ticket');
    expect(inviteHomeScreenStorageCopy({ ios: true, ticket: true })).toContain('paste the ticket');
  });

  it('hides the Home Screen ticket on the provider packet and keeps it for co-owner join', () => {
    const invitePage = readFileSync(new URL('../pages/helperInvite.tsx', import.meta.url), 'utf8');
    const prompt = readFileSync(new URL('../components/InviteHomeScreenPrompt.tsx', import.meta.url), 'utf8');
    const welcome = readFileSync(new URL('../pages/welcome.tsx', import.meta.url), 'utf8');
    expect(invitePage).toContain('<InviteHomeScreenPrompt demo={demo} ticket={false} />');
    expect(invitePage).toContain('ticket={isCoOwnerInvite(invite)}');
    expect(prompt).toContain('ticket: offerTicket = true');
    expect(prompt).toContain('if (!offer || demo || !offerTicket) return;');
    expect(welcome).toContain('<InviteHomeScreenClaim />');
    expect(prompt).toContain('if (!isStandaloneApp()) return null;');
  });
});
