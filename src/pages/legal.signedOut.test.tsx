/** @vitest-environment jsdom */
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it } from 'vitest';
import { PrivacyPage, TermsPage } from './legal';

afterEach(() => {
  cleanup();
});

describe('public legal pages while signed out', () => {
  it('renders the Privacy Policy without a session', () => {
    render(
      <MemoryRouter initialEntries={['/privacy']}>
        <PrivacyPage />
      </MemoryRouter>,
    );
    expect(screen.getByRole('heading', { name: 'Privacy Policy' })).toBeTruthy();
    expect(screen.getByTestId('privacy-page').textContent).toContain('January 1, 2027');
    expect(screen.getByTestId('privacy-page').textContent).toContain('Supabase stores the passkey public key, credential id, name, and usage dates');
    expect(screen.getByTestId('privacy-page').textContent).toContain('biometric data never leave the device');
    expect(screen.getByTestId('privacy-page').textContent).toContain('Pingram');
    expect(screen.getByTestId('privacy-page').textContent).toContain('Supabase');
    expect(screen.getByTestId('privacy-page').textContent).toContain('Google Gmail');
    expect(screen.getByTestId('privacy-page').textContent).toContain('OpenStreetMap');
    expect(screen.getByTestId('privacy-page').textContent).not.toContain('Twilio');
    expect(screen.getByTestId('privacy-page').textContent).not.toContain('OpenAI');
    expect(screen.getByTestId('privacy-page').textContent).toContain(
      'Mobile numbers and SMS opt-in consent are not sold or shared with third parties or affiliates for marketing or promotional purposes.',
    );
    expect(screen.getByTestId('privacy-page').textContent).toContain('alex.forshaw@gmail.com');
  });

  it('renders the Terms of Service without a session', () => {
    render(
      <MemoryRouter initialEntries={['/terms']}>
        <TermsPage />
      </MemoryRouter>,
    );
    expect(screen.getByRole('heading', { name: 'Terms of Service' })).toBeTruthy();
    expect(screen.getByTestId('terms-page').textContent).toContain('Homebook');
    expect(screen.getByTestId('terms-page').textContent).toContain('one-time sign-in codes');
    expect(screen.getByTestId('terms-page').textContent).toContain('own WhatsApp or Messages app');
    expect(screen.getByTestId('terms-page').textContent).toContain('STOP');
    expect(screen.getByTestId('terms-page').textContent).toContain('HELP');
    expect(screen.getByTestId('terms-page').textContent).toContain('Carriers are not liable for delayed or undelivered messages.');
    expect(screen.getByTestId('terms-page').textContent).toContain('New York');
  });
});
