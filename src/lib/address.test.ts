import { describe, expect, it } from 'vitest';
import { claimAddressBlocked, formatPostalAddress, newCustomerMembershipBlocked, normalizeAddress, ownedAddressSyncBlocked, parsePostalAddress, postalAddressError, requiredPostalAddressError } from './address';
import { startHomeStep } from './joinHome';

const complete = {
  line1: '412 West 22nd Street',
  line2: 'Apt 4B',
  city: 'New York',
  state: 'NY',
  zip: '10011',
};

describe('address key', () => {
  it('folds case, spacing, and street words to one key', () => {
    const street = normalizeAddress('412 West 22nd Street, Apt 4B, New York, NY 10011');
    const short = normalizeAddress('412 west 22nd st #4b new york ny 10011');
    expect(street).toBe(short);
    expect(street).toContain(' st ');
    expect(street).toContain(' apt ');
    expect(normalizeAddress('10 Main Avenue')).toBe(normalizeAddress('10 main ave'));
    expect(normalizeAddress('9 Oak Road')).not.toBe(normalizeAddress('9 Oak Court'));
    expect(normalizeAddress('')).toBe('');
  });

  it('lets grandfathered duplicates sync and still blocks a new owned copy', () => {
    const shared = '5 test way, new york, ny 10001';
    expect(ownedAddressSyncBlocked({
      oldAddress: shared,
      newAddress: '5 Test Way, New York, NY 10001',
      homeHasCustomer: true,
      anotherOwnedHomeSharesNewKey: true,
    })).toBe(false);
    expect(ownedAddressSyncBlocked({
      oldAddress: shared,
      newAddress: '9 other st, albany, ny 12207',
      homeHasCustomer: true,
      anotherOwnedHomeSharesNewKey: true,
    })).toBe(true);
    expect(ownedAddressSyncBlocked({
      oldAddress: shared,
      newAddress: '9 other st, albany, ny 12207',
      homeHasCustomer: true,
      anotherOwnedHomeSharesNewKey: false,
    })).toBe(false);
    expect(newCustomerMembershipBlocked({
      callerAlreadyCustomer: true,
      sameHomeHasOtherCustomer: false,
      anotherOwnedHomeSharesKey: true,
    })).toBe(false);
    expect(newCustomerMembershipBlocked({
      callerAlreadyCustomer: false,
      sameHomeHasOtherCustomer: true,
      anotherOwnedHomeSharesKey: true,
    })).toBe(false);
    expect(newCustomerMembershipBlocked({
      callerAlreadyCustomer: false,
      sameHomeHasOtherCustomer: false,
      anotherOwnedHomeSharesKey: true,
    })).toBe(true);
    expect(claimAddressBlocked({ callerAlreadyCustomer: true, anotherOwnedHomeSharesKey: true })).toBe(false);
    expect(claimAddressBlocked({ callerAlreadyCustomer: false, anotherOwnedHomeSharesKey: true })).toBe(true);
    expect(claimAddressBlocked({ callerAlreadyCustomer: false, anotherOwnedHomeSharesKey: false })).toBe(false);
  });

  it('asks to request a join only when the signed-in address is already owned', () => {
    expect(startHomeStep({ signedIn: false, existsOwned: true })).toBe('local');
    expect(startHomeStep({ signedIn: true, existsOwned: false })).toBe('create');
    expect(startHomeStep({ signedIn: true, existsOwned: true })).toBe('request');
  });
});

describe('postal address', () => {
  it('joins the lines, city, state, and ZIP', () => {
    expect(formatPostalAddress(complete)).toBe('412 West 22nd Street, Apt 4B, New York, NY 10011');
    expect(formatPostalAddress({ ...complete, line2: '' })).toBe('412 West 22nd Street, New York, NY 10011');
  });

  it('asks for the missing parts and accepts a blank address', () => {
    expect(postalAddressError({ line1: '', line2: '', city: '', state: '', zip: '' })).toBeNull();
    expect(postalAddressError({ ...complete, line1: '  ' })).toBe('Add address line 1.');
    expect(postalAddressError({ ...complete, city: '' })).toBe('Add a city.');
    expect(postalAddressError({ ...complete, state: '' })).toBe('Choose a state.');
    expect(postalAddressError({ ...complete, zip: '100' })).toBe('Use a 5-digit ZIP code.');
    expect(postalAddressError({ ...complete, zip: '10011-1234' })).toBeNull();
  });

  it('requires line 1, city, state, and ZIP when adding a home', () => {
    expect(requiredPostalAddressError({ line1: '', line2: '', city: '', state: '', zip: '' })).toBe('Add address line 1.');
    expect(requiredPostalAddressError({ ...complete, line2: '' })).toBeNull();
    expect(requiredPostalAddressError(complete)).toBeNull();
  });

  it('round-trips a composed address and keeps older freeform values on line 1', () => {
    const stored = formatPostalAddress({
      line1: '130 Fulton St',
      line2: '6A',
      city: 'New York',
      state: 'NY',
      zip: '10038',
    });
    expect(stored).toBe('130 Fulton St, 6A, New York, NY 10038');
    expect(parsePostalAddress(stored)).toEqual({
      line1: '130 Fulton St',
      line2: '6A',
      city: 'New York',
      state: 'NY',
      zip: '10038',
    });
    expect(parsePostalAddress('412 West 22nd Street, New York, NY 10011')).toEqual({
      line1: '412 West 22nd Street',
      line2: '',
      city: 'New York',
      state: 'NY',
      zip: '10011',
    });
    expect(parsePostalAddress('412 West 22nd Street')).toEqual({
      line1: '412 West 22nd Street',
      line2: '',
      city: '',
      state: '',
      zip: '',
    });
    expect(formatPostalAddress(parsePostalAddress('412 West 22nd Street'))).toBe('412 West 22nd Street');
  });
});
