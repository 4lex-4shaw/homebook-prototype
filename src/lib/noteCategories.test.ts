import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { noteAppliesTo } from './homeNotes';
import {
  NOTE_GROUPS,
  applyNoteCategory,
  noteGroupForCategory,
  noteGroupForItem,
  providerAllowedForNote,
  providerKinds,
} from './noteCategories';
import type { KbItem, Provider } from './types';

const cleaner = { id: 'sp-clean', name: 'Ada', kind: 'cleaner' } as Provider;
const walker = { id: 'sp-walk', name: 'Rio', kind: 'dog_walker' } as Provider;
const walkerSitter = { id: 'sp-both', name: 'Sam', kind: 'dog_walker', kinds: ['dog_walker', 'babysitter'] } as Provider;
const teacher = { id: 'sp-teach', name: 'Lena', kind: 'piano_teacher' } as Provider;
const nurse = { id: 'sp-nurse', name: 'Nia', kind: 'nurse' } as Provider;
const plumber = { id: 'sp-plumb', name: 'Rita', kind: 'plumber' } as Provider;

function note(patch: Partial<KbItem>): KbItem {
  return {
    id: 'kb-1',
    title: 'Note',
    body: 'Body',
    category: 'kitchen',
    audienceMode: 'auto',
    audience: ['cleaner', 'plumber', 'electrician', 'hvac', 'handyman'],
    providerIds: ['all'],
    images: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    ...patch,
  };
}

describe('note categories and provider gating', () => {
  it('keeps the first-layer categories, with Tasks last', () => {
    expect(NOTE_GROUPS.map((group) => group.label)).toEqual(['Rooms/Large Items', 'Family', 'Pets', 'Tasks']);
    expect(noteGroupForCategory('tasks')).toBe('tasks');
  });

  it('merges Rooms and Furniture/Items into Rooms/Large Items', () => {
    expect(noteGroupForCategory('kitchen')).toBe('rooms_large_items');
    expect(noteGroupForCategory('furniture')).toBe('rooms_large_items');
    expect(noteGroupForCategory('piano')).toBe('rooms_large_items');
    expect(noteGroupForItem({ category: 'laundry' })).toBe('rooms_large_items');
    expect(noteGroupForItem({ category: 'furniture', noteGroup: 'rooms_large_items' })).toBe('rooms_large_items');
    expect(noteGroupForCategory('pets')).toBe('pets');
    expect(noteGroupForCategory('family')).toBe('family');
  });

  it('gates notes by the first category layer', () => {
    const rooms = note({ category: 'kitchen', noteGroup: 'rooms_large_items' });
    const pets = note({
      category: 'pets',
      noteGroup: 'pets',
      audience: ['dog_walker', 'pet_sitter', 'babysitter'],
    });
    const family = note({
      category: 'family',
      noteGroup: 'family',
      audience: ['teacher', 'piano_teacher', 'music_teacher', 'tutor', 'language_tutor', 'babysitter', 'nurse'],
    });
    expect(noteAppliesTo(rooms, cleaner)).toBe(true);
    expect(noteAppliesTo(rooms, plumber)).toBe(true);
    expect(noteAppliesTo(rooms, walker)).toBe(false);
    expect(noteAppliesTo(pets, walker)).toBe(true);
    expect(noteAppliesTo(pets, cleaner)).toBe(false);
    expect(noteAppliesTo(family, teacher)).toBe(true);
    expect(noteAppliesTo(family, nurse)).toBe(true);
    expect(noteAppliesTo(family, walker)).toBe(false);
    const manager = { id: 'sp-manager', name: 'Gail', kind: 'house_manager' } as Provider;
    expect(noteAppliesTo(rooms, manager)).toBe(true);
    expect(noteAppliesTo(pets, manager)).toBe(true);
    expect(noteAppliesTo(family, manager)).toBe(true);
  });

  it('lets one provider keep more than one type and see notes for any of them', () => {
    expect(providerKinds(walkerSitter)).toEqual(['dog_walker', 'babysitter']);
    const pets = note({
      category: 'pets',
      noteGroup: 'pets',
      audience: ['dog_walker', 'pet_sitter', 'babysitter'],
    });
    const family = note({
      category: 'family',
      noteGroup: 'family',
      audience: ['teacher', 'tutor', 'babysitter', 'nurse'],
    });
    expect(providerAllowedForNote(walkerSitter, pets)).toBe(true);
    expect(providerAllowedForNote(walkerSitter, family)).toBe(true);
    expect(noteAppliesTo(pets, walkerSitter)).toBe(true);
    expect(noteAppliesTo(family, walkerSitter)).toBe(true);
    expect(noteAppliesTo(family, walker)).toBe(false);
  });

  it('stores an optional typed detail on the note', () => {
    const saved = applyNoteCategory(note({}), 'pets', '  Miso  ');
    expect(saved.noteGroup).toBe('pets');
    expect(saved.detail).toBe('Miso');
    expect(saved.category).toBe('pets');
    expect(applyNoteCategory(note({}), 'rooms_large_items', '').detail).toBeUndefined();
  });

  it('enforces the category gate in the provider pull migration', () => {
    const sql = readFileSync(new URL('../../supabase/migrations/20261224180000_note_category_provider_gating.sql', import.meta.url), 'utf8');
    expect(sql).toContain('household.kind_allowed_for_note_group');
    expect(sql).toContain('household.provider_kind_list');
    expect(sql).toContain("'dog_walker', 'pet_sitter', 'babysitter'");
    expect(sql).toContain("'cleaner', 'plumber', 'electrician', 'hvac', 'handyman'");
    expect(sql).toContain('unnest(v_kinds)');
    expect(sql).toContain('Apply after merge. Do not run this from the coding agent against production.');
    const managerSql = readFileSync(new URL('../../supabase/migrations/20261228010000_narrow_house_manager_note_visibility.sql', import.meta.url), 'utf8');
    expect(managerSql).toContain("p_kind, '') = 'house_manager'");
    expect(managerSql).toContain('household.note_visible_to_provider');
    expect(managerSql).toContain('household.house_manager_audience_matches');
    expect(managerSql).not.toContain("when coalesce(p_kind, '') = 'house_manager'\n      then true");
  });
});
