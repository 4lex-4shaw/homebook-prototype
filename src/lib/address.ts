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

const STATE_CODES = new Set(US_STATES.map((row) => row.code));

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

const ZIP_PATTERN = /^\d{5}(-\d{4})?$/;

function postalPartsProblem(address: PostalAddress): string | null {
  const line1 = clean(address.line1);
  const city = clean(address.city);
  const state = address.state.trim().toUpperCase();
  const zip = address.zip.trim();
  if (!line1) return 'Add address line 1.';
  if (!city) return 'Add a city.';
  if (!state || !STATE_CODES.has(state)) return 'Choose a state.';
  if (!ZIP_PATTERN.test(zip)) return 'Use a 5-digit ZIP code.';
  return null;
}

/** Line 2 is optional. The other parts are required once any of them is filled. */
export function postalAddressError(address: PostalAddress): string | null {
  const line1 = clean(address.line1);
  const line2 = clean(address.line2);
  const city = clean(address.city);
  const state = address.state.trim();
  const zip = address.zip.trim();
  if (!line1 && !line2 && !city && !state && !zip) return null;
  return postalPartsProblem(address);
}

/** Adding or editing a home always needs line 1, city, state, and ZIP. */
export function requiredPostalAddressError(address: PostalAddress): string | null {
  return postalPartsProblem(address);
}

/**
 * Split a stored home address back into parts.
 * Combined strings such as "130 Fulton St, 6A, New York, NY 10038" round-trip.
 * Older freeform values stay in Address Line 1 so they still display and can be completed.
 */
export function parsePostalAddress(value: string): PostalAddress {
  const text = value.replace(/\s+/g, ' ').trim();
  if (!text) return emptyPostalAddress();
  const match = text.match(/^(.*?),\s*(?:(.*?),\s*)?([^,]+),\s*([A-Za-z]{2})\s+(\d{5}(?:-\d{4})?)$/);
  if (!match) return { ...emptyPostalAddress(), line1: text };
  const state = match[4].trim().toUpperCase();
  if (!STATE_CODES.has(state)) return { ...emptyPostalAddress(), line1: text };
  return {
    line1: match[1].trim(),
    line2: (match[2] || '').trim(),
    city: match[3].trim(),
    state,
    zip: match[5].trim(),
  };
}
