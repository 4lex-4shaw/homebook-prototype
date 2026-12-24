import { describe, expect, it } from 'vitest';
import { HOME_SCREEN_APP_URL, HOME_SCREEN_STORAGE_COPY, shouldOfferInviteHomeScreenPrompt } from './inviteHomeScreen';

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
});
