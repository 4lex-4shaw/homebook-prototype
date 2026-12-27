import { describe, expect, it } from 'vitest';
import { applyVisibleTo, previewNotesFor, suggestVisibleTo, visibleToFromItem } from './visibleTo';
import type { KbItem, Provider } from './types';

const maria = { id: 'sp-maria', name: 'Maria Alvarez', kind: 'cleaner', removedAt: undefined } as Provider;
const jordan = { id: 'sp-jordan', name: 'Jordan Hale', kind: 'dog_walker', removedAt: undefined } as Provider;

const laundry: KbItem = {
  id: 'kb-laundry',
  title: 'Laundry',
  body: 'Use the unscented detergent.',
  category: 'laundry',
  audienceMode: 'auto',
  audience: ['cleaner'],
  images: [],
  createdAt: '2026-01-01T00:00:00.000Z',
};

describe('visible to selector', () => {
  it('keeps an auto laundry note on trade tags so a cleaner added later still sees it', () => {
    const suggested = suggestVisibleTo(laundry, [maria, jordan]);
    expect(suggested.mode).toBe('everyone');
    expect(suggested.providerIds).toEqual(['all']);
    expect(suggested.audience).toContain('cleaner');
  });

  it('keeps an only-me note off every helper preview', () => {
    const privateNote = applyVisibleTo(laundry, { mode: 'only-me', providerIds: [], audience: [], audienceMode: 'override' });
    expect(visibleToFromItem(privateNote, [maria, jordan]).mode).toBe('only-me');
    expect(previewNotesFor([privateNote], maria)).toEqual([]);
    expect(previewNotesFor([privateNote], jordan)).toEqual([]);
  });
});
