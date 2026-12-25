import { describe, expect, it } from 'vitest';
import { emptyHomeState } from '../data/load';
import { normalizeHomeState } from './homeStateGuard';
import { uniqueNotes } from './homeNotes';
import { splitPacket } from './packet';
import type { KbItem } from './types';

describe('normalizeHomeState', () => {
  it('fills missing arrays and note fields so a partial cache cannot crash render', () => {
    const next = normalizeHomeState({
      version: 1,
      persona: 'customer',
      items: [{ id: 'n1' } as KbItem],
      providers: [{ id: 'sp-1' } as never],
    });
    expect(next.items[0]?.title).toBe('');
    expect(next.items[0]?.body).toBe('');
    expect(next.items[0]?.images).toEqual([]);
    expect(next.items[0]?.audience).toEqual([]);
    expect(next.providers[0]?.name).toBe('');
    expect(next.providers[0]?.slotTemplates).toEqual([]);
    expect(next.visits).toEqual([]);
    expect(next.messages).toEqual([]);
  });

  it('lets packet helpers read notes that arrived without title, body, images, or audience', () => {
    const items = normalizeHomeState({ items: [{ id: 'broken' } as KbItem] }).items;
    expect(() => uniqueNotes(items, true)).not.toThrow();
    expect(() => splitPacket(items, 'cleaner')).not.toThrow();
  });

  it('keeps a complete empty home unchanged in the fields the owner screen reads', () => {
    const empty = emptyHomeState();
    const next = normalizeHomeState(empty);
    expect(next.items).toEqual([]);
    expect(next.providers).toEqual([]);
    expect(next.persona).toBe('customer');
  });
});
