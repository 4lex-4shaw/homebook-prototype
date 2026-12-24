import { describe, expect, it } from 'vitest';
import { emptyHomeState } from '../data/load';
import { mergeHousehold, recordsFromState } from './household';
import { handoffBody, instructionsFor, shareAudience } from './homeNotes';
import type { KbItem, Provider } from './types';

const ada = { id: 'sp-ada', name: 'Ada', kind: 'cleaner' } as Provider;
const rio = { id: 'sp-rio', name: 'Rio', kind: 'dog_walker' } as Provider;

function note(patch: Partial<KbItem>): KbItem {
  return {
    id: 'kb-1',
    title: 'Door',
    body: 'Code is 1234',
    category: 'apartment_access',
    audienceMode: 'override',
    audience: ['cleaner'],
    images: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    ...patch,
  };
}

describe('instructions for a provider', () => {
  it('keeps kind tags until someone picks providers, then follows that pick', () => {
    const items = [
      note({ id: 'kind-only' }),
      note({ id: 'everyone', providerIds: ['all'], audience: ['cleaner'] }),
      note({ id: 'ada-only', providerIds: ['sp-ada'], audience: ['all'] }),
    ];
    expect(instructionsFor(items, ada).map((item) => item.id)).toEqual(['kind-only', 'everyone', 'ada-only']);
    expect(instructionsFor(items, rio).map((item) => item.id)).toEqual([]);
    const pets = note({ id: 'pets-all', category: 'pets', noteGroup: 'pets', audience: ['all'], providerIds: ['all'] });
    expect(instructionsFor([pets], ada).map((item) => item.id)).toEqual([]);
    expect(instructionsFor([pets], rio).map((item) => item.id)).toEqual(['pets-all']);
    const both = { ...rio, kinds: ['dog_walker', 'babysitter'] } as Provider;
    const family = note({ id: 'family-all', category: 'family', noteGroup: 'family', audience: ['babysitter'], providerIds: ['all'] });
    expect(instructionsFor([family], both).map((item) => item.id)).toEqual(['family-all']);
  });

  it('keeps an empty assignment with the owner and shows the chosen person, not a wording guess', () => {
    const secret = note({ id: 'private', providerIds: [], audience: ['all'], body: 'Door code is 4821' });
    expect(instructionsFor([secret], ada)).toEqual([]);
    expect(instructionsFor([secret], rio)).toEqual([]);
    const assigned = note({ id: 'cleaner-note', title: 'Swarm for cleaner only', providerIds: ['sp-ada'], audience: ['plumber'] });
    expect(shareAudience(assigned, [ada, rio])).toEqual(['cleaner']);
    expect(handoffBody(note({ category: 'apartment_access', body: 'Door code is 4821' }))).toBe('Door code is 4821');
  });

  it('syncs the assignment and leaves the photo on the phone', () => {
    const local = emptyHomeState();
    const item = note({
      title: 'Harness',
      body: 'Blue harness on the hook',
      category: 'pets',
      providerIds: ['sp-ada'],
      images: [{ id: 'img-1', src: 'data:image/jpeg;base64,local', caption: 'Lock' }],
      updatedAt: '2026-01-02T00:00:00.000Z',
    });
    local.items = [item];
    const sent = recordsFromState(local, [], item.updatedAt ?? '');
    const payload = sent.records.find((row) => row.id === item.id)?.payload as unknown as KbItem;
    expect(payload.providerIds).toEqual(['sp-ada']);
    expect(payload.images[0]?.src).toBe('');
    const phone = emptyHomeState();
    phone.items = [item];
    const merged = mergeHousehold(phone, [
      {
        kind: 'note',
        id: item.id,
        updated_at: '2026-03-01T00:00:00.000Z',
        deleted_at: null,
        payload: { ...payload, body: 'Blue harness by the stair', images: [{ id: 'img-1', src: '', caption: 'Lock' }] },
      },
    ]);
    expect(merged.items[0]?.body).toBe('Blue harness by the stair');
    expect(merged.items[0]?.providerIds).toEqual(['sp-ada']);
    expect(merged.items[0]?.images[0]?.src).toBe('data:image/jpeg;base64,local');
  });
});