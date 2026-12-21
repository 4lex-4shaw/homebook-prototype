import type { Visit } from './types';

export type VaultKind = 'door' | 'lockbox' | 'wifi' | 'alarm';

export interface VaultSecret {
  id: string;
  kind: VaultKind;
  label: string;
  value: string;
}

export interface VaultWindow {
  start: string;
  end: string;
}

const DEMO_VAULT: VaultSecret[] = [
  { id: 'vault-door', kind: 'door', label: 'Street door', value: '1948#' },
  { id: 'vault-lockbox', kind: 'lockbox', label: 'Lockbox', value: '4421' },
  { id: 'vault-wifi', kind: 'wifi', label: 'Wi-Fi', value: 'ChenNest · marigold-22' },
  { id: 'vault-alarm', kind: 'alarm', label: 'Alarm', value: 'Ask Alex if the panel is armed' },
];

export function demoVault(): VaultSecret[] {
  return DEMO_VAULT.map((row) => ({ ...row }));
}

/** Helpers see vault codes from 30 minutes before a visit until 30 minutes after it ends. */
export function vaultWindowFor(visit: Pick<Visit, 'start' | 'end'>): VaultWindow {
  const start = new Date(visit.start).getTime() - 30 * 60_000;
  const end = new Date(visit.end).getTime() + 30 * 60_000;
  return { start: new Date(start).toISOString(), end: new Date(end).toISOString() };
}

export function vaultVisibleAt(input: {
  role: 'owner' | 'helper';
  now?: number;
  visits: Pick<Visit, 'start' | 'end' | 'status' | 'spId'>[];
  helperId?: string;
}): boolean {
  if (input.role === 'owner') return true;
  const now = input.now ?? Date.now();
  return input.visits.some((visit) => {
    if (visit.status === 'cancelled') return false;
    if (input.helperId && visit.spId !== input.helperId) return false;
    const window = vaultWindowFor(visit);
    return now >= Date.parse(window.start) && now <= Date.parse(window.end);
  });
}
