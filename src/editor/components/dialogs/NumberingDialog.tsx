'use client';

import type { Editor } from '@tiptap/core';
import { useId, useState } from 'react';
import { activeOrderedList } from '../../extensions/numberedList';
import {
  concreteStyle,
  DEFAULT_NUMBERING,
  formatLabel,
  MAX_PAD,
  MAX_START,
  type NumberingAttrs,
  type NumberStyle,
} from '../../numbering/numbering';
import { Field } from '../ui/Field';
import { FormDialog } from './FormDialog';
import { earlierList, listDepth } from './numberingSource';
import { parseWholeNumber } from './parseWholeNumber';

const AFFIX_MAX_LENGTH = 12;
const PREVIEW_COUNT = 4;

const STYLES: ReadonlyArray<{ value: NumberStyle; label: string }> = [
  { value: 'auto', label: 'Automatic by level (1, a, i)' },
  { value: 'decimal', label: '1, 2, 3' },
  { value: 'lower-alpha', label: 'a, b, c' },
  { value: 'upper-alpha', label: 'A, B, C' },
  { value: 'lower-roman', label: 'i, ii, iii' },
  { value: 'upper-roman', label: 'I, II, III' },
];

interface NumberingDialogProps {
  editor: Editor;
  onClose: () => void;
}

export function NumberingDialog({ editor, onClose }: NumberingDialogProps) {
  const [context] = useState(() => ({
    initial: activeOrderedList(editor.state)?.attrs ?? DEFAULT_NUMBERING,
    earlier: earlierList(editor.state),
    depth: Math.max(0, listDepth(editor.state) - 1),
  }));
  const { initial, earlier, depth } = context;

  const [format, setFormat] = useState({
    numStyle: initial.numStyle,
    prefix: initial.prefix,
    suffix: initial.suffix,
  });
  const [pad, setPad] = useState(String(initial.pad || 1));
  const [start, setStart] = useState(String(initial.start));
  const [continued, setContinued] = useState(initial.continued && earlier !== null);
  const [formatTouched, setFormatTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const originName = useId();
  const reasonId = useId();

  const isDecimal = concreteStyle(format.numStyle, depth) === 'decimal';
  const digits = parseWholeNumber(pad, 1, MAX_PAD);
  const startNumber = parseWholeNumber(start, 0, MAX_START);
  const attrs: NumberingAttrs = {
    ...format,
    pad: digits === null || digits === 1 ? 0 : digits,
    start: startNumber ?? initial.start,
    continued,
  };
  const first = continued && earlier ? earlier.next : attrs.start;
  const labels = Array.from({ length: PREVIEW_COUNT }, (_, i) => formatLabel(first + i, attrs, depth));

  const changeFormat = (change: Partial<typeof format>) => {
    setFormat((current) => ({ ...current, ...change }));
    setFormatTouched(true);
  };

  const chooseContinue = () => {
    setContinued(true);
    // A continuation normally looks like the list it continues.
    if (!earlier || formatTouched) return;
    const { numStyle, prefix, suffix } = earlier.attrs;
    setFormat({ numStyle, prefix, suffix });
    setPad(String(earlier.attrs.pad || 1));
  };

  const submit = () => {
    if ((isDecimal && digits === null) || (!continued && startNumber === null)) return;
    if (editor.chain().focus().setNumbering(attrs).run()) onClose();
    else setError('A numbered list cannot start here. Close this and move the cursor to a paragraph.');
  };

  return (
    <FormDialog
      title="Custom numbering"
      submitLabel="Apply"
      onSubmit={submit}
      onClose={onClose}
      error={error}
    >
      <div className="aie-num-preview" role="group" aria-label="Preview">
        {labels.map((label, index) => (
          <div key={index} className="aie-num-preview__row">
            <span className="aie-num-preview__label">{label}</span>
            <span className="aie-num-preview__line" aria-hidden="true" />
          </div>
        ))}
      </div>
      <Field label="Number style">
        {(control) => (
          <select
            {...control}
            className="aie-input"
            value={format.numStyle}
            onChange={(event) => changeFormat({ numStyle: event.target.value as NumberStyle })}
          >
            {STYLES.map((style) => (
              <option key={style.value} value={style.value}>
                {style.label}
              </option>
            ))}
          </select>
        )}
      </Field>
      <div className="aie-form__row">
        <Field label="Before number">
          {(control) => (
            <input
              {...control}
              className="aie-input aie-input--code"
              maxLength={AFFIX_MAX_LENGTH}
              autoComplete="off"
              value={format.prefix}
              onChange={(event) => changeFormat({ prefix: event.target.value })}
            />
          )}
        </Field>
        <Field label="After number">
          {(control) => (
            <input
              {...control}
              className="aie-input aie-input--code"
              maxLength={AFFIX_MAX_LENGTH}
              autoComplete="off"
              value={format.suffix}
              onChange={(event) => changeFormat({ suffix: event.target.value })}
            />
          )}
        </Field>
        <Field
          label="Digits"
          hint={isDecimal ? undefined : 'Only for 1, 2, 3'}
          error={isDecimal && digits === null ? `Enter 1 to ${MAX_PAD}.` : null}
        >
          {(control) => (
            <input
              {...control}
              className="aie-input"
              type="number"
              min={1}
              max={MAX_PAD}
              disabled={!isDecimal}
              value={pad}
              onChange={(event) => {
                setPad(event.target.value);
                setFormatTouched(true);
              }}
            />
          )}
        </Field>
      </div>
      <fieldset className="aie-origin">
        <legend className="aie-field__label">First number</legend>
        <div className="aie-origin__option">
          <label className="aie-check">
            <input
              type="radio"
              name={originName}
              checked={!continued}
              onChange={() => setContinued(false)}
            />
            <span>Start at</span>
          </label>
          <input
            className="aie-input aie-origin__start"
            type="number"
            aria-label="Start at number"
            aria-invalid={!continued && startNumber === null ? true : undefined}
            min={0}
            max={MAX_START}
            value={start}
            onFocus={() => setContinued(false)}
            onChange={(event) => setStart(event.target.value)}
          />
          {!continued && startNumber === null && (
            <span className="aie-field__error" role="alert">
              Enter a whole number, 0 or more.
            </span>
          )}
        </div>
        <label className="aie-check">
          <input
            type="radio"
            name={originName}
            disabled={!earlier}
            aria-describedby={reasonId}
            checked={continued}
            onChange={chooseContinue}
          />
          <span>
            Continue previous list
            <span id={reasonId} className="aie-field__hint aie-origin__reason">
              {earlier
                ? `The previous list ends at ${earlier.lastLabel}`
                : 'There is no earlier numbered list at this level.'}
            </span>
          </span>
        </label>
      </fieldset>
    </FormDialog>
  );
}
