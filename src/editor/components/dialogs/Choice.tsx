'use client';

import { useId } from 'react';

export interface ChoiceProps<T extends string> {
  legend: string;
  value: T;
  options: ReadonlyArray<{ value: T; label: string }>;
  onChange: (value: T) => void;
}

/** A row of radio buttons drawn as one segmented control. */
export function Choice<T extends string>({ legend, value, options, onChange }: ChoiceProps<T>) {
  const name = useId();
  return (
    <fieldset className="aie-choice">
      <legend className="aie-field__label">{legend}</legend>
      <div className="aie-choice__options">
        {options.map((option) => (
          <label key={option.value} className="aie-choice__option">
            <input
              type="radio"
              name={name}
              checked={option.value === value}
              onChange={() => onChange(option.value)}
            />
            <span>{option.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
