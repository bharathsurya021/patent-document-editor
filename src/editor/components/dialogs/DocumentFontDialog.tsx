'use client';

import type { Editor } from '@tiptap/core';
import { useState } from 'react';
import { documentFont, FONTS, fontStack, normalizeFontSize } from '../../fonts';
import { Field } from '../ui/Field';
import { FormDialog } from './FormDialog';

interface DocumentFontDialogProps {
  editor: Editor;
  onClose: () => void;
}

const MIN = 1;
const MAX = 400;

export function DocumentFontDialog({ editor, onClose }: DocumentFontDialogProps) {
  const [initial] = useState(() => documentFont(editor.state.doc.attrs));
  const [family, setFamily] = useState(initial.family);
  const [size, setSize] = useState(String(initial.size));
  const [everywhere, setEverywhere] = useState(false);
  const points = normalizeFontSize(size);
  const names = FONTS.map((font) => font.name);
  if (!names.includes(initial.family)) names.push(initial.family);

  const submit = () => {
    if (points === null) return;
    editor.chain().focus().setDocumentFont({ family, size: points }, { everywhere }).run();
    onClose();
  };

  return (
    <FormDialog title="Document font" submitLabel="Apply" onSubmit={submit} onClose={onClose}>
      <p className="aie-font-preview" style={{ fontFamily: fontStack(family), fontSize: `${Math.min(points ?? initial.size, 36)}pt` }}>
        The quick brown fox
      </p>
      <div className="aie-form__row">
        <Field label="Font">
          {(control) => (
            <select {...control} className="aie-input" value={family} onChange={(event) => setFamily(event.target.value)}>
              {names.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
          )}
        </Field>
        <Field label="Size" error={points === null ? `Enter ${MIN} to ${MAX}.` : null}>
          {(control) => (
            <input
              {...control}
              className="aie-input"
              type="number"
              min={MIN}
              max={MAX}
              step={0.5}
              value={size}
              onChange={(event) => setSize(event.target.value)}
            />
          )}
        </Field>
      </div>
      <label className="aie-check">
        <input type="checkbox" checked={everywhere} onChange={(event) => setEverywhere(event.target.checked)} />
        <span>
          Also change text that has its own font or size
          <span className="aie-field__hint aie-origin__reason">Headings keep their larger sizes, in proportion.</span>
        </span>
      </label>
    </FormDialog>
  );
}
