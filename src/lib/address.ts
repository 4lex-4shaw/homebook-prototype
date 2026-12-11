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
