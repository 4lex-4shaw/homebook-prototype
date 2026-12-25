import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { emergencyReadyOffline, ensureEmergencyCache, readEmergencyCache } from './emergency';
import { hotspotCallout, hotspotProblem, placeHotspot } from './hotspots';
import { helperSeesVault, roleSeesVault } from './permissions';
import { helperLanguageFor, translateLocal, TRANSLATE_CACHE_KEY } from './translate';
import {
  clearLegacyVaultLockSettings,
  demoVault,
  persistEncryptedVault,
  openEncryptedVault,
  storageHasPlaintextSecrets,
  VAULT_SETTINGS_KEY,
  VAULT_STORE_KEY,
} from './vault';
import { ciphertextHidesPlaintext, DEMO_VAULT_PIN, encryptJson, pinProblem } from './vaultCrypto';
import { clipDurationProblem } from './videoClip';
import { parseWifiSecret, wifiQrPayload } from './wifiQr';

const memory = () => {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  };
};

describe('vault encryption and unlock', () => {
  it('rejects a short PIN and round-trips AES-GCM secrets', async () => {
    expect(pinProblem('12')).toBe('Use a 4 to 6 digit PIN.');
    expect(pinProblem('1948')).toBeNull();
    const blob = await encryptJson(demoVault(), DEMO_VAULT_PIN);
    expect(ciphertextHidesPlaintext(blob, ['1948#', 'marigold-22', '4421'])).toBe(true);
    const storage = memory();
    await persistEncryptedVault(demoVault(), DEMO_VAULT_PIN, storage);
    expect(storageHasPlaintextSecrets(storage, ['1948#', 'marigold-22', '4421'])).toBe(false);
    expect(storage.getItem(VAULT_STORE_KEY)).not.toContain('1948#');
    const opened = await openEncryptedVault(DEMO_VAULT_PIN, storage);
    expect(opened.find((row) => row.kind === 'wifi')?.value).toContain('marigold-22');
    await expect(openEncryptedVault('0000', storage)).rejects.toThrow();
  });

  it('builds a scannable Wi-Fi QR payload', () => {
    const network = parseWifiSecret('ChenNest · marigold-22');
    expect(network).toEqual({ ssid: 'ChenNest', password: 'marigold-22', security: 'WPA' });
    expect(wifiQrPayload(network)).toBe('WIFI:T:WPA;S:ChenNest;P:marigold-22;;');
  });
});

describe('vault access without auto-lock', () => {
  it('lets a signed-in helper see vault codes without a visit-window timer', () => {
    expect(helperSeesVault()).toBe(true);
    expect(roleSeesVault('co_owner')).toBe(true);
    expect(roleSeesVault('helper')).toBe(true);
    expect(roleSeesVault('owner')).toBe(true);
  });

  it('clears a leftover visit-window auto-lock preference', () => {
    const removed: string[] = [];
    clearLegacyVaultLockSettings({
      removeItem: (key: string) => {
        removed.push(key);
      },
    });
    expect(removed).toEqual([VAULT_SETTINGS_KEY]);
  });
});

describe('photo hotspot editor and viewer data', () => {
  it('drops numbered pins and builds a callout', () => {
    const pins = placeHotspot([], { x: 48.2, y: 41.8 }, { label: 'Espresso', note: 'Dry cloth only.' }, 'pin-1');
    expect(pins[0]).toMatchObject({ n: 1, x: 48.2, y: 41.8, label: 'Espresso' });
    expect(hotspotCallout(pins[0])).toEqual({ title: '1. Espresso', body: 'Dry cloth only.' });
    expect(hotspotProblem({ x: 120, y: 10, label: 'X' })).toBe('Keep the pin on the photo.');
    const next = placeHotspot(pins, { x: 70, y: 58 }, { label: 'Wand', note: 'Wipe dry.' }, 'pin-2');
    expect(next[1]?.n).toBe(2);
  });
});

describe('offline emergency cache', () => {
  it('writes the shutoff sheet so it can render without a network', () => {
    const storage = memory();
    expect(readEmergencyCache(storage, false)).toEqual([]);
    const rows = ensureEmergencyCache(true, storage);
    expect(rows.some((row) => row.kind === 'water')).toBe(true);
    expect(rows.some((row) => row.kind === 'gas')).toBe(true);
    expect(emergencyReadyOffline(storage, false)).toBe(true);
    expect(readEmergencyCache(storage, false)[0]?.title).toBeTruthy();
  });
});

describe('translation caching and fallback', () => {
  it('translates demo Spanish, caches it, and falls back to the original', () => {
    const storage = memory();
    const first = translateLocal({ text: 'Kitchen', from: 'en', to: 'es' }, storage);
    expect(first.translated).toBe('Cocina');
    expect(first.fallback).toBe(false);
    const second = translateLocal({ text: 'Kitchen', from: 'en', to: 'es' }, storage);
    expect(second.cached).toBe(true);
    expect(storage.getItem(TRANSLATE_CACHE_KEY)).toContain('Cocina');
    const miss = translateLocal({ text: 'A sentence with no demo row', from: 'en', to: 'es' }, storage);
    expect(miss.translated).toBe('A sentence with no demo row');
    expect(miss.fallback).toBe(true);
    expect(helperLanguageFor('sp-maria')).toBe('es');
    expect(translateLocal({ text: 'Kitchen', from: 'en', to: 'en' }, storage).translated).toBe('Kitchen');
  });
});

describe('clip length and permission boundaries', () => {
  it('caps clips at 15 seconds', () => {
    expect(clipDurationProblem(15)).toBeNull();
    expect(clipDurationProblem(15.2)).toBe('Clips can be 15 seconds.');
    expect(clipDurationProblem(0)).toBe('Could not read that clip.');
  });
});

describe('phase 3 migration', () => {
  const sql = readFileSync(new URL('../../supabase/migrations/20261221180000_phase3_vault_rooms_emergency_translate.sql', import.meta.url), 'utf8');

  it('adds hotspots, clips, shutoffs, translation cache, and visit-window vault pull', () => {
    expect(sql).toContain('household.photo_hotspots');
    expect(sql).toContain('household.room_clips');
    expect(sql).toContain('duration_sec <= 15');
    expect(sql).toContain('household.emergency_shutoffs');
    expect(sql).toContain('household.translation_cache');
    expect(sql).toContain('visit_window_lock');
    expect(sql).toContain('helper_in_visit_window');
    expect(sql).toContain('enable row level security');
    expect(sql).toContain('caller_is_home_admin');
    expect(sql).not.toContain('service_role');
  });
});
