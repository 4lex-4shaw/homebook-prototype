import { formatPostalAddress, type PostalAddress } from './address';

export interface AddressSuggestion {
  label: string;
  address: PostalAddress;
}

const LOCAL: AddressSuggestion[] = [
  { label: '412 West 22nd Street, Apt 4B, New York, NY 10011', address: { line1: '412 West 22nd Street', line2: 'Apt 4B', city: 'New York', state: 'NY', zip: '10011' } },
  { label: '200 East 16th Street, Apt 4, New York, NY 10003', address: { line1: '200 East 16th Street', line2: 'Apt 4', city: 'New York', state: 'NY', zip: '10003' } },
  { label: '88 Christopher Street, New York, NY 10014', address: { line1: '88 Christopher Street', line2: '', city: 'New York', state: 'NY', zip: '10014' } },
  { label: '1 West 72nd Street, New York, NY 10023', address: { line1: '1 West 72nd Street', line2: '', city: 'New York', state: 'NY', zip: '10023' } },
  { label: '15 Grove Street, Apt 3, New York, NY 10014', address: { line1: '15 Grove Street', line2: 'Apt 3', city: 'New York', state: 'NY', zip: '10014' } },
];

export function localAddressSuggestions(query: string): AddressSuggestion[] {
  const needle = query.replace(/\s+/g, ' ').trim().toLowerCase();
  if (needle.length < 2) return [];
  return LOCAL.filter((row) => {
    const haystack = `${row.label} ${formatPostalAddress(row.address)} ${row.address.line1} ${row.address.city}`.toLowerCase();
    return haystack.includes(needle);
  }).slice(0, 5);
}

export function suggestionFromNominatim(row: {
  display_name?: string;
  address?: Record<string, string>;
}): AddressSuggestion | null {
  const address = row.address ?? {};
  const line1 = [address.house_number, address.road].filter(Boolean).join(' ').trim();
  const city = address.city || address.town || address.village || address.hamlet || '';
  const state = (address.state || '').slice(0, 2).toUpperCase();
  const zip = (address.postcode || '').slice(0, 10);
  if (!line1 && !row.display_name) return null;
  return {
    label: row.display_name || line1,
    address: {
      line1: line1 || (row.display_name ?? '').split(',')[0] || '',
      line2: address.unit || address.apartment || '',
      city,
      state: state.length === 2 ? state : '',
      zip,
    },
  };
}

export async function remoteAddressSuggestions(query: string): Promise<AddressSuggestion[]> {
  const needle = query.replace(/\s+/g, ' ').trim();
  if (needle.length < 4) return [];
  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=5&q=${encodeURIComponent(needle)}`;
  const response = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!response.ok) return [];
  const rows = await response.json() as Array<{ display_name?: string; address?: Record<string, string> }>;
  return rows.map(suggestionFromNominatim).filter((row): row is AddressSuggestion => Boolean(row)).slice(0, 5);
}
