import { useEffect, useId, useState } from 'react';
import { emptyPostalAddress, formatPostalAddress, US_STATES, type PostalAddress } from '../lib/address';
import { localAddressSuggestions, remoteAddressSuggestions, type AddressSuggestion } from '../lib/addressSuggest';

export function revealAddressNotice() {
  window.requestAnimationFrame(() => {
    document.querySelector('[data-testid="address-error"]')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  });
}

export function PostalAddressFields({
  value,
  onChange,
  suggest = false,
  testId = 'home-address',
}: {
  value: PostalAddress;
  onChange: (next: PostalAddress) => void;
  suggest?: boolean;
  testId?: string;
}) {
  const ids = {
    line1: useId(),
    line2: useId(),
    city: useId(),
    state: useId(),
    zip: useId(),
  };
  const [suggestions, setSuggestions] = useState<AddressSuggestion[]>([]);
  const [line1Focused, setLine1Focused] = useState(false);
  const query = value.line1;

  useEffect(() => {
    if (!suggest || !line1Focused) {
      setSuggestions([]);
      return;
    }
    const local = localAddressSuggestions(query);
    setSuggestions(local);
    if (query.trim().length < 4) return;
    const timer = window.setTimeout(() => {
      void remoteAddressSuggestions(query).then((rows) => {
        if (rows.length) setSuggestions(rows);
      }).catch(() => undefined);
    }, 280);
    return () => window.clearTimeout(timer);
  }, [query, suggest, line1Focused]);

  const set = (patch: Partial<PostalAddress>) => onChange({ ...value, ...patch });

  return (
    <div className="postal-address-fields" data-testid={testId}>
      <div className="field">
        <label className="field-label" htmlFor={ids.line1}>Address Line 1</label>
        <input
          id={ids.line1}
          value={value.line1}
          onChange={(event) => set({ line1: event.target.value })}
          onFocus={() => setLine1Focused(true)}
          onBlur={() => window.setTimeout(() => setLine1Focused(false), 120)}
          autoComplete="address-line1"
          data-testid="address-line1"
        />
      </div>
      {suggest && suggestions.length > 0 ? (
        <div className="postal-address-suggestions" data-testid="address-suggestions">
          {suggestions.map((row) => (
            <button
              key={row.label}
              type="button"
              className="btn btn-ghost"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                onChange(row.address.line1 ? row.address : { ...emptyPostalAddress(), line1: row.label });
                setSuggestions([]);
                setLine1Focused(false);
              }}
            >
              {row.label || formatPostalAddress(row.address)}
            </button>
          ))}
        </div>
      ) : null}
      <div className="field">
        <label className="field-label" htmlFor={ids.line2}>Unit/Apartment Number</label>
        <input
          id={ids.line2}
          value={value.line2}
          onChange={(event) => set({ line2: event.target.value })}
          autoComplete="address-line2"
          data-testid="address-line2"
        />
      </div>
      <div className="field">
        <label className="field-label" htmlFor={ids.city}>City</label>
        <input
          id={ids.city}
          value={value.city}
          onChange={(event) => set({ city: event.target.value })}
          autoComplete="address-level2"
          data-testid="address-city"
        />
      </div>
      <div className="postal-address-region">
        <div className="field">
          <label className="field-label" htmlFor={ids.state}>State</label>
          <select
            id={ids.state}
            value={value.state}
            onChange={(event) => set({ state: event.target.value })}
            autoComplete="address-level1"
            data-testid="address-state"
          >
            <option value="">Select</option>
            {US_STATES.map((row) => (
              <option key={row.code} value={row.code}>{row.code}</option>
            ))}
          </select>
        </div>
        <div className="field">
          <label className="field-label" htmlFor={ids.zip}>ZIP</label>
          <input
            id={ids.zip}
            value={value.zip}
            onChange={(event) => set({ zip: event.target.value })}
            autoComplete="postal-code"
            inputMode="numeric"
            data-testid="address-zip"
          />
        </div>
      </div>
    </div>
  );
}
