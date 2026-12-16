import { afterEach, describe, expect, it, vi } from 'vitest';
import { META_KEY, readMeta, writeMeta } from './householdCache';
import { chunkRecords } from './household';
import {
  customerPhoneKnownOnLoad,
  homeCanPullPhone,
  phoneAfterPull,
  planHomePush,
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

describe('customer phone push', () => {
  it('pushes a home that holds only a phone', () => {
    const plan = planHomePush({
      hasLocalChanges: false,
      local: { phone: '  212-555-0184 ', profileUpdatedAt: '2026-06-02T00:00:00.000Z' },
      remote: { phone: null, updated_at: '2026-06-01T00:00:00.000Z' },
    });
    expect(plan).toEqual({ push: true, phone: '212-555-0184' });
    expect(chunkRecords([])).toEqual([[]]);
  });

  it('pushes an edited phone when the server still has the previous number', () => {
    const plan = planHomePush({
      hasLocalChanges: false,
      local: { phone: '917-555-0100', profileUpdatedAt: '2026-06-03T00:00:00.000Z' },
      remote: { phone: '212-555-0184', updated_at: '2026-06-02T00:00:00.000Z' },
    });
    expect(plan).toEqual({ push: true, phone: '917-555-0100' });
  });

  it('does not push again when the server already has this phone and nothing else changed', () => {
    const plan = planHomePush({
      hasLocalChanges: false,
      local: { phone: '212-555-0184', profileUpdatedAt: '2026-06-02T00:00:00.000Z' },
      remote: { phone: '212-555-0184', updated_at: '2026-06-02T00:00:00.000Z' },
    });
    expect(plan.push).toBe(false);
    expect(plan.phone).toBeUndefined();
  });

  it('does not push a blank phone over a saved server phone on a fresh device', () => {
    const plan = planHomePush({
      hasLocalChanges: false,
      local: { phone: '', profileUpdatedAt: '2026-07-01T00:00:00.000Z' },
      remote: { phone: '212-555-0184', updated_at: '2026-06-01T00:00:00.000Z' },
    });
    expect(plan).toEqual({ push: false });
  });

  it('does not push an invalid phone over a saved server phone', () => {
    const plan = planHomePush({
      hasLocalChanges: false,
      local: { phone: '555', profileUpdatedAt: '2026-07-01T00:00:00.000Z' },
      remote: { phone: '212-555-0184', updated_at: '2026-06-01T00:00:00.000Z' },
    });
    expect(plan).toEqual({ push: false });
  });

  it('leaves a saved server phone in place when other changes push with a blank number', () => {
    const plan = planHomePush({
      hasLocalChanges: true,
      local: { phone: '', profileUpdatedAt: '2026-07-01T00:00:00.000Z' },
      remote: { phone: '212-555-0184', updated_at: '2026-06-01T00:00:00.000Z' },
    });
    expect(plan.push).toBe(true);
    expect(plan.phone ?? '212-555-0184').toBe('212-555-0184');
  });

  it('omits an invalid phone when other changes push and the server has no number', () => {
    const plan = planHomePush({
      hasLocalChanges: true,
      local: { phone: '555', profileUpdatedAt: '2026-07-01T00:00:00.000Z' },
      remote: { phone: null, updated_at: '2026-06-01T00:00:00.000Z' },
    });
    expect(plan).toEqual({ push: true });
  });

  it('sends a saved phone along with a note', () => {
    const plan = planHomePush({
      hasLocalChanges: true,
      local: { phone: '212-555-0184', profileUpdatedAt: '2026-06-02T00:00:00.000Z' },
      remote: { phone: null, updated_at: '2026-06-01T00:00:00.000Z' },
    });
    expect(plan).toEqual({ push: true, phone: '212-555-0184' });
  });

  it('does not treat a missing server phone key as a blank number to overwrite', () => {
    const plan = planHomePush({
      hasLocalChanges: false,
      local: { phone: '', profileUpdatedAt: '2026-07-01T00:00:00.000Z' },
      remote: { updated_at: '2026-06-01T00:00:00.000Z' },
    });
    expect(plan).toEqual({ push: false });
  });
});
