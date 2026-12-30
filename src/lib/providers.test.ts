import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PROVIDER_CONTACT_REQUIRED_COPY, PROVIDER_PHONE_REQUIRED_COPY, REMOVED_THREAD_COPY, cleanPhone, duplicateProviderEmail, emailOk, isListedProvider, kindForTrade, phoneOk, phoneProblem, providerIdForSave, removeProviderCopy, requiredProviderAddProblem, requiredProviderContactProblem, requiredProviderPhoneProblem, tradeFromKind, validateProvider, websiteHref } from './providers';

describe('provider contacts', () => {
  it('accepts a lightly valid phone and email and rejects the obvious misses', () => {
    expect(phoneOk('917-555-0164')).toBe(true);
    expect(phoneOk('')).toBe(true);
    expect(phoneOk('555')).toBe(false);
    expect(phoneProblem('')).toBeNull();
    expect(phoneProblem('  917-555-0100 ')).toBeNull();
    expect(cleanPhone('  917-555-0100 ')).toBe('917-555-0100');
    expect(phoneProblem('+1 (917) 555-0100')).toBeNull();
    expect(phoneProblem('555')).toMatch(/short/);
    expect(phoneProblem('1'.repeat(16))).toMatch(/long/);
    expect(phoneProblem('x'.repeat(41))).toMatch(/long/);
    expect(requiredProviderPhoneProblem('')).toBe(PROVIDER_PHONE_REQUIRED_COPY);
    expect(requiredProviderPhoneProblem('  917-555-0100 ')).toBeNull();
    expect(requiredProviderPhoneProblem('555')).toMatch(/short/);
    expect(emailOk('maria@example.com')).toBe(true);
    expect(emailOk('maria@')).toBe(false);
    expect(websiteHref('example.com')).toBe('https://example.com');
  });

  it('builds a provider that can be listed and assigned', () => {
    const built = validateProvider({
      name: '  Rita Santos ',
      company: 'Santos Plumbing',
      trade: 'plumber',
      phone: '(212) 555-0199',
      email: 'rita@santos.example',
      website: 'santos.example',
      serviceArea: 'Chelsea',
      preferredContact: 'phone',
      notes: 'Knows the building stack.',
    });
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.provider.kind).toBe('plumber');
    expect(built.provider.trade).toBe('plumber');
    expect(built.provider.bookable).toBe(true);
    expect(built.provider.name).toBe('Rita Santos');
    expect(validateProvider({ name: 'A', company: '', trade: 'plumber', phone: '', email: '', website: '', serviceArea: '', preferredContact: 'phone', notes: '' }).ok).toBe(false);
  });

  it('keeps a saved plumber and accepts the added services', () => {
    expect(tradeFromKind('plumber')).toBe('plumber');
    expect(tradeFromKind('dog_walker')).toBe('dog_walker');
    expect(tradeFromKind('piano_teacher')).toBe('piano_teacher');
    expect(tradeFromKind('tutor')).toBe('tutor');
    expect(tradeFromKind('music_teacher')).toBe('music_teacher');
    expect(tradeFromKind('language_tutor')).toBe('language_tutor');
    const manager = validateProvider({
      name: 'Ada Cole',
      company: '',
      trade: 'house_manager',
      phone: '',
      email: '',
      website: '',
      serviceArea: '',
      preferredContact: 'text',
      notes: '',
    });
    expect(manager.ok).toBe(true);
    if (!manager.ok) return;
    expect(manager.provider.kind).toBe('house_manager');
    expect(manager.provider.service).toBe('House manager');
    expect(kindForTrade('dog_walker')).toBe('dog_walker');
    expect(kindForTrade('pet_sitter')).toBe('pet_sitter');
    expect(kindForTrade('babysitter')).toBe('babysitter');
  });

  it('saves more than one provider type on the same person', () => {
    const built = validateProvider({
      name: 'Sam Ortiz',
      company: '',
      trade: 'dog_walker',
      trades: ['dog_walker', 'babysitter'],
      phone: '',
      email: '',
      website: '',
      serviceArea: '',
      preferredContact: 'text',
      notes: '',
    });
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.provider.kind).toBe('dog_walker');
    expect(built.provider.kinds).toEqual(['dog_walker', 'babysitter']);
    expect(built.provider.service).toBe('Dog walker · Babysitter');
  });

  it('requires a valid phone number or a valid email when adding a provider', () => {
    const draft = {
      name: 'Rita Santos',
      company: '',
      trade: 'plumber' as const,
      phone: '',
      email: '',
      website: '',
      serviceArea: '',
      preferredContact: 'phone' as const,
      notes: '',
    };
    expect(validateProvider(draft).ok).toBe(true);
    expect(requiredProviderContactProblem('', '')).toBe(PROVIDER_CONTACT_REQUIRED_COPY);
    expect(validateProvider(draft, new Date(), { requireContact: true })).toEqual({
      ok: false,
      reason: PROVIDER_CONTACT_REQUIRED_COPY,
    });
    expect(validateProvider({ ...draft, phone: '555' }, new Date(), { requireContact: true }).ok).toBe(false);
    expect(validateProvider({ ...draft, email: 'rita@' }, new Date(), { requireContact: true }).ok).toBe(false);
    const byPhone = validateProvider({ ...draft, phone: '  (212) 555-0199 ' }, new Date(), { requireContact: true });
    expect(byPhone.ok).toBe(true);
    if (!byPhone.ok) return;
    expect(byPhone.provider.phone).toBe('(212) 555-0199');
    const byEmail = validateProvider({ ...draft, email: 'rita@santos.example' }, new Date(), { requireContact: true });
    expect(byEmail.ok).toBe(true);
    if (!byEmail.ok) return;
    expect(byEmail.provider.email).toBe('rita@santos.example');
    expect(validateProvider(draft, new Date(), { requirePhone: true })).toEqual({
      ok: false,
      reason: PROVIDER_PHONE_REQUIRED_COPY,
    });
  });

  it('requires a phone or email, a provider type, and a positive hourly rate to add a provider', () => {
    const draft = {
      name: 'Rita Santos',
      company: '',
      trade: '' as const,
      phone: '',
      email: '',
      website: '',
      serviceArea: '',
      preferredContact: 'phone' as const,
      notes: '',
    };
    expect(validateProvider({ ...draft, trade: 'plumber', phone: '2125550199' }, new Date(), { requireContact: true, requireRate: true })).toEqual({
      ok: false,
      reason: 'Add the hourly rate for this home.',
    });
    expect(validateProvider({ ...draft, phone: '2125550199', rate: 45 }, new Date(), { requireContact: true, requireRate: true }).ok).toBe(false);
    const ready = validateProvider({ ...draft, trade: 'plumber', phone: '2125550199', rate: 45 }, new Date(), { requireContact: true, requireRate: true });
    expect(ready.ok).toBe(true);
    expect(requiredProviderAddProblem({ name: ' ', phone: '2125550199', email: '', trade: 'plumber', rate: 45 })).toBe('Add the provider’s name.');
  });

  it('keeps Provider types full width under the add-provider heading', () => {
    const form = readFileSync(new URL('../pages/providerForm.tsx', import.meta.url), 'utf8');
    const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
    const identityStart = form.indexOf('provider-identity');
    const identity = form.slice(identityStart, form.indexOf('</div>', identityStart));
    expect(identity).toContain('Name');
    expect(identity).not.toContain('provider-types');
    expect(form.indexOf('data-testid="provider-types"')).toBeGreaterThan(form.indexOf('</div>', identityStart));
    expect(form).toContain('Gates your Notes by relevant Provider type.');
    expect(css).toContain('.provider-identity { display: grid; grid-template-columns: 56px 1fr;');
    expect(css).not.toContain('grid-template-columns: 56px 1.15fr 1fr');
  });

  it('refuses a second active provider with the same email', () => {
    const people = [
      { id: 'sp-1', name: 'E2E Provider e2eprovdesk', email: 'fv5z2nvm+e2eprovdesk@mail.grokbot.com' },
      { id: 'sp-old', name: 'Pat', email: 'pat@example.com', removedAt: '2026-12-17T00:00:00.000Z' },
    ];
    expect(duplicateProviderEmail(people, 'FV5Z2NVM+e2eprovdesk@mail.grokbot.com')).toEqual({
      id: 'sp-1',
      name: 'E2E Provider e2eprovdesk',
    });
    expect(duplicateProviderEmail(people, 'fv5z2nvm+e2eprovdesk@mail.grokbot.com', 'sp-1')).toBeNull();
    expect(duplicateProviderEmail(people, 'pat@example.com')).toBeNull();
    expect(duplicateProviderEmail(people, '')).toBeNull();
  });

  it('keeps a removed provider id when the same email comes back', () => {
    expect(removeProviderCopy('Pat')).toBe('Remove Pat? They lose access to this home.');
    expect(REMOVED_THREAD_COPY).toMatch(/conversation stays here/);
    const people = [
      { id: 'sp-pat', email: 'pat@example.com', removedAt: '2026-12-17T00:00:00.000Z' },
      { id: 'sp-ada', email: 'ada@example.com' },
    ];
    expect(providerIdForSave(people, 'Pat@Example.com')).toBe('sp-pat');
    expect(providerIdForSave(people, 'ada@example.com')).toBeUndefined();
    expect(providerIdForSave(people, 'pat@example.com', 'sp-new')).toBe('sp-new');
    expect(providerIdForSave([{ id: 'sp-gail', phone: '2125550101', removedAt: '2026-12-25T18:07:30.000Z' }], '', undefined, '212-555-0101')).toBe('sp-gail');
    expect(providerIdForSave([{ id: 'sp-left', email: 'left@example.com', leftAt: '2026-12-30T00:00:00.000Z', active: true }], 'left@example.com')).toBe('sp-left');
    expect(isListedProvider({ leftAt: '2026-12-30T00:00:00.000Z', active: true })).toBe(false);
    expect(isListedProvider({ directoryHidden: true, active: false })).toBe(false);
    expect(isListedProvider({ active: true })).toBe(true);
  });
});
