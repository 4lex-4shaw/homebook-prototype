import { useEffect, useId, useState } from 'react';

export type PasswordPurpose = 'sign-in' | 'create' | 'setup';

/** Setup and create-account start visible. Sign-in starts hidden. */
export function passwordEntry(purpose: PasswordPurpose): {
  revealed: boolean;
  autoComplete: 'new-password' | 'current-password';
} {
  if (purpose === 'sign-in') return { revealed: false, autoComplete: 'current-password' };
  return { revealed: true, autoComplete: 'new-password' };
}

export function passwordToggleState(visible: boolean): {
  type: 'text' | 'password';
  label: 'Show password' | 'Hide password';
  pressed: boolean;
} {
  if (visible) return { type: 'text', label: 'Hide password', pressed: true };
  return { type: 'password', label: 'Show password', pressed: false };
}

export function flipPasswordVisible(visible: boolean): boolean {
  return !visible;
}

export function PasswordField({
  label,
  value,
  onChange,
  autoComplete,
  revealed = false,
  required = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete: 'new-password' | 'current-password';
  revealed?: boolean;
  required?: boolean;
}) {
  const id = useId();
  const [visible, setVisible] = useState(revealed);
  useEffect(() => {
    setVisible(revealed);
  }, [revealed]);
  const toggle = passwordToggleState(visible);
  return (
    <div className="field">
      <label className="field-label" htmlFor={id}>{label}</label>
      <div className="password-field">
        <input
          id={id}
          name={autoComplete}
          type={toggle.type}
          value={value}
          autoComplete={autoComplete}
          required={required}
          spellCheck={false}
          autoCapitalize="none"
          autoCorrect="off"
          data-testid="password-input"
          onChange={(event) => onChange(event.target.value)}
        />
        <button
          className="btn btn-ghost password-toggle"
          type="button"
          aria-label={toggle.label}
          aria-pressed={toggle.pressed}
          aria-controls={id}
          data-testid="password-toggle"
          onClick={() => setVisible(flipPasswordVisible)}
        >
          {visible ? 'Hide' : 'Show'}
        </button>
      </div>
    </div>
  );
}
