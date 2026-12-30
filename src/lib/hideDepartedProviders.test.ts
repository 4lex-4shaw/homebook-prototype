import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { isDepartedProvider, isListedProvider, providerIdForSave } from './providers';
import { recordsFromState, recordsNeedPush } from './household';
import { emptyHomeState } from '../data/load';
import type { Provider } from './types';

const MIGRATION = readFileSync(new URL('../../supabase/migrations/20261230213000_hide_departed_providers.sql', import.meta.url), 'utf8');

function provider(partial: Partial<Provider> & Pick<Provider, 'id' | 'name'>): Provider {
  return {
    kind: 'cleaner',
    service: 'Cleaner',
    bio: '',
    rate: 40,
    durationMin: 60,
    phone: '',
    venmo: '',
    zelle: '',
    active: true,
    bookable: true,
    color: '#1f4d3c',
    slotTemplates: [],
    ...partial,
  };
}

describe('hide departed providers', () => {
  it('keeps invited and active providers on owner lists and hides left or removed ones', () => {
    expect(isListedProvider(provider({ id: 'sp-gail', name: 'Gail' }))).toBe(true);
    expect(isListedProvider(provider({ id: 'sp-invited', name: 'Invited', invitedAt: '2026-12-30T00:00:00.000Z' }))).toBe(true);
    expect(isDepartedProvider(provider({ id: 'sp-katye', name: 'Katye', active: false, removedAt: '2026-12-29T16:25:07.600Z' }))).toBe(true);
    expect(isListedProvider(provider({ id: 'sp-left', name: 'Left', leftAt: '2026-12-30T00:00:00.000Z' }))).toBe(false);
    expect(isListedProvider(provider({ id: 'sp-hidden', name: 'Hidden', directoryHidden: true, active: false }))).toBe(false);
  });

  it('reuses a departed provider id for the same email or phone', () => {
    const people = [
      provider({ id: 'sp-katye', name: 'Katye', email: 'katye@example.com', phone: '2125550103', removedAt: '2026-12-29T16:25:07.600Z', active: false }),
      provider({ id: 'sp-gail', name: 'Gail', email: 'gail@example.com', phone: '2125550101' }),
    ];
    expect(providerIdForSave(people, 'Katye@example.com')).toBe('sp-katye');
    expect(providerIdForSave(people, '', undefined, '212-555-0103')).toBe('sp-katye');
    expect(providerIdForSave(people, 'gail@example.com')).toBeUndefined();
  });

  it('sends no push when a sync only differs by the hidden-provider overlay', () => {
    const state = {
      ...emptyHomeState(),
      providers: [provider({
        id: 'sp-katye',
        name: 'Katye',
        directoryHidden: true,
        active: false,
        removedAt: '2026-12-29T16:25:07.600Z',
        updatedAt: '2026-12-29T16:25:07.600Z',
      })],
    };
    const local = recordsFromState(state, [], '2026-12-30T21:00:00.000Z');
    const remote = [{
      kind: 'provider' as const,
      id: 'sp-katye',
      payload: {
        ...local.records[0]!.payload,
        directoryHidden: true,
        active: false,
      },
      updated_at: local.records[0]!.updated_at,
      deleted_at: null,
    }];
    expect(recordsNeedPush(local.records, remote)).toBe(false);
  });

  it('sends no push when normalization would otherwise drop readdedAt or the pull derives active false', () => {
    const stamped = recordsFromState({
      ...emptyHomeState(),
      providers: [provider({
        id: 'sp-gail',
        name: 'Gail',
        readdedAt: '2026-12-30T21:00:00.000Z',
        updatedAt: '2026-12-30T21:00:00.000Z',
      })],
    }, [], '2026-12-30T21:00:00.000Z');
    const withoutStamp = {
      ...stamped.records[0]!,
      payload: { ...stamped.records[0]!.payload },
    };
    delete withoutStamp.payload.readdedAt;
    expect(recordsNeedPush([withoutStamp], [{
      ...stamped.records[0]!,
      payload: { ...stamped.records[0]!.payload, readdedAt: '2026-12-30T21:00:00.000Z' },
    }])).toBe(false);

    const storedActive = recordsFromState({
      ...emptyHomeState(),
      providers: [provider({
        id: 'sp-grokbotclean-mxxt4zz3',
        name: 'Grok Bot Cleaner',
        active: true,
        updatedAt: '2026-12-30T21:00:00.000Z',
      })],
    }, [], '2026-12-30T21:00:00.000Z');
    expect(recordsNeedPush(storedActive.records, [{
      kind: 'provider',
      id: 'sp-grokbotclean-mxxt4zz3',
      payload: { ...storedActive.records[0]!.payload, active: false, directoryHidden: true },
      updated_at: storedActive.records[0]!.updated_at,
      deleted_at: null,
    }])).toBe(false);
  });

  it('does not push the pull-only directoryHidden overlay back to the server', () => {
    const state = {
      ...emptyHomeState(),
      providers: [provider({ id: 'sp-katye', name: 'Katye', directoryHidden: true, active: false, removedAt: '2026-12-29T16:25:07.600Z' })],
    };
    const pushed = recordsFromState(state, [], '2026-12-30T21:00:00.000Z');
    expect(pushed.records[0]?.payload).not.toHaveProperty('directoryHidden');
    expect(pushed.records[0]?.payload).toMatchObject({ name: 'Katye', removedAt: '2026-12-29T16:25:07.600Z' });
  });

  it('rebuilds owner pulls from the live directory overlay and keeps history records', () => {
    expect(MIGRATION).toContain('CREATE OR REPLACE FUNCTION public.home_pull(p_key text)');
    expect(MIGRATION).toContain('CREATE OR REPLACE FUNCTION public.member_pull(p_home_id uuid)');
    expect(MIGRATION).toContain('household.provider_directory_payload(v_home.id, r.record_id, r.payload)');
    expect(MIGRATION).toContain("household.provider_access_status(p_home_id, p_sp_id) in ('active', 'invited')");
    expect(MIGRATION).toContain('directoryHidden');
    expect(MIGRATION).toContain('from household.records r\n  where r.home_id = v_home.id;');
    expect(MIGRATION).not.toContain('delete from household.records');
  });

  it('blocks a stale save from reviving a departed provider and refuses new messages', () => {
    expect(MIGRATION).toContain('CREATE OR REPLACE FUNCTION public.home_push(p_key text, p_records jsonb, p_profile jsonb DEFAULT NULL::jsonb)');
    expect(MIGRATION).toContain('CREATE OR REPLACE FUNCTION public.member_push(p_home_id uuid, p_records jsonb, p_profile jsonb DEFAULT NULL::jsonb)');
    expect(MIGRATION).toContain('household.preserve_departed_provider_payload');
    expect(MIGRATION).toContain("if household.provider_access_status(v_home, p_sp_id) in ('left', 'no_access') then");
    expect(MIGRATION).toContain("raise exception 'provider does not have access'");
    expect(MIGRATION).toContain('CREATE OR REPLACE FUNCTION public.toggle_message_reaction(p_home_id uuid, p_message_id text, p_thread_id text, p_emoji text)');
    expect(MIGRATION).toContain('CREATE OR REPLACE FUNCTION public.update_home_message_proposal(p_home_id uuid, p_id text, p_proposal jsonb)');
    expect(MIGRATION).toContain('CREATE OR REPLACE FUNCTION public.update_home_message_media(p_home_id uuid, p_message_id text, p_media jsonb)');
    expect(MIGRATION).toContain('CREATE OR REPLACE FUNCTION household.clear_provider_departure(p_home_id uuid, p_sp_id text)');
    expect(MIGRATION).toContain('v_payload := v_payload - \'readdedAt\';');
    expect(MIGRATION).not.toContain('CREATE OR REPLACE FUNCTION public.create_magic_invite');
    expect(MIGRATION).not.toContain('CREATE OR REPLACE FUNCTION public.accept_magic_invite');
    expect(MIGRATION).toContain('household.provider_removal_predates_readd');
    expect(MIGRATION).toContain("'readdedAt', now()");
    expect(MIGRATION).toContain('perform 1 from household.homes where id = v_home for update;');
    expect(MIGRATION).toContain('perform 1 from household.stats where id for update;');
  });

  it('re-adds through Add Provider by relinking the existing account and leaving them Invited', () => {
    expect(MIGRATION).toContain('CREATE OR REPLACE FUNCTION public.link_provider_account(p_home_id uuid, p_sp_id text)');
    expect(MIGRATION).toContain("if household.provider_access_status(p_home_id, p_sp_id) is distinct from 'invited' then");
    expect(MIGRATION).toContain('create or replace function public.readd_home_provider(p_home_id uuid, p_payload jsonb)');
    expect(MIGRATION).toContain('perform household.lock_home_for_event_decision(p_home_id);');
    expect(MIGRATION).toContain('perform household.clear_provider_departure(p_home_id, v_sp);');
    expect(MIGRATION).toContain("household.provider_account_by_keys");
    expect(MIGRATION).toContain("'status', 'invited'");
    expect(MIGRATION).toContain("v_delivery := case");
    expect(MIGRATION).toContain("then 'sms'");
    expect(MIGRATION).toContain("else 'whatsapp'");
    expect(MIGRATION).toContain('contact is not null and household.normalize_phone_digits(contact) = v_phone');
    expect(MIGRATION).toContain('invite_kind, invitee_phone, delivery');
    expect(MIGRATION).toContain("raise exception 'provider invite failed'");
    const people = readFileSync(new URL('../pages/people.tsx', import.meta.url), 'utf8');
    const form = readFileSync(new URL('../pages/providerForm.tsx', import.meta.url), 'utf8');
    expect(people).not.toContain('provider-reinvite');
    expect(people).not.toContain('Re-invite');
    expect(form).toContain('readdHomeProvider');
    expect(form).not.toContain('relinkProviderAccount');
  });

  it('keeps Save to Homebook on archived messages and rolls back a refused reaction or proposal', () => {
    const thread = readFileSync(new URL('../components/blocks.tsx', import.meta.url), 'utf8');
    const store = readFileSync(new URL('./store.tsx', import.meta.url), 'utf8');
    const upload = readFileSync(new URL('./photoUpload.ts', import.meta.url), 'utf8');
    const visit = readFileSync(new URL('../pages/visits.tsx', import.meta.url), 'utf8');
    expect(thread).toContain('Save to Homebook');
    expect(thread).toContain('{isSelected ? (');
    expect(thread).toContain('provider.active === false ? null : REACTION_CHOICES.map');
    expect(store).toContain('reactions: previousReactions');
    expect(store).toContain('proposal: previousProposal');
    expect(upload).toContain("window.dispatchEvent(new CustomEvent('homebook:thread-error'");
    expect(upload).not.toContain('syncChatMediaPath(next).catch(() => undefined)');
    expect(visit).toContain("window.addEventListener('homebook:thread-error', onError)");
    expect(thread).toContain('const archived = Boolean(liveProvider');
  });
});
