import { describe, expect, it } from 'vitest';
import { venmoHandleLabel, venmoPathHandle, venmoUrl } from './links';

const HANDLE = 'alex-forshaw-1';

describe('venmo links', () => {
  it('keeps a hyphenated handle literal in the path', () => {
    const url = venmoUrl(HANDLE, 28, 'Homebook · Dog walking');
    expect(url).toBe('https://venmo.com/alex-forshaw-1?txn=pay&amount=28.00&note=Homebook+%C2%B7+Dog+walking');
    const parsed = new URL(url);
    expect(parsed.pathname).toBe('/alex-forshaw-1');
    expect(parsed.pathname).not.toContain('%');
    expect(url.toLowerCase()).not.toContain('%2d');
    expect(parsed.searchParams.get('txn')).toBe('pay');
    expect(parsed.searchParams.get('amount')).toBe('28.00');
    expect(parsed.searchParams.get('note')).toBe('Homebook · Dog walking');
  });

  it('drops a leading @ and does not strip hyphens', () => {
    expect(venmoPathHandle(`@${HANDLE}`)).toBe(HANDLE);
    expect(venmoPathHandle(HANDLE)).toBe(HANDLE);
    expect(new URL(venmoUrl(`@${HANDLE}`, 28, 'Homebook')).pathname).toBe(`/${HANDLE}`);
  });

  it('shows the handle with one @', () => {
    expect(venmoHandleLabel(HANDLE)).toBe('@alex-forshaw-1');
    expect(venmoHandleLabel(`@${HANDLE}`)).toBe('@alex-forshaw-1');
  });
});
