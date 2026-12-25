import { parsePostalAddress, requiredPostalAddressError } from './address';

export type OnboardingStep = 'welcome' | 'code' | 'home' | 'today';

export interface OnboardingState {
  step: OnboardingStep;
  channel: 'email' | 'phone';
  contact: string;
  signedIn: boolean;
  homeReady: boolean;
}

export const DEMO_LINK_LABEL = 'Explore Interactive Demo (Alex\'s Chelsea Apt)';

export function contactKind(value: string): 'email' | 'phone' | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.includes('@')) return /^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/.test(trimmed) ? 'email' : null;
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length >= 7 && digits.length <= 15) return 'phone';
  return null;
}

export function otpProblem(code: string): string | null {
  const digits = code.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(digits)) return 'Enter the 6-digit code.';
  return null;
}

export function nextOnboardingStep(state: OnboardingState): OnboardingStep {
  if (state.homeReady) return 'today';
  if (state.signedIn) return 'home';
  if (state.step === 'code' && state.contact.trim()) return 'code';
  return 'welcome';
}

export function homeNameFromAddress(address: string): string {
  const line = address.replace(/\s+/g, ' ').trim();
  if (!line) return 'My home';
  const street = line.split(',')[0]?.trim() || line;
  return street.slice(0, 80);
}

export function oneStepHomeProblem(address: string): string | null {
  const line = address.replace(/\s+/g, ' ').trim();
  if (!line) return 'Add address line 1.';
  return requiredPostalAddressError(parsePostalAddress(line));
}
