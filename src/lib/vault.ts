import type { Visit } from './types';
import { blobLooksEncrypted, ciphertextHidesPlaintext, decryptJson, encryptJson, type EncryptedBlob } from './vaultCrypto';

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

export interface VaultSettings {
  visitWindowLock: boolean;
}

const DEMO_VAULT: VaultSecret[] = [
  { id: 'vault-door', kind: 'door', label: 'Street door', value: '1948#' },
  { id: 'vault-lockbox', kind: 'lockbox', label: 'Lockbox', value: '4421' },
  { id: 'vault-wifi', kind: 'wifi', label: 'Wi-Fi', value: 'ChenNest · marigold-22' },
  { id: 'vault-alarm', kind: 'alarm', label: 'Alarm', value: 'Ask Alex if the panel is armed' },
];

export const VAULT_STORE_KEY = 'homebook.vault.v2';
export const VAULT_SETTINGS_KEY = 'homebook.vault.settings.v1';

export function demoVault(): VaultSecret[] {
  return DEMO_VAULT.map((row) => ({ ...row }));
}

/** Helpers see vault codes from 30 minutes before a visit until 30 minutes after it ends. */
export function vaultWindowFor(visit: Pick<Visit, 'start' | 'end'>): VaultWindow {
  const start = new Date(visit.start).getTime() - 30 * 60_000;
  const end = new Date(visit.end).getTime() + 30 * 60_000;
  return { start: new Date(start).toISOString(), end: new Date(end).toISOString() };
}

export function homeVisitsForVault(
  visits: Pick<Visit, 'start' | 'end' | 'status' | 'spId' | 'clientId'>[],
  clientId?: string,
): Pick<Visit, 'start' | 'end' | 'status' | 'spId' | 'clientId'>[] {
  if (!clientId) return visits;
  return visits.filter((visit) => visit.clientId === clientId);
}

export function vaultVisibleAt(input: {
  role: 'owner' | 'helper';
  now?: number;
  visits: Pick<Visit, 'start' | 'end' | 'status' | 'spId' | 'clientId'>[];
  helperId?: string;
  clientId?: string;
  visitWindowLock?: boolean;
}): boolean {
  if (input.role === 'owner') return true;
  if (input.visitWindowLock === false) return true;
  const now = input.now ?? Date.now();
  const visits = homeVisitsForVault(input.visits, input.clientId);
  return visits.some((visit) => {
    if (visit.status === 'cancelled') return false;
    if (input.helperId && visit.spId !== input.helperId) return false;
    const window = vaultWindowFor(visit);
    return now >= Date.parse(window.start) && now <= Date.parse(window.end);
  });
}

export function vaultLockCopy(input: { role: 'owner' | 'helper'; open: boolean; visitWindowLock: boolean }): string {
  if (input.role === 'owner') {
    return input.visitWindowLock
      ? 'Helpers see codes from 30 minutes before a visit until 30 minutes after.'
      : 'Helpers can open the vault whenever they are signed in.';
  }
  if (input.open) return 'Codes are open for this visit. Unlock with your PIN to see them.';
  return 'Codes stay locked until 30 minutes before your visit.';
}

export function defaultVaultSettings(): VaultSettings {
  return { visitWindowLock: true };
}

export function readVaultSettings(storage: Pick<Storage, 'getItem'> = localStorage): VaultSettings {
  try {
    const parsed = JSON.parse(storage.getItem(VAULT_SETTINGS_KEY) ?? '') as VaultSettings;
    return { visitWindowLock: parsed?.visitWindowLock !== false };
  } catch {
    return defaultVaultSettings();
  }
}

export function writeVaultSettings(settings: VaultSettings, storage: Pick<Storage, 'setItem'> = localStorage): void {
  storage.setItem(VAULT_SETTINGS_KEY, JSON.stringify({ visitWindowLock: settings.visitWindowLock !== false }));
}

export interface StoredVault {
  blob: EncryptedBlob;
  pinSalt: string;
  credentialId?: string;
}

export function readStoredVault(storage: Pick<Storage, 'getItem'> = localStorage): StoredVault | null {
  try {
    const parsed = JSON.parse(storage.getItem(VAULT_STORE_KEY) ?? '') as StoredVault;
    if (!parsed || !blobLooksEncrypted(parsed.blob) || typeof parsed.pinSalt !== 'string') return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function persistEncryptedVault(
  secrets: VaultSecret[],
  pin: string,
  storage: Pick<Storage, 'getItem' | 'setItem'> = localStorage,
  credentialId?: string,
): Promise<StoredVault> {
  const blob = await encryptJson(secrets, pin);
  if (!ciphertextHidesPlaintext(blob, secrets.map((row) => row.value))) {
    throw new Error('Vault encryption failed.');
  }
  const stored: StoredVault = { blob, pinSalt: blob.salt, credentialId };
  storage.setItem(VAULT_STORE_KEY, JSON.stringify(stored));
  return stored;
}

export async function openEncryptedVault(pin: string, storage: Pick<Storage, 'getItem'> = localStorage): Promise<VaultSecret[]> {
  const stored = readStoredVault(storage);
  if (!stored) throw new Error('No vault on this phone yet.');
  return decryptJson<VaultSecret[]>(stored.blob, pin);
}

export function storageHasPlaintextSecrets(storage: Pick<Storage, 'getItem'>, secrets: string[]): boolean {
  const raw = storage.getItem(VAULT_STORE_KEY) ?? '';
  return secrets.some((secret) => secret && raw.includes(secret));
}

export async function ensureDemoVault(pin: string, storage: Pick<Storage, 'getItem' | 'setItem'> = localStorage): Promise<void> {
  if (readStoredVault(storage)) return;
  await persistEncryptedVault(demoVault(), pin, storage);
}
