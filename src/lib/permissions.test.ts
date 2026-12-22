import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { helperSeesNote, helperSeesPay, helperSeesVault } from './permissions';
import type { KbItem, Provider, Visit } from './types';

const maria = { id: 'sp-maria', name: 'Maria', kind: 'cleaner' } as Provider;
const jordan = { id: 'sp-jordan', name: 'Jordan', kind: 'dog_walker' } as Provider;

const privateNote: KbItem = {
  id: 'kb-private',
  title: 'Owner only',
  body: 'Spare cards are in the desk.',
  category: 'general',
  audienceMode: 'override',
  audience: [],
  providerIds: [],
  images: [],
  createdAt: '2026-01-01T00:00:00.000Z',
};

const visit: Visit = {
  id: 'visit-1',
  spId: 'sp-maria',
  clientId: 'self',
  start: '2026-12-21T14:00:00.000Z',
  end: '2026-12-21T16:00:00.000Z',
  status: 'scheduled',
  paymentStatus: 'unpaid',
  amount: 80,
};

describe('helper permission boundaries', () => {
  it('hides private owner notes from helpers', () => {
    expect(helperSeesNote(privateNote, maria)).toBe(false);
    expect(helperSeesNote({ ...privateNote, providerIds: ['all'], audience: ['all'] }, maria)).toBe(true);
  });

  it('hides another helper’s pay', () => {
    expect(helperSeesPay('sp-maria', visit)).toBe(true);
    expect(helperSeesPay('sp-jordan', visit)).toBe(false);
    expect(jordan.id).toBe('sp-jordan');
  });

  it('hides vault codes outside the visit window', () => {
    expect(helperSeesVault({ helperId: 'sp-maria', visits: [visit], now: Date.parse('2026-12-21T10:00:00.000Z') })).toBe(false);
    expect(helperSeesVault({ helperId: 'sp-maria', visits: [visit], now: Date.parse('2026-12-21T14:10:00.000Z') })).toBe(true);
    expect(helperSeesVault({ helperId: 'sp-jordan', visits: [visit], now: Date.parse('2026-12-21T14:10:00.000Z') })).toBe(false);
  });
});

describe('home media storage policies', () => {
  const sql = readFileSync(new URL('../../supabase/migrations/20261222013000_home_media_storage_rls.sql', import.meta.url), 'utf8');

  it('lets home members read media and guards non-UUID folders', () => {
    expect(sql).toContain('homebook_media_member_select');
    expect(sql).toContain('homebook_media_member_insert');
    expect(sql).toContain('homebook_media_member_update');
    expect(sql).toContain('homebook_media_member_delete');
    expect(sql).toContain("m.role in ('customer', 'co_owner', 'provider')");
    expect(sql).toContain('home_id_from_storage_path');
    expect(sql).toContain('^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$');
    expect(sql).toContain('drop policy if exists homebook_media_member_select');
    expect(sql).toContain('homebook-vault');
  });
});

describe('phase 1 vault migration', () => {
  const sql = readFileSync(new URL('../../supabase/migrations/20261221010000_unified_visits_storage_vault.sql', import.meta.url), 'utf8');

  it('creates private buckets and a visit-window vault pull', () => {
    expect(sql).toContain('homebook-media');
    expect(sql).toContain('homebook-vault');
    expect(sql).toContain('household.vault_secrets');
    expect(sql).toContain('helper_in_visit_window');
    expect(sql).toContain("interval '30 minutes'");
    expect(sql).toContain('enable row level security');
    const pull = sql.slice(sql.indexOf('function public.provider_pull'));
    expect(pull).toContain("r.payload - 'notes' - 'rate' - 'venmo' - 'zelle' - 'bio'");
    expect(pull).toContain('note_visible_to_provider');
    expect(pull).not.toContain('scrub_device_note');
  });
});
