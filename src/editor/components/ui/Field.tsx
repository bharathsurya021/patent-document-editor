'use client';

import { useId, type ReactNode } from 'react';

export interface FieldControlProps {
  id: string;
  'aria-describedby': string | undefined;
  'aria-invalid': true | undefined;
}

export interface FieldProps {
  label: string;
  hint?: ReactNode;
  error?: string | null;
  className?: string;
  /** Spread the given props on the control, which usually has class `aie-input`. */
  children: (control: FieldControlProps) => ReactNode;
}

/** Label, hint and error message wired to one form control. */
export function Field({ label, hint, error, className = '', children }: FieldProps) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy = [error && errorId, hint && hintId].filter(Boolean).join(' ');
  return (
    <div className={`aie-field ${className}`.trim()}>
      <label className="aie-field__label" htmlFor={id}>
        {label}
      </label>
      {children({
        id,
        'aria-describedby': describedBy || undefined,
        'aria-invalid': error ? true : undefined,
      })}
      {hint && (
        <p id={hintId} className="aie-field__hint">
          {hint}
        </p>
      )}
      <FormError id={errorId}>{error}</FormError>
    </div>
  );
}

/** Announced when its text appears, so keep it mounted. */
export function FormError({ id, children }: { id?: string; children?: ReactNode }) {
  return (
    <p id={id} className="aie-field__error" role="alert">
      {children}
    </p>
  );
}
