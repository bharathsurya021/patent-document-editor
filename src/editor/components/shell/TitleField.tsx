'use client';

import { useRef, useState, type RefObject } from 'react';

const MAX_LENGTH = 200;

interface TitleFieldProps {
  title: string;
  onChange: (title: string) => void;
  inputRef: RefObject<HTMLInputElement | null>;
}

/** The document's name, edited in place. Enter or leaving the field keeps it, Escape does not. */
export function TitleField({ title, onChange, inputRef }: TitleFieldProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const cancelled = useRef(false);
  const value = draft ?? title;

  const commit = () => {
    const next = value.trim().replace(/\s+/g, ' ');
    if (!cancelled.current && next && next !== title) onChange(next);
    cancelled.current = false;
    setDraft(null);
  };

  return (
    // The hidden copy of the text makes the field as wide as its content.
    <span className="aie-header__title aie-title-field" data-value={value}>
      <input
        ref={inputRef}
        type="text"
        size={1}
        aria-label="Document name"
        title="Rename"
        autoComplete="off"
        maxLength={MAX_LENGTH}
        value={value}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'Enter' || event.key === 'Escape') {
            event.preventDefault();
            cancelled.current = event.key === 'Escape';
            event.currentTarget.blur();
          } else if ((event.ctrlKey || event.metaKey) && event.key === 's') {
            commit();
          }
        }}
      />
    </span>
  );
}
