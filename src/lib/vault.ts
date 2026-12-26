import { blobLooksEncrypted, ciphertextHidesPlaintext, decryptJson, encryptJson, type EncryptedBlob } from './vaultCrypto';

export type VaultKind = 'door' | 'lockbox' | 'wifi' | 'alarm';

export interface VaultSecret {
  id: string;
  kind: VaultKind;
  label: string;
  value: string;
}

const DEMO_VAULT: VaultSecret[] = [
  { id: 'vault-door', kind: 'door', label: 'Street door', value: '1948#' },
  { id: 'vault-lockbox', kind: 'lockbox', label: 'Lockbox', value: '4421' },
  { id: 'vault-wifi', kind: 'wifi', label: 'Wi-Fi', value: 'ChenNest · marigold-22' },
  { id: 'vault-alarm', kind: 'alarm', label: 'Alarm', value: 'Ask Alex if the panel is armed' },
];

export const VAULT_STORE_KEY = 'homebook.vault.v2';
/** Legacy visit-window auto-lock preference. Cleared on load so old values cannot hide codes. */
export const VAULT_SETTINGS_KEY = 'homebook.vault.settings.v1';

export function demoVault(): VaultSecret[] {
  return DEMO_VAULT.map((row) => ({ ...row }));
}

export function clearLegacyVaultLockSettings(
  storage: Pick<Storage, 'removeItem'> = localStorage,
): void {
  try {
    storage.removeItem(VAULT_SETTINGS_KEY);
  } catch {
    /* Ignore storage access errors from private mode or quota issues. */
  }
}

export interface StoredVault {
  blob: EncryptedBlob;
  pinSalt: string;
  credentialId?: string;
}

// TODO(NATIVE_APP_MIGRATION): LOCAL_CACHE_OPTIMIZATION — Vault secrets are cached in localStorage (encrypted for demo). Native app should keep secrets in the platform keystore and server vault.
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
