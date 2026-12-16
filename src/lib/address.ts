export const US_STATES: { code: string; name: string }[] = [
  ['AL', 'Alabama'],
  ['AK', 'Alaska'],
  ['AZ', 'Arizona'],
  ['AR', 'Arkansas'],
  ['CA', 'California'],
  ['CO', 'Colorado'],
  ['CT', 'Connecticut'],
  ['DE', 'Delaware'],
  ['DC', 'District of Columbia'],
  ['FL', 'Florida'],
  ['GA', 'Georgia'],
  ['HI', 'Hawaii'],
  ['ID', 'Idaho'],
  ['IL', 'Illinois'],
  ['IN', 'Indiana'],
  ['IA', 'Iowa'],
  ['KS', 'Kansas'],
  ['KY', 'Kentucky'],
  ['LA', 'Louisiana'],
  ['ME', 'Maine'],
  ['MD', 'Maryland'],
  ['MA', 'Massachusetts'],
  ['MI', 'Michigan'],
  ['MN', 'Minnesota'],
  ['MS', 'Mississippi'],
  ['MO', 'Missouri'],
  ['MT', 'Montana'],
  ['NE', 'Nebraska'],
  ['NV', 'Nevada'],
  ['NH', 'New Hampshire'],
  ['NJ', 'New Jersey'],
  ['NM', 'New Mexico'],
  ['NY', 'New York'],
  ['NC', 'North Carolina'],
  ['ND', 'North Dakota'],
  ['OH', 'Ohio'],
  ['OK', 'Oklahoma'],
  ['OR', 'Oregon'],
  ['PA', 'Pennsylvania'],
  ['RI', 'Rhode Island'],
  ['SC', 'South Carolina'],
  ['SD', 'South Dakota'],
  ['TN', 'Tennessee'],
  ['TX', 'Texas'],
  ['UT', 'Utah'],
  ['VT', 'Vermont'],
  ['VA', 'Virginia'],
  ['WA', 'Washington'],
  ['WV', 'West Virginia'],
  ['WI', 'Wisconsin'],
  ['WY', 'Wyoming'],
].map(([code, name]) => ({ code, name }));

export interface PostalAddress {
  line1: string;
  line2: string;
  city: string;
  state: string;
  zip: string;
}

export const emptyPostalAddress = (): PostalAddress => ({ line1: '', line2: '', city: '', state: '', zip: '' });

function clean(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

const ADDRESS_WORDS: [RegExp, string][] = [
  [/\b(street|st)\b/g, 'st'],
  [/\b(avenue|ave)\b/g, 'ave'],
  [/\b(road|rd)\b/g, 'rd'],
  [/\b(drive|dr)\b/g, 'dr'],
  [/\b(lane|ln)\b/g, 'ln'],
  [/\b(boulevard|blvd)\b/g, 'blvd'],
  [/\b(court|ct)\b/g, 'ct'],
  [/\b(apartment|apt)\b/g, 'apt'],
  [/\b(suite|ste)\b/g, 'ste'],
];

/** Same folding as household.normalize_address. The server key is authoritative. */
export function normalizeAddress(address: string): string {
  const cleaned = address
    .toLowerCase()
    .replace(/#/g, ' apt ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return ADDRESS_WORDS.reduce((value, [pattern, next]) => value.replace(pattern, next), cleaned)
    .replace(/\s+/g, ' ')
    .trim();
}

/** A home sync raises only when an owned home moves onto a different owned address. */
export function ownedAddressSyncBlocked(input: {
  oldAddress: string;
  newAddress: string;
  homeHasCustomer: boolean;
  anotherOwnedHomeSharesNewKey: boolean;
}): boolean {
  if (normalizeAddress(input.oldAddress) === normalizeAddress(input.newAddress)) return false;
  if (!input.homeHasCustomer) return false;
  return input.anotherOwnedHomeSharesNewKey;
}

/** A new customer row raises only when this home is not already owned and another home at the key is. */
export function newCustomerMembershipBlocked(input: {
  callerAlreadyCustomer: boolean;
  sameHomeHasOtherCustomer: boolean;
  anotherOwnedHomeSharesKey: boolean;
}): boolean {
  if (input.callerAlreadyCustomer || input.sameHomeHasOtherCustomer) return false;
  return input.anotherOwnedHomeSharesKey;
}

/** Re-claiming a home you already own does not raise, even if other homes share the address. */
export function claimAddressBlocked(input: {
  callerAlreadyCustomer: boolean;
  anotherOwnedHomeSharesKey: boolean;
}): boolean {
  if (input.callerAlreadyCustomer) return false;
  return input.anotherOwnedHomeSharesKey;
}

export function formatPostalAddress(address: PostalAddress): string {
  const line1 = clean(address.line1);
  const line2 = clean(address.line2);
  const city = clean(address.city);
  const state = address.state.trim().toUpperCase();
  const zip = address.zip.trim();
  const street = [line1, line2].filter(Boolean).join(', ');
  const region = [state, zip].filter(Boolean).join(' ');
  const locality = [city, region].filter(Boolean).join(', ');
  return [street, locality].filter(Boolean).join(', ');
}

/** Line 2 is optional. The other parts are required once any of them is filled. */
export function postalAddressError(address: PostalAddress): string | null {
  const line1 = clean(address.line1);
  const line2 = clean(address.line2);
  const city = clean(address.city);
  const state = address.state.trim();
  const zip = address.zip.trim();
  if (!line1 && !line2 && !city && !state && !zip) return null;
  if (!line1) return 'Add address line 1.';
  if (!city) return 'Add a city.';
  if (!state) return 'Choose a state.';
  if (!/^\d{5}(-\d{4})?$/.test(zip)) return 'Use a 5-digit ZIP code.';
  return null;
}
