import { describe, expect, it } from 'vitest';
import { formatPostalAddress, postalAddressError } from './address';

const complete = {
  line1: '412 West 22nd Street',
  line2: 'Apt 4B',
  city: 'New York',
  state: 'NY',
  zip: '10011',
};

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
});
