import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  APP_PASSWORD_HANDOFF_COPY,
  APP_SESSION_HANDOFF_COPY,
  RESTORE_CODE_COPY,
  RESTORE_EMAIL_COPY,
  clearPendingRestore,
  isInstalledHomebookApp,
  readPendingRestore,
  rememberPendingRestore,
  shouldOfferAppHandoff,
} from './restoreAccount';

describe('restore the installed app after the email link', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    clearPendingRestore();
  });

  it('treats the home-screen app and the native wrapper as the installed app', () => {
    expect(isInstalledHomebookApp({ standalone: true, native: false })).toBe(true);
    expect(isInstalledHomebookApp({ standalone: false, native: true })).toBe(true);
    expect(isInstalledHomebookApp({ standalone: false, native: false })).toBe(false);
  });

  it('asks a phone browser to hand the restore back to the app', () => {
    expect(shouldOfferAppHandoff({ standalone: false, native: false, phone: true })).toBe(true);
    expect(shouldOfferAppHandoff({ standalone: true, native: false, phone: true })).toBe(false);
    expect(shouldOfferAppHandoff({ standalone: false, native: true, phone: true })).toBe(false);
    expect(shouldOfferAppHandoff({ standalone: false, native: false, phone: false })).toBe(false);
  });

  it('keeps the restore email on this device so the code can be entered in the app', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('sessionStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
    });
    rememberPendingRestore({ email: '  alex@example.com ', kind: 'recovery' });
    expect(readPendingRestore()).toEqual({ email: 'alex@example.com', kind: 'recovery' });
    clearPendingRestore();
    expect(readPendingRestore()).toBeNull();
  });

  it('tells people to finish the restore in the app, including the password handoff', () => {
    const welcome = readFileSync(new URL('../pages/welcome.tsx', import.meta.url), 'utf8');
    const reset = readFileSync(new URL('../pages/onboarding.tsx', import.meta.url), 'utf8');
    expect(welcome).toContain('RESTORE_EMAIL_COPY');
    expect(welcome).toContain('Paste restore ticket');
    expect(welcome).toContain('data-testid="restore-email-code"');
    expect(welcome).not.toContain('6-digit restore code');
    expect(reset).not.toContain('enter the 6-digit code');
    expect(reset).toContain('Paste restore ticket');
    expect(reset).toContain('APP_PASSWORD_HANDOFF_COPY');
    expect(reset).toContain('shouldOfferAppHandoff');
    expect(RESTORE_EMAIL_COPY).toContain('restore ticket');
    expect(RESTORE_EMAIL_COPY).toContain('Spam or Junk');
    expect(RESTORE_CODE_COPY).toContain('restore ticket');
    expect(APP_SESSION_HANDOFF_COPY).toContain('home screen');
    expect(APP_PASSWORD_HANDOFF_COPY).toContain('new password');
  });
});
