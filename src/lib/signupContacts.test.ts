import { describe, expect, it } from 'vitest';
import {
  prefillSignupContacts,
  signupContactsProblem,
  signupContactsReady,
  signupEmailProblem,
} from './signupContacts';
import { signupPhoneProblem } from './signupPhone';

describe('signup requires both email and phone', () => {
  it('blocks a missing or invalid email', () => {
    expect(signupEmailProblem('')).toBe('Add your email address.');
    expect(signupEmailProblem('9175550100')).toBe('That email doesn’t look right.');
    expect(signupEmailProblem('alex@example.com')).toBeNull();
    expect(signupEmailProblem('anapforshaw@gmail.c')).toBe('That email doesn’t look right.');
  });

  it('blocks a missing or invalid phone', () => {
    expect(signupPhoneProblem('')).toBe('Add your phone number.');
    expect(signupPhoneProblem('555')).toBe('That phone number looks short. Use at least 10 digits.');
    expect(signupPhoneProblem('50830829')).toBe('That phone number looks short. Use at least 10 digits.');
    expect(signupPhoneProblem('9174992203')).toBeNull();
  });

  it('requires both contacts before signup can continue', () => {
    expect(signupContactsProblem({ email: '', phone: '9174992203' })).toBe('Add your email address.');
    expect(signupContactsProblem({ email: 'alex@example.com', phone: '' })).toBe('Add your phone number.');
    expect(signupContactsProblem({ email: 'bad', phone: '9174992203' })).toBe('That email doesn’t look right.');
    expect(signupContactsProblem({ email: 'alex@example.com', phone: '12' })).toBe('That phone number looks short. Use at least 10 digits.');
    expect(signupContactsProblem({ email: 'anapforshaw@gmail.c', phone: '5083082958' })).toBe('That email doesn’t look right.');
    expect(signupContactsProblem({ email: 'alex@example.com', phone: '50830829' })).toBe('That phone number looks short. Use at least 10 digits.');
    expect(signupContactsProblem({ email: 'alex@example.com', phone: '9174992203' })).toBeNull();
    expect(signupContactsReady({ email: 'alex@example.com', phone: '9174992203' })).toBe(true);
  });

  it('prefills the invite contact and still leaves the missing field empty', () => {
    expect(prefillSignupContacts('maria@cleanpro.co')).toEqual({ email: 'maria@cleanpro.co', phone: '' });
    expect(prefillSignupContacts('+15550109999')).toEqual({ email: '', phone: '+15550109999' });
    expect(prefillSignupContacts('qr-abc123')).toEqual({ email: '', phone: '' });
  });
});
