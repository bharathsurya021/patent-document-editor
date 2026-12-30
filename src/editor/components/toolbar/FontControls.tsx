'use client';

import type { Editor } from '@tiptap/core';
import { useState } from 'react';
import { FONT_SIZES, FONTS, fontStack, normalizeFontSize } from '../../fonts';
import { Menu, type MenuItem } from '../ui/Menu';
import type { ToolbarState } from './toolbarState';

interface FontControlsProps {
  editor: Editor;
  state: ToolbarState;
  disabled: boolean;
}

export function FontControls({ editor, state, disabled }: FontControlsProps) {
  const { family, size } = state.font;
  const families = [...FONTS.map((font) => font.name)];
  // An imported document may use a font that is not on the list.
  for (const name of [state.documentFont.family, family]) if (name && !families.includes(name)) families.push(name);

  const familyItems = families.sort((a, b) => a.localeCompare(b)).map(
    (name): MenuItem => ({
      id: name,
      label: name,
      fontFamily: fontStack(name),
      checked: name === family,
      onSelect: () => void editor.chain().focus().setFontFamily(name).run(),
    }),
  );
  const setSize = (value: number) => editor.chain().focus(null, { scrollIntoView: false }).setFontSize(value).run();
  const sizeItems = FONT_SIZES.map(
    (value): MenuItem => ({ id: String(value), label: String(value), checked: value === size, onSelect: () => void setSize(value) }),
  );

  return (
    <>
      <Menu
        className="aie-toolbar__font"
        label={`Font: ${family ?? 'several'}`}
        trigger={<span>{family ?? ''}</span>}
        items={familyItems}
        disabled={disabled}
      />
      <div className="aie-toolbar__size">
        {/* A new key drops a half-typed number when the selection changes. */}
        <SizeInput key={size ?? 'several'} size={size} disabled={disabled} onSubmit={setSize} onCancel={() => editor.commands.focus()} />
        <Menu label="Font sizes" trigger={<span />} items={sizeItems} disabled={disabled} />
      </div>
    </>
  );
}

interface SizeInputProps {
  size: number | null;
  disabled: boolean;
  onSubmit: (size: number) => void;
  onCancel: () => void;
}

function SizeInput({ size, disabled, onSubmit, onCancel }: SizeInputProps) {
  const initial = size === null ? '' : String(size);
  const [draft, setDraft] = useState(initial);
  return (
    <input
      type="text"
      inputMode="decimal"
      aria-label="Font size"
      title="Font size"
      autoComplete="off"
      maxLength={5}
      disabled={disabled}
      value={draft}
      onChange={(event) => setDraft(event.target.value)}
      onFocus={(event) => event.target.select()}
      onBlur={() => setDraft(initial)}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          onCancel();
        } else if (event.key === 'Enter') {
          event.preventDefault();
          const next = normalizeFontSize(draft.trim().replace(',', '.'));
          if (next === null) setDraft(initial);
          else onSubmit(next);
        }
        // Left, right, Home and End move within the number until it is left.
        const { selectionStart, selectionEnd, value } = event.currentTarget;
        const isEdge =
          (event.key === 'ArrowLeft' && selectionEnd === 0) || (event.key === 'ArrowRight' && selectionStart === value.length);
        if (!isEdge) event.stopPropagation();
      }}
    />
  );
}
