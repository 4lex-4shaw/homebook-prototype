import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadHomeState } from '../lib/householdCache';
import type { KbItem, Provider } from '../lib/types';
import { HOME_STORAGE_KEY, STORAGE_KEY, freshState, loadState } from './load';

const memory = new Map<string, string>();

const storage = {
  getItem: (key: string) => memory.get(key) ?? null,
  setItem: (key: string, value: string) => {
    memory.set(key, value);
  },
  removeItem: (key: string) => {
    memory.delete(key);
  },
  clear: () => {
    memory.clear();
  },
  key: (index: number) => [...memory.keys()][index] ?? null,
  get length() {
    return memory.size;
  },
};

afterEach(() => {
  memory.clear();
  vi.unstubAllGlobals();
});

describe('demo venmo cache', () => {
  it('seeds Jordan at alex-forshaw-1 and leaves Zelle and the other handles', () => {
    const state = freshState();
    const jordan = state.providers.find((provider) => provider.id === 'sp-jordan');
    expect(jordan?.venmo).toBe('alex-forshaw-1');
    expect(jordan?.zelle).toBe('917-555-0142');
    expect(state.providers.find((provider) => provider.id === 'sp-maria')?.venmo).toBe('maria-cleans');
    expect(state.providers.find((provider) => provider.id === 'sp-sam')?.venmo).toBe('samwalksnyc');
    expect(state.providers.find((provider) => provider.id === 'sp-lena')?.venmo).toBe('lenapiano');
  });

  it('replaces a cached demo Venmo handle and keeps the rest of the demo', () => {
    const cached = freshState();
    const jordan = cached.providers.find((provider) => provider.id === 'sp-jordan');
    if (!jordan) throw new Error('missing Jordan');
    jordan.venmo = 'retired-handle';
    cached.providers.push({ ...jordan, id: 'sp-added', name: 'Added Person', venmo: 'added-handle' });
    cached.items = [...cached.items, extraNote()];
    memory.set(STORAGE_KEY, JSON.stringify(cached));
    vi.stubGlobal('localStorage', storage);

    const loaded = loadState();
    expect(loaded.providers.find((provider) => provider.id === 'sp-jordan')?.venmo).toBe('alex-forshaw-1');
    expect(loaded.providers.find((provider) => provider.id === 'sp-jordan')?.zelle).toBe('917-555-0142');
    expect(loaded.providers.find((provider) => provider.id === 'sp-maria')?.venmo).toBe('maria-cleans');
    expect(loaded.providers.find((provider) => provider.id === 'sp-added')?.venmo).toBe('added-handle');
    expect(loaded.items.some((item) => item.id === 'kb-extra')).toBe(true);
  });

  it('leaves a real home Venmo handle alone', () => {
    const home = freshState();
    home.providers = [homeProvider()];
    memory.set(HOME_STORAGE_KEY, JSON.stringify(home));
    vi.stubGlobal('localStorage', storage);

    const loaded = loadHomeState();
    expect(loaded.providers[0]?.venmo).toBe('keep-me');
    expect(loaded.providers[0]?.zelle).toBe('home@email.test');
  });
});

function extraNote(): KbItem {
  return {
    id: 'kb-extra',
    title: 'Extra',
    body: 'Keep this note',
    category: 'general',
    audienceMode: 'auto',
    audience: ['all'],
    images: [],
    createdAt: '2026-01-01T00:00:00.000Z',
  };
}

function homeProvider(): Provider {
  return {
    id: 'sp-jordan',
    name: 'Jordan Hale',
    kind: 'dog_walker',
    service: 'Dog walking',
    bio: '',
    rate: 28,
    durationMin: 30,
    venmo: 'keep-me',
    zelle: 'home@email.test',
    phone: '',
    active: true,
    bookable: true,
    color: '#b85a2a',
    slotTemplates: [],
  };
}
