import { useEffect, useRef } from 'react';

export function dismissKeyboard() {
  const field = document.activeElement;
  if (field instanceof HTMLElement) field.blur();
}

function focusableFields(form: HTMLFormElement): HTMLElement[] {
  return [...form.querySelectorAll<HTMLElement>('input, select, textarea')].filter((field) => {
    if (field instanceof HTMLInputElement && (field.type === 'hidden' || field.type === 'submit' || field.type === 'button')) return false;
    return !field.hasAttribute('disabled');
  });
}

export function onFormKeyDown(event: React.KeyboardEvent<HTMLFormElement>) {
  if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
  const target = event.target;
  if (target instanceof HTMLTextAreaElement) return;
  if (!(target instanceof HTMLInputElement) && !(target instanceof HTMLSelectElement)) return;
  if (target instanceof HTMLInputElement && (target.type === 'checkbox' || target.type === 'radio' || target.type === 'submit' || target.type === 'button')) return;
  const fields = focusableFields(event.currentTarget);
  const index = fields.indexOf(target);
  if (index < 0) return;
  event.preventDefault();
  const next = fields[index + 1];
  if (next) next.focus();
  else event.currentTarget.requestSubmit();
}

export function FormActions({
  label,
  disabled = false,
  onDone,
  showDone = true,
}: {
  label: string;
  disabled?: boolean;
  onDone?: () => void;
  showDone?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const form = ref.current?.closest('form');
    if (!form) return;
    const fields = focusableFields(form);
    fields.forEach((field, index) => {
      if (field instanceof HTMLInputElement) field.enterKeyHint = index === fields.length - 1 ? 'go' : 'next';
    });
  }, [label]);
  return (
    <div className="form-actions" ref={ref}>
      {showDone ? (
        <button
          type="button"
          className="btn btn-ghost"
          onClick={() => {
            dismissKeyboard();
            onDone?.();
          }}
        >
          Done
        </button>
      ) : null}
      <button className="btn" type="submit" disabled={disabled}>
        {label}
      </button>
    </div>
  );
}
