/** @vitest-environment jsdom */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { emptyPostalAddress, type PostalAddress } from '../lib/address';
import { PostalAddressFields } from './PostalAddressFields';

afterEach(() => cleanup());

function Harness({ initial = emptyPostalAddress() }: { initial?: PostalAddress }) {
  const [value, setValue] = useState(initial);
  return <PostalAddressFields value={value} onChange={setValue} />;
}

describe('postal address fields', () => {
  it('shows the five labeled parts and leaves unit optional', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    expect(screen.getByLabelText('Address Line 1')).toBeTruthy();
    expect(screen.getByLabelText('Unit/Apartment Number')).toBeTruthy();
    expect(screen.getByLabelText('City')).toBeTruthy();
    expect(screen.getByLabelText('State')).toBeTruthy();
    expect(screen.getByLabelText('ZIP')).toBeTruthy();
    await user.type(screen.getByLabelText('Address Line 1'), '130 Fulton St');
    await user.type(screen.getByLabelText('City'), 'New York');
    await user.selectOptions(screen.getByLabelText('State'), 'NY');
    await user.type(screen.getByLabelText('ZIP'), '10038');
    expect((screen.getByLabelText('Unit/Apartment Number') as HTMLInputElement).value).toBe('');
    expect((screen.getByLabelText('Address Line 1') as HTMLInputElement).value).toBe('130 Fulton St');
  });

  it('is used by every add-home and edit-home form', () => {
    const files = [
      'src/pages/welcome.tsx',
      'src/pages/home.tsx',
      'src/pages/onboarding.tsx',
    ];
    for (const file of files) {
      const source = readFileSync(join(process.cwd(), file), 'utf8');
      expect(source).toContain('PostalAddressFields');
      expect(source).not.toContain('Home Nickname & Address');
      expect(source).not.toContain('placeholder="412 West 22nd Street"');
    }
    const fields = readFileSync(join(process.cwd(), 'src/components/PostalAddressFields.tsx'), 'utf8');
    expect(fields).toContain('Address Line 1');
    expect(fields).toContain('Unit/Apartment Number');
    expect(fields).toContain('>City</label>');
    expect(fields).toContain('>State</label>');
    expect(fields).toContain('>ZIP</label>');
  });
});
