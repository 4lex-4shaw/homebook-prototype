import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { PasswordField, flipPasswordVisible, passwordEntry, passwordToggleState, type PasswordPurpose } from './PasswordField';

function fieldHtml(purpose: PasswordPurpose, value = 'S3cret-phrase') {
  return renderToStaticMarkup(createElement(PasswordField, {
    label: purpose === 'sign-in' ? 'Password' : 'New password',
    value,
    onChange: () => undefined,
    required: true,
    ...passwordEntry(purpose),
  }));
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    if (!entry.name.endsWith('.tsx') || entry.name.endsWith('.test.tsx')) return [];
    return [path];
  });
}

describe('password visibility', () => {
  it('shows setup and create-account passwords and hides sign-in passwords', () => {
    expect(passwordEntry('sign-in')).toEqual({ revealed: false, autoComplete: 'current-password' });
    expect(passwordEntry('create')).toEqual({ revealed: true, autoComplete: 'new-password' });
    expect(passwordEntry('setup')).toEqual({ revealed: true, autoComplete: 'new-password' });
  });

  it('labels the toggle for the next visibility and flips it', () => {
    expect(passwordToggleState(false)).toEqual({ type: 'password', label: 'Show password', pressed: false });
    expect(passwordToggleState(true)).toEqual({ type: 'text', label: 'Hide password', pressed: true });
    expect(flipPasswordVisible(false)).toBe(true);
    expect(flipPasswordVisible(true)).toBe(false);
    expect(passwordToggleState(flipPasswordVisible(false)).type).toBe('text');
  });

  it('renders a sign-in field hidden, with a show button', () => {
    const html = fieldHtml('sign-in');
    expect(html).toContain('type="password"');
    expect(html).toMatch(/autocomplete="current-password"|autoComplete="current-password"/);
    expect(html).toContain('name="current-password"');
    expect(html).toContain('aria-label="Show password"');
    expect(html).toContain('aria-pressed="false"');
    expect(html).toContain('type="button"');
    expect(html).toContain('>Show<');
    expect(html).toContain('value="S3cret-phrase"');
    expect(html).not.toContain('>S3cret-phrase<');
    const id = html.match(/id="([^"]+)"/)?.[1];
    expect(html).toContain(`for="${id}"`);
    expect(html).toContain(`aria-controls="${id}"`);
  });

  it('renders setup and create-account fields as readable text, with a hide button', () => {
    for (const purpose of ['create', 'setup'] as const) {
      const html = fieldHtml(purpose);
      expect(html, purpose).toContain('type="text"');
      expect(html, purpose).not.toContain('type="password"');
      expect(html, purpose).toMatch(/autocomplete="new-password"|autoComplete="new-password"/);
      expect(html, purpose).toContain('name="new-password"');
      expect(html, purpose).toContain('aria-label="Hide password"');
      expect(html, purpose).toContain('aria-pressed="true"');
      expect(html, purpose).toContain('>Hide<');
      expect(html, purpose).toContain('required');
    }
  });

  it('gives the toggle a 44px touch target on phones', () => {
    const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
    expect(css).toMatch(/@media \(max-width: 800px\) \{\s*\.password-toggle \{\s*min-width: 44px;\s*min-height: 44px;/);
  });

  it('does not log or store the password in the field', () => {
    const source = readFileSync(new URL('./PasswordField.tsx', import.meta.url), 'utf8');
    expect(source).toContain('setVisible(flipPasswordVisible)');
    expect(source).not.toMatch(/console\./);
    expect(source).not.toMatch(/localStorage|sessionStorage|indexedDB/);
  });

  it('keeps password inputs on the shared field instead of a raw password box', () => {
    const src = fileURLToPath(new URL('../', import.meta.url));
    const offenders = sourceFiles(src).filter((path) => {
      const text = readFileSync(path, 'utf8');
      return /type=["']password["']|type=\{["']password["']\}/.test(text);
    });
    expect(offenders).toEqual([]);
  });

  it('wires each account screen to the matching visibility', () => {
    const onboarding = readFileSync(new URL('../pages/onboarding.tsx', import.meta.url), 'utf8');
    const welcome = readFileSync(new URL('../pages/welcome.tsx', import.meta.url), 'utf8');
    const thread = readFileSync(new URL('./PasswordField.tsx', import.meta.url), 'utf8');
    const review = readFileSync(new URL('../pages/review.tsx', import.meta.url), 'utf8');
    const providerForm = readFileSync(new URL('../pages/providerForm.tsx', import.meta.url), 'utf8');
    const confirm = readFileSync(new URL('../pages/confirmYes.tsx', import.meta.url), 'utf8');

    expect(welcome.split("passwordEntry('sign-in')").length - 1).toBe(1);
    expect(onboarding.split("passwordEntry('setup')").length - 1).toBe(2);
    expect(welcome).toContain('Use a password');
    expect(welcome).toContain('Send code');
    expect(thread).toContain('passwordEntry');
    expect(review).toContain("passwordEntry('sign-in')");
    expect(providerForm).not.toContain('PasswordField');
    expect(confirm).not.toContain('PasswordField');
    expect(onboarding).not.toContain('data-testid="recovery-code"');
    expect(welcome).not.toContain('Copy recovery link');
  });
});
