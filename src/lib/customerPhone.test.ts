import { afterEach, describe, expect, it, vi } from 'vitest';
import { META_KEY, readMeta, writeMeta } from './householdCache';
import {
  customerPhoneKnownOnLoad,
  homeCanPullPhone,
  phoneAfterPull,
  savedCustomerPhone,
  showCustomerPhonePrompt,
} from './customerPhone';

const memory = new Map<string, string>();

function installStorage() {
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => {
      memory.set(key, value);
    },
    removeItem: (key: string) => {
      memory.delete(key);
    },
  });
}

afterEach(() => {
  memory.clear();
  vi.unstubAllGlobals();
});

const metaBase = {
  key: 'abc',
  homeId: 'home-1',
  name: 'Riverside',
  address: '1 Oak',
  profileUpdatedAt: '2026-06-01T00:00:00.000Z',
  tombstones: [],
};

describe('customer phone prompt', () => {
  it('shows the prompt when no phone is saved', () => {
    expect(savedCustomerPhone('')).toBe(false);
    expect(savedCustomerPhone('555')).toBe(false);
    expect(showCustomerPhonePrompt({ phone: '', known: true })).toBe(true);
    expect(showCustomerPhonePrompt({ phone: '555', known: true })).toBe(true);
  });

  it('hides the prompt when a phone is saved', () => {
    expect(savedCustomerPhone('  917-555-0100 ')).toBe(true);
    expect(showCustomerPhonePrompt({ phone: '917-555-0100', known: true })).toBe(false);
    expect(showCustomerPhonePrompt({ phone: '917-555-0100', known: false })).toBe(false);
  });

  it('hides the prompt after reload when the saved phone is still on this device', () => {
    installStorage();
    writeMeta({ ...metaBase, phone: '917-555-0100' });
    const meta = readMeta();
    expect(meta?.phone).toBe('917-555-0100');
    const known = customerPhoneKnownOnLoad({
      phone: meta?.phone,
      mode: 'home',
      canPull: homeCanPullPhone(meta),
    });
    expect(showCustomerPhonePrompt({ phone: meta?.phone, known })).toBe(false);
  });

  it('stays hidden until the first pull settles when this device has no phone yet', () => {
    installStorage();
    memory.set(META_KEY, JSON.stringify({ ...metaBase }));
    const meta = readMeta();
    expect(meta?.phone).toBe('');
    const known = customerPhoneKnownOnLoad({
      phone: meta?.phone,
      mode: 'home',
      canPull: homeCanPullPhone(meta),
    });
    expect(known).toBe(false);
    expect(showCustomerPhonePrompt({ phone: '', known })).toBe(false);
    expect(showCustomerPhonePrompt({ phone: '', known: true })).toBe(true);
  });

  it('hides the prompt once a newer pulled phone arrives', () => {
    const adopted = phoneAfterPull(
      { phone: '', profileUpdatedAt: '2026-01-01T00:00:00.000Z' },
      { phone: '212-555-0199', updated_at: '2026-06-01T00:00:00.000Z' },
    );
    expect(adopted.useRemoteProfile).toBe(true);
    expect(showCustomerPhonePrompt({ phone: adopted.phone, known: true })).toBe(false);
  });

  it('keeps a phone saved during a pull when the local profile is newer', () => {
    const adopted = phoneAfterPull(
      { phone: '917-555-0100', profileUpdatedAt: '2026-06-02T00:00:00.000Z' },
      { phone: null, updated_at: '2026-06-01T00:00:00.000Z' },
    );
    expect(adopted.useRemoteProfile).toBe(false);
    expect(adopted.phone).toBe('917-555-0100');
    expect(showCustomerPhonePrompt({ phone: adopted.phone, known: true })).toBe(false);
  });

  it('fills an empty local phone from the backup when the local timestamp is ahead', () => {
    const adopted = phoneAfterPull(
      { phone: '', profileUpdatedAt: '2026-07-01T00:00:00.000Z' },
      { phone: '917-555-0100', updated_at: '2026-06-01T00:00:00.000Z' },
    );
    expect(adopted.useRemoteProfile).toBe(false);
    expect(adopted.phone).toBe('917-555-0100');
    expect(showCustomerPhonePrompt({ phone: adopted.phone, known: true })).toBe(false);
  });
});
