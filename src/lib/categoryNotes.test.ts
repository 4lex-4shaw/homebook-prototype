import { describe, expect, it } from 'vitest';
import { emptyHomeState } from '../data/load';
import { applyProviderView, convergeHousehold, mergeHousehold, recordsFromState, type RemoteRecord } from './household';
import { instructionsFor, noteAppliesTo, noteBelongsToMember, noteBelongsToRoom, noteForFutureProviders, notesForMember, notesForRoom, tagNoteScope } from './homeNotes';
import { isUserHomeNote } from './myHome';
import { normalizeHomeState } from './homeStateGuard';
import { NOTE_GROUPS, applyNoteCategory, type NoteGroupId } from './noteCategories';
import { roomRecordId, roomRecordPayload } from './myHome';
import type { KbItem, Provider, State } from './types';
import { classify } from './classify';

const NOW = '2026-12-27T20:55:42.755Z';

const ownerish = emptyHomeState();

function provider(id: string, name: string, kind: Provider['kind'], kinds?: Provider['kind'][]): Provider {
  return {
    id,
    name,
    kind,
    kinds,
    service: kind,
    bio: '',
    rate: 0,
    durationMin: 60,
    venmo: '',
    zelle: '',
    phone: '',
    active: true,
    bookable: true,
    color: '#165B33',
    slotTemplates: [],
  };
}

function categoryNote(group: NoteGroupId, patch: Partial<KbItem> = {}): KbItem {
  const base = applyNoteCategory({
    id: `kb-${group}`,
    title: `${group} note`,
    body: `Body for ${group}`,
    category: 'rooms_large_items',
    audienceMode: 'auto',
    audience: ['all'],
    providerIds: ['all'],
    images: [],
    createdAt: NOW,
    updatedAt: NOW,
  }, group, patch.detail ?? '');
  const classified = classify(base.category, `${base.title}\n${base.body}`);
  return noteForFutureProviders({
    ...base,
    ...patch,
    audience: classified.audience,
    audienceMode: 'auto',
    providerIds: patch.providerIds ?? ['all'],
  });
}

function pack(state: State): RemoteRecord[] {
  return recordsFromState(state, [], NOW).records;
}

