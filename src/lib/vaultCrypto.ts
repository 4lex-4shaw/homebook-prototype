const encoder = new TextEncoder();
const decoder = new TextDecoder();

export const VAULT_KDF_ITERATIONS = 120_000;
export const DEMO_VAULT_PIN = '1948';

export interface EncryptedBlob {
  v: 1;
  salt: string;
  iv: string;
  data: string;
}

function bytesToB64(bytes: ArrayBuffer | Uint8Array): string {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let binary = '';
  for (const byte of view) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function b64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

function toBuf(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

export function pinProblem(pin: string): string | null {
  if (!/^\d{4,6}$/.test(pin)) return 'Use a 4 to 6 digit PIN.';
  return null;
}

export function randomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return bytes;
}

async function importPinKey(pin: string): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', toBuf(encoder.encode(pin)), 'PBKDF2', false, ['deriveKey']);
}

export async function deriveVaultKey(pin: string, salt: Uint8Array): Promise<CryptoKey> {
  const material = await importPinKey(pin);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: toBuf(salt), iterations: VAULT_KDF_ITERATIONS, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function encryptJson(value: unknown, pin: string): Promise<EncryptedBlob> {
  const problem = pinProblem(pin);
  if (problem) throw new Error(problem);
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const key = await deriveVaultKey(pin, salt);
  const encoded = encoder.encode(JSON.stringify(value));
  const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: toBuf(iv) }, key, toBuf(encoded));
  return { v: 1, salt: bytesToB64(salt), iv: bytesToB64(iv), data: bytesToB64(cipher) };
}

export async function decryptJson<T>(blob: EncryptedBlob, pin: string): Promise<T> {
  const key = await deriveVaultKey(pin, b64ToBytes(blob.salt));
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: toBuf(b64ToBytes(blob.iv)) },
    key,
    toBuf(b64ToBytes(blob.data)),
  );
  return JSON.parse(decoder.decode(plain)) as T;
}

export function blobLooksEncrypted(value: unknown): value is EncryptedBlob {
  if (!value || typeof value !== 'object') return false;
  const row = value as EncryptedBlob;
  return row.v === 1 && typeof row.salt === 'string' && typeof row.iv === 'string' && typeof row.data === 'string';
}

export function ciphertextHidesPlaintext(blob: EncryptedBlob, secrets: string[]): boolean {
  const packed = JSON.stringify(blob);
  return secrets.every((secret) => secret.length === 0 || !packed.includes(secret));
}

export async function hashPin(pin: string, saltB64?: string): Promise<{ salt: string; hash: string }> {
  const salt = saltB64 ? b64ToBytes(saltB64) : randomBytes(16);
  const key = await deriveVaultKey(pin, salt);
  const raw = await crypto.subtle.exportKey('raw', key).catch(() => null);
  if (raw) return { salt: bytesToB64(salt), hash: bytesToB64(raw) };
  const probe = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: toBuf(new Uint8Array(12)) }, key, toBuf(encoder.encode('homebook-pin')));
  return { salt: bytesToB64(salt), hash: bytesToB64(probe) };
}

export function webAuthnAvailable(): boolean {
  return typeof window !== 'undefined' && Boolean(window.PublicKeyCredential) && Boolean(navigator.credentials);
}

export async function registerVaultPasskey(userName: string): Promise<string | null> {
  if (!webAuthnAvailable()) return null;
  try {
    const cred = await navigator.credentials.create({
      publicKey: {
        challenge: toBuf(randomBytes(32)),
        rp: { name: 'Homebook' },
        user: { id: toBuf(randomBytes(16)), name: userName, displayName: userName },
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
        authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'preferred' },
        timeout: 60_000,
      },
    });
    if (!cred || cred.type !== 'public-key') return null;
    return bytesToB64((cred as PublicKeyCredential).rawId);
  } catch {
    return null;
  }
}

export async function unlockWithPasskey(credentialId: string): Promise<boolean> {
  if (!webAuthnAvailable() || !credentialId) return false;
  try {
    const cred = await navigator.credentials.get({
      publicKey: {
        challenge: toBuf(randomBytes(32)),
        allowCredentials: [{ type: 'public-key', id: toBuf(b64ToBytes(credentialId)) }],
        userVerification: 'required',
        timeout: 60_000,
      },
    });
    return Boolean(cred);
  } catch {
    return false;
  }
}
