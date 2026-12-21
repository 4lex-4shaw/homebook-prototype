import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { devReviewEnabled } from './devReview';

describe('dev review gate', () => {
  it('stays off unless the internal flag is true', () => {
    expect(devReviewEnabled(undefined)).toBe(false);
    expect(devReviewEnabled('')).toBe(false);
    expect(devReviewEnabled('false')).toBe(false);
    expect(devReviewEnabled('true')).toBe(true);
  });

  it('gates the review route in App.tsx', () => {
    const app = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');
    expect(app).toContain('devReviewEnabled');
    expect(app).toContain('function ReviewGate');
  });
});