describe('category notes persist and surface across personas', () => {
  it.each(NOTE_GROUPS.map((group) => group.id))('saves a %s note without a room through recordsFromState and mergeHousehold', (group) => {
    const local = emptyHomeState();
    const item = categoryNote(group, { id: `kb-${group}-noroom`, title: `Watch ${group}`, detail: group === 'family' ? 'Aidan' : undefined });
    local.items = [item];
    const packed = pack(local);
    const row = packed.find((record) => record.id === item.id);
    expect(row?.kind).toBe('note');
    expect(row?.payload.category).toBe(group === 'rooms_large_items' ? 'rooms_large_items' : group);
    expect(row?.payload.noteGroup).toBe(group);
    expect(row?.payload.providerIds).toEqual(['all']);
    expect(row?.payload.roomId ?? null).toBeNull();

    const restored = mergeHousehold(emptyHomeState(), packed);
    expect(restored.items.map((note) => note.id)).toContain(item.id);
    expect(restored.items.find((note) => note.id === item.id)?.title).toBe(`Watch ${group}`);
    expect(restored.items.find((note) => note.id === item.id)?.noteGroup).toBe(group);
  });

  it('keeps a family note after a remote pull that also returns rooms and household members', () => {
    const family = categoryNote('family', {
      id: 'kb-xl4k5iph7',
      title: 'Watch out',
      body: 'My son is a gremlin. Watch out.',
      detail: 'Aidan',
    });
    const local = emptyHomeState();
    local.items = [family];
    const remote: RemoteRecord[] = [
      ...pack(local),
      {
        kind: 'note',
        id: roomRecordId('kitchen'),
        updated_at: NOW,
        deleted_at: null,
        payload: roomRecordPayload({
          id: 'kitchen',
          label: 'Kitchen',
          category: 'kitchen',
          photo: '',
          blurb: 'Espresso',
          hotspots: [],
        }),
      },
      {
        kind: 'note',
        id: 'mem-aidan',
        updated_at: NOW,
        deleted_at: null,
        payload: {
          id: 'mem-aidan',
          kind: 'child',
          name: 'Aidan',
          detail: 'School pickup',
          recordType: 'household_member',
          title: 'Aidan',
          body: 'School pickup',
          category: 'general',
          audience: ['all'],
          images: [],
        },
      },
    ];
    const converged = convergeHousehold(local, remote, [], '2026-12-27T20:00:00.000Z');
    expect(converged.items.map((item) => item.id)).toEqual(['kb-xl4k5iph7']);
    expect(converged.items[0]?.title).toBe('Watch out');
    expect(converged.rooms?.some((room) => room.id === 'kitchen')).toBe(true);
    expect(converged.items.some((item) => item.id === 'room-kitchen' || item.id === 'mem-aidan')).toBe(false);
  });

  it('lets owners, matching providers, house managers, and a future provider see the family note', () => {
    const family = categoryNote('family', {
      id: 'kb-family-future',
      title: 'Watch out',
      body: 'My son is a gremlin. Watch out.',
      detail: 'Aidan',
    });
    const rooms = categoryNote('rooms_large_items', { id: 'kb-rooms', title: 'Kitchen towels', detail: 'Kitchen' });
    const pets = categoryNote('pets', { id: 'kb-pets', title: 'Harness', detail: 'Miso' });
    const piano = provider('sp-katye', 'Katye', 'piano_teacher');
    const cleaner = provider('sp-remy', 'Remy', 'cleaner');
    const walker = provider('sp-jordan', 'Jordan', 'dog_walker');
    const manager = provider('sp-gail', 'Gail', 'house_manager', ['house_manager', 'babysitter', 'pet_sitter']);
    const futurePiano = provider('sp-future-piano', 'Future Lena', 'piano_teacher');
    const futureCleaner = provider('sp-future-clean', 'Future Remy', 'cleaner');

    expect(noteAppliesTo(family, piano)).toBe(true);
    expect(noteAppliesTo(family, manager)).toBe(true);
    expect(noteAppliesTo(family, futurePiano)).toBe(true);
    expect(noteAppliesTo(family, cleaner)).toBe(false);
    expect(noteAppliesTo(family, walker)).toBe(false);
    expect(noteAppliesTo(family, futureCleaner)).toBe(false);
    expect(noteAppliesTo(rooms, cleaner)).toBe(true);
    expect(noteAppliesTo(rooms, futureCleaner)).toBe(true);
    expect(noteAppliesTo(pets, walker)).toBe(true);
    expect(noteAppliesTo({ ...family, providerIds: [] }, piano)).toBe(false);
    expect(noteAppliesTo({ ...family, providerIds: [] }, manager)).toBe(false);

    const local = emptyHomeState();
    local.items = [family, rooms, pets];
    local.providers = [piano, cleaner, walker, manager];
    const remote = pack(local);

    const pianoView = applyProviderView({ ...ownerish, persona: 'provider', activeSpId: piano.id, providers: [piano] }, remote, piano);
    expect(pianoView.items.map((item) => item.id)).toEqual(['kb-family-future']);

    const cleanerView = applyProviderView({ ...ownerish, persona: 'provider', activeSpId: cleaner.id, providers: [cleaner] }, remote, cleaner);
    expect(cleanerView.items.map((item) => item.id)).toEqual(['kb-rooms']);

    const futureView = applyProviderView({ ...ownerish, persona: 'provider', activeSpId: futurePiano.id, providers: [futurePiano] }, remote, futurePiano);
    expect(futureView.items.map((item) => item.id)).toEqual(['kb-family-future']);

    const managerView = applyProviderView({ ...ownerish, persona: 'provider', activeSpId: manager.id, providers: [manager] }, remote, manager);
    expect(managerView.items.map((item) => item.id).sort()).toEqual(['kb-family-future', 'kb-pets', 'kb-rooms']);

    const ownerReload = mergeHousehold(emptyHomeState(), remote);
    expect(ownerReload.items.map((item) => item.id).sort()).toEqual(['kb-family-future', 'kb-pets', 'kb-rooms']);
    expect(instructionsFor(ownerReload.items, futurePiano).map((item) => item.id)).toEqual(['kb-family-future']);
  });

  it('does not pin an auto note to providers who existed at creation time', () => {
    const pinned = noteForFutureProviders({
      ...categoryNote('family'),
      providerIds: ['sp-katye'],
      audienceMode: 'auto',
    });
    expect(pinned.providerIds).toEqual(['all']);
    const named = noteForFutureProviders({
      ...categoryNote('family'),
      providerIds: ['sp-katye'],
      audienceMode: 'override',
    });
    expect(named.providerIds).toEqual(['sp-katye']);
  });

  it('shows a rooms note on the matching room even when the saved category is rooms_large_items', () => {
    const note = categoryNote('rooms_large_items', { id: 'kb-kitchen-note', detail: 'Kitchen', roomId: 'kitchen' });
    expect(note.category).toBe('rooms_large_items');
    expect(noteBelongsToRoom(note, { id: 'kitchen', label: 'Kitchen' })).toBe(true);
    expect(noteBelongsToRoom(note, { id: 'laundry', label: 'Laundry' })).toBe(false);
  });

  it('keeps system records and untagged notes off a Master bedroom page', () => {
    const bedroom = { id: 'master-bedroom', label: 'Master bedroom' };
    const tagged = tagNoteScope(categoryNote('rooms_large_items', {
      id: 'kb-bedroom',
      title: 'Blackout shades',
      detail: 'Master bedroom',
    }), [bedroom], []);
    expect(tagged.roomId).toBe('master-bedroom');
    expect(noteBelongsToRoom(tagged, bedroom)).toBe(true);
    expect(noteBelongsToRoom(categoryNote('rooms_large_items', { id: 'kb-kitchen-only', detail: 'Kitchen' }), bedroom)).toBe(false);
    expect(isUserHomeNote({ id: 'owner-profile', recordType: 'owner_profile' })).toBe(false);
    expect(isUserHomeNote({ id: 'notify-prefs' })).toBe(false);
    expect(isUserHomeNote({ id: 'referrals' })).toBe(false);
    expect(isUserHomeNote({ id: 'mem-1798129099936' })).toBe(false);

    const polluted = normalizeHomeState({
      ...emptyHomeState(),
      items: [
        tagged,
        { id: 'owner-profile', title: 'Profile', body: '', category: 'general', audienceMode: 'auto', audience: ['all'], images: [], createdAt: NOW },
        { id: 'notify-prefs', title: 'Notifications', body: '', category: 'general', audienceMode: 'auto', audience: ['all'], images: [], createdAt: NOW },
        { id: 'referrals', title: 'Referrals', body: '', category: 'general', audienceMode: 'auto', audience: ['all'], images: [], createdAt: NOW },
        { id: 'mem-1798129099936', title: 'Freddy', body: '8.5', category: 'general', audienceMode: 'auto', audience: ['all'], images: [], createdAt: NOW },
      ],
    });
    expect(polluted.items.map((item) => item.id)).toEqual(['kb-bedroom']);

    const remote: RemoteRecord[] = [
      ...pack({ ...emptyHomeState(), items: [tagged] }),
      { kind: 'note', id: 'owner-profile', updated_at: NOW, deleted_at: null, payload: { id: 'owner-profile', recordType: 'owner_profile', title: 'Profile', body: '', category: 'general', audience: ['all'], images: [] } },
      { kind: 'note', id: 'notify-prefs', updated_at: NOW, deleted_at: null, payload: { id: 'notify-prefs', recordType: 'notify_prefs', title: 'Notifications', body: '', category: 'general', audience: ['all'], images: [] } },
      { kind: 'note', id: 'referrals', updated_at: NOW, deleted_at: null, payload: { id: 'referrals', recordType: 'referrals', title: 'Referrals', body: 'HOMEBOOK', category: 'general', audience: ['all'], images: [] } },
      { kind: 'note', id: 'mem-freddy', updated_at: NOW, deleted_at: null, payload: { id: 'mem-freddy', recordType: 'household_member', title: 'Freddy', name: 'Freddy', kind: 'pet', detail: '8.5', body: '8.5', category: 'general', audience: ['all'], images: [] } },
      { kind: 'note', id: roomRecordId('master-bedroom'), updated_at: NOW, deleted_at: null, payload: roomRecordPayload({ id: 'master-bedroom', label: 'Master bedroom', category: 'general', photo: '', blurb: '', hotspots: [] }) },
    ];
    const converged = convergeHousehold(emptyHomeState(), remote, [], '2026-12-27T20:00:00.000Z');
    expect(converged.items.map((item) => item.title)).toEqual(['Blackout shades']);
    expect(converged.rooms?.some((room) => room.id === 'master-bedroom')).toBe(true);
    expect(converged.householdMembers?.some((member) => member.id === 'mem-freddy')).toBe(true);
  });

  it('shows a family note only on the tagged member', () => {
    const aidan = { id: 'mem-aidan', name: 'Aidan' };
    const freddy = { id: 'mem-freddy', name: 'Freddy' };
    const note = tagNoteScope(categoryNote('family', { id: 'kb-aidan', title: 'Watch out', detail: 'Aidan' }), [], [aidan, freddy]);
    expect(note.memberId).toBe('mem-aidan');
    expect(noteBelongsToMember(note, aidan)).toBe(true);
    expect(noteBelongsToMember(note, freddy)).toBe(false);
    const packed = pack({ ...emptyHomeState(), items: [note] });
    expect(packed.find((row) => row.id === note.id)?.payload.memberId).toBe('mem-aidan');
    expect(mergeHousehold(emptyHomeState(), packed).items[0]?.memberId).toBe('mem-aidan');
  });

  it('counts only real notes tagged to a room or member for owners and providers', () => {
    const bedroom = { id: 'master-bedroom', label: 'Master bedroom' };
    const freddy = { id: 'mem-freddy', name: 'Freddy' };
    const bedroomNote = tagNoteScope(categoryNote('rooms_large_items', { id: 'kb-bedroom', title: 'Shades', detail: 'Master bedroom' }), [bedroom], [freddy]);
    const freddyNote = tagNoteScope(categoryNote('pets', { id: 'kb-freddy', title: 'Walk', detail: 'Freddy' }), [bedroom], [freddy]);
    const leaked = [
      bedroomNote,
      freddyNote,
      { id: 'owner-profile', title: 'Profile', body: '', category: 'general', audienceMode: 'auto', audience: ['all'], images: [], createdAt: NOW } as KbItem,
      { id: 'mem-freddy', title: 'Freddy', body: '8.5', category: 'general', audienceMode: 'auto', audience: ['all'], images: [], createdAt: NOW } as KbItem,
    ];
    expect(notesForRoom(leaked, bedroom).map((item) => item.id)).toEqual(['kb-bedroom']);
    expect(notesForMember(leaked, freddy).map((item) => item.id)).toEqual(['kb-freddy']);
    const cleaner = provider('sp-remy', 'Remy', 'cleaner');
    const walker = provider('sp-jordan', 'Jordan', 'dog_walker');
    expect(notesForRoom(leaked, bedroom).filter((item) => noteAppliesTo(item, cleaner))).toHaveLength(1);
    expect(notesForMember(leaked, freddy).filter((item) => noteAppliesTo(item, cleaner))).toHaveLength(0);
    expect(notesForMember(leaked, freddy).filter((item) => noteAppliesTo(item, walker))).toHaveLength(1);
  });

  it('keeps notes isolated to the home that stored them', () => {
    const fulton = emptyHomeState();
    fulton.items = [categoryNote('family', { id: 'kb-fulton', title: 'Fulton family' })];
    const chelsea = emptyHomeState();
    chelsea.items = [categoryNote('pets', { id: 'kb-chelsea', title: 'Chelsea pets' })];
    const fultonReload = mergeHousehold(emptyHomeState(), pack(fulton));
    const chelseaReload = mergeHousehold(emptyHomeState(), pack(chelsea));
    expect(fultonReload.items.map((item) => item.id)).toEqual(['kb-fulton']);
    expect(chelseaReload.items.map((item) => item.id)).toEqual(['kb-chelsea']);
  });
});
