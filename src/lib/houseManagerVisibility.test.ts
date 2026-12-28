import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { emptyHomeState } from '../data/load';
import { applyProviderView, recordsFromState, type RemoteRecord } from './household';
import { instructionsFor, noteAppliesTo, noteForFutureProviders } from './homeNotes';
import { HOUSE_MANAGER_DOMAIN_KINDS, houseManagerAudienceMatches, providerKinds } from './noteCategories';
import type { Audience, KbItem, Provider, SpKind } from './types';

const NOW = '2026-12-28T00:00:00.000Z';

function provider(id: string, name: string, kind: SpKind, kinds?: SpKind[]): Provider {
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

function note(patch: Partial<KbItem>): KbItem {
  return {
    id: 'kb-1',
    title: 'Note',
    body: 'Body',
    category: 'kitchen',
    noteGroup: 'rooms_large_items',
    audienceMode: 'auto',
    audience: ['cleaner', 'plumber', 'electrician', 'hvac', 'handyman'],
    providerIds: ['all'],
    images: [],
    createdAt: NOW,
    ...patch,
  };
}

const manager = provider('sp-gail', 'Gail', 'house_manager');
const futureManager = provider('sp-future-manager', 'Future Gail', 'house_manager');
const cleaner = provider('sp-clean', 'Ada', 'cleaner');
const piano = provider('sp-piano', 'Lena', 'piano_teacher');
const tutor = provider('sp-tutor', 'Tess', 'tutor');

const cleaning = note({ id: 'kb-clean', title: 'Kitchen wipe', audience: ['cleaner'] });
const roomsAll = note({
  id: 'kb-rooms',
  title: 'Kitchen towels',
  audience: ['cleaner', 'plumber', 'electrician', 'hvac', 'handyman'],
});
const errand = note({ id: 'kb-errand', title: 'Pharmacy pickup', audience: ['house_manager'] });
const family = note({
  id: 'kb-family',
  title: 'School pickup',
  category: 'family',
  noteGroup: 'family',
  audience: ['teacher', 'piano_teacher', 'music_teacher', 'tutor', 'language_tutor', 'babysitter', 'nurse'],
});
const pets = note({
  id: 'kb-pets',
  title: 'Harness',
  category: 'pets',
  noteGroup: 'pets',
  audience: ['dog_walker', 'pet_sitter', 'babysitter'],
});
const pianoOnly = note({
  id: 'kb-piano',
  title: 'Scales',
  category: 'family',
  noteGroup: 'family',
  audience: ['piano_teacher'],
  audienceMode: 'override',
});
const tutorOnly = note({
  id: 'kb-tutor',
  title: 'Homework',
  category: 'family',
  noteGroup: 'family',
  audience: ['tutor', 'language_tutor'],
  audienceMode: 'override',
});
const plumberOnly = note({
  id: 'kb-plumb',
  title: 'Leak',
  audience: ['plumber'],
  audienceMode: 'override',
});
const assignedCleaner = note({
  id: 'kb-ada',
  title: 'Ada only',
  audience: ['cleaner'],
  audienceMode: 'override',
  providerIds: ['sp-clean'],
});
const assignedManager = note({
  id: 'kb-gail',
  title: 'Gail only piano',
  category: 'family',
  noteGroup: 'family',
  audience: ['piano_teacher'],
  audienceMode: 'override',
  providerIds: ['sp-gail'],
});
const ownerOnly = note({
  id: 'kb-secret',
  title: 'Owner only',
  providerIds: [],
  audience: [],
  audienceMode: 'override',
});

function sqlKindAllowed(kind: string, group: string): boolean {
  if (kind === 'house_manager') return group === 'rooms_large_items' || group === 'family' || group === 'pets';
  if (group === 'pets') return ['dog_walker', 'pet_sitter', 'babysitter'].includes(kind);
  if (group === 'family') return ['teacher', 'piano_teacher', 'music_teacher', 'tutor', 'language_tutor', 'babysitter', 'nurse'].includes(kind);
  return ['cleaner', 'plumber', 'electrician', 'hvac', 'handyman'].includes(kind);
}

function sqlGroup(payload: KbItem): string {
  if (payload.noteGroup === 'rooms_large_items' || payload.noteGroup === 'family' || payload.noteGroup === 'pets') return payload.noteGroup;
  if (payload.category === 'pets') return 'pets';
  if (payload.category === 'family') return 'family';
  return 'rooms_large_items';
}

function sqlAudienceMatches(payload: KbItem): boolean {
  const audience = payload.audience ?? [];
  if (!audience.length) return sqlKindAllowed('house_manager', sqlGroup(payload));
  if (audience.includes('all')) return true;
  return HOUSE_MANAGER_DOMAIN_KINDS.some((kind) => audience.includes(kind));
}

function sqlNoteVisible(payload: KbItem, sp: string, kind: string): boolean {
  const ids = payload.providerIds;
  if (Array.isArray(ids) && ids.length === 0) return false;
  const named = Array.isArray(ids) && ids.some((id) => id && id !== 'all');
  if (named) {
    if (!ids.includes(sp)) return false;
    return kind === 'house_manager' || sqlKindAllowed(kind, sqlGroup(payload));
  }
  if (kind === 'house_manager') return sqlAudienceMatches(payload);
  if (!sqlKindAllowed(kind, sqlGroup(payload))) return false;
  const audience = payload.audience ?? [];
  return audience.includes('all') || audience.includes(kind as Audience);
}

function sqlVisibleToProvider(payload: KbItem, helper: Provider): boolean {
  return providerKinds(helper).some((kind) => sqlNoteVisible(payload, helper.id, kind));
}

describe('house manager note visibility', () => {
  it('shows cleaning, errands, family, and pets notes shared with all', () => {
    for (const item of [cleaning, roomsAll, errand, family, pets]) {
      expect(noteAppliesTo(item, manager)).toBe(true);
      expect(noteAppliesTo(noteForFutureProviders(item), futureManager)).toBe(true);
    }
  });

  it('hides specialist-only notes unless they are assigned to the house manager', () => {
    expect(noteAppliesTo(pianoOnly, manager)).toBe(false);
    expect(noteAppliesTo(tutorOnly, manager)).toBe(false);
    expect(noteAppliesTo(plumberOnly, manager)).toBe(false);
    expect(noteAppliesTo(pianoOnly, piano)).toBe(true);
    expect(noteAppliesTo(tutorOnly, tutor)).toBe(true);
    expect(noteAppliesTo(noteForFutureProviders(pianoOnly), futureManager)).toBe(false);
    expect(noteAppliesTo(assignedManager, manager)).toBe(true);
    expect(noteAppliesTo(assignedManager, futureManager)).toBe(false);
  });

  it('does not bypass a named assignment to another provider', () => {
    expect(noteAppliesTo(assignedCleaner, cleaner)).toBe(true);
    expect(noteAppliesTo(assignedCleaner, manager)).toBe(false);
    expect(noteAppliesTo(assignedCleaner, futureManager)).toBe(false);
  });

  it('keeps owner-only notes hidden from house managers and every other provider', () => {
    expect(noteAppliesTo(ownerOnly, manager)).toBe(false);
    expect(noteAppliesTo(ownerOnly, futureManager)).toBe(false);
    expect(noteAppliesTo(ownerOnly, cleaner)).toBe(false);
    expect(noteAppliesTo(ownerOnly, piano)).toBe(false);
  });

  it('filters provider pull, homepage packets, and future house managers the same way', () => {
    const items = [cleaning, family, pets, pianoOnly, assignedCleaner, assignedManager, ownerOnly];
    const local = emptyHomeState();
    local.items = items;
    local.providers = [manager, cleaner, piano];
    const remote: RemoteRecord[] = recordsFromState(local, [], NOW).records;
    const managerView = applyProviderView({ ...emptyHomeState(), persona: 'provider', activeSpId: manager.id, providers: [manager] }, remote, manager);
    expect(managerView.items.map((item) => item.id).sort()).toEqual(['kb-clean', 'kb-family', 'kb-gail', 'kb-pets']);
    expect(instructionsFor(items, manager).map((item) => item.id).sort()).toEqual(['kb-clean', 'kb-family', 'kb-gail', 'kb-pets']);
    expect(instructionsFor(items, futureManager).map((item) => item.id).sort()).toEqual(['kb-clean', 'kb-family', 'kb-pets']);
  });

  it('matches client visibility to the narrowed SQL migration', () => {
    const sql = readFileSync(new URL('../../supabase/migrations/20261228010000_narrow_house_manager_note_visibility.sql', import.meta.url), 'utf8');
    expect(sql).toContain("set search_path = ''");
    expect(sql).not.toContain('auth.users');
    expect(sql).toContain('revoke all on function household.note_visible_to_provider(jsonb, text, text) from public, anon, authenticated');
    expect(sql).toContain('revoke all on function household.house_manager_audience_matches(jsonb) from public, anon, authenticated');
    expect(sql).toContain("? 'cleaner'");
    expect(sql).toContain("? 'house_manager'");
    expect(sql).toContain("(p_payload -> 'providerIds') ? p_sp");
    expect(sql).not.toMatch(/house_manager'\s+then true/);

    const cases = [cleaning, roomsAll, errand, family, pets, pianoOnly, tutorOnly, plumberOnly, assignedCleaner, assignedManager, ownerOnly];
    for (const item of cases) {
      for (const helper of [manager, futureManager, cleaner, piano, tutor]) {
        expect(sqlVisibleToProvider(item, helper)).toBe(noteAppliesTo(item, helper));
      }
    }
    expect(houseManagerAudienceMatches(['piano_teacher'])).toBe(false);
    expect(houseManagerAudienceMatches(['cleaner'])).toBe(true);
    expect(houseManagerAudienceMatches(['all'])).toBe(true);
  });
});
