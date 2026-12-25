import { describe, expect, it } from 'vitest';
import { cleanerInvite, customerInvite, firstContactProfile, parseInviteProfile, stateFromInvite } from './inviteProfile';
import type { Provider } from './types';

const provider = {
  id: 'sp-1',
  name: 'Jordan Hale',
  kind: 'cleaner',
  service: 'Cleaner',
  bio: 'Weekly',
  rate: 0,
  durationMin: 60,
  venmo: '',
  zelle: '',
  phone: '917-555-0100',
  active: true,
  bookable: true,
  color: '#1f4d3c',
  slotTemplates: [],
  trade: 'cleaner',
  company: 'Hale Clean',
  email: 'jordan@hale.test',
  website: 'hale.test',
  serviceArea: 'Chelsea',
  preferredContact: 'text',
  notes: 'Has a key',
} as Provider;

describe('invited profiles', () => {
  it('copies the fields the inviter already entered for a cleaner', () => {
    const profile = cleanerInvite(provider, { name: 'Riverside', address: '12 Oak' });
    expect(profile).toMatchObject({
      role: 'cleaner',
      name: 'Jordan Hale',
      company: 'Hale Clean',
      trade: 'cleaner',
      phone: '917-555-0100',
      email: 'jordan@hale.test',
      serviceArea: 'Chelsea',
      notes: '',
      invitedBy: 'Riverside',
    });
    const opened = stateFromInvite(profile);
    expect(opened.state.persona).toBe('provider');
    expect(opened.state.providers[0]?.name).toBe('Jordan Hale');
    expect(opened.state.providers[0]?.phone).toBe('917-555-0100');
    expect(opened.providerId).toBe(opened.state.activeSpId);
  });

  it('sends the profile on the first text only', () => {
    expect(firstContactProfile(provider, { name: 'Riverside', address: '12 Oak' })?.role).toBe('cleaner');
    expect(firstContactProfile({ ...provider, invitedAt: '2026-12-11T00:00:00.000Z' }, { name: 'Riverside', address: '' })).toBeUndefined();
  });

  it('keeps a customer profile on the home name and address the inviter entered', () => {
    const profile = customerInvite({
      name: 'Alex Chen',
      phone: '212-555-0101',
      homeName: 'Riverside',
      address: '12 Oak',
      invitedBy: 'Jordan Hale',
    });
    expect(parseInviteProfile(profile)?.address).toBe('12 Oak');
    const opened = stateFromInvite(profile);
    expect(opened.name).toBe('Riverside');
    expect(opened.address).toBe('12 Oak');
    expect(opened.state.persona).toBe('customer');
    expect(opened.state.providers).toEqual([]);
  });

  it('still opens an invited provider profile that has no phone saved yet', () => {
    const opened = stateFromInvite({
      ...cleanerInvite({ ...provider, phone: '' }, { name: 'Riverside', address: '12 Oak' }),
    });
    expect(opened.state.persona).toBe('provider');
    expect(opened.state.providers[0]?.name).toBe('Jordan Hale');
    expect(opened.state.providers[0]?.phone).toBe('');
  });
});
