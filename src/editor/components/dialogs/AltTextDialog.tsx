'use client';

import type { Editor } from '@tiptap/core';
import { useState } from 'react';
import { Field } from '../ui/Field';
import { FormDialog } from './FormDialog';

interface AltTextDialogProps {
  editor: Editor;
  onClose: () => void;
}

/** Edits the alt text of the figure that is selected or holds the cursor. */
export function AltTextDialog({ editor, onClose }: AltTextDialogProps) {
  const [alt, setAlt] = useState<string>(() => editor.getAttributes('figure').alt ?? '');
  return (
    <FormDialog
      title="Alt text"
      submitLabel="Save"
      onClose={onClose}
      onSubmit={() => {
        editor.chain().focus().updateFigure({ alt: alt.trim() }).run();
        onClose();
      }}
    >
      <Field
        label="Description"
        hint="Describes the image for people who cannot see it. Leave empty if it is only decorative."
      >
        {(control) => (
          <input
            {...control}
            data-autofocus
            className="aie-input"
            autoComplete="off"
            value={alt}
            onChange={(event) => setAlt(event.target.value)}
          />
        )}
      </Field>
    </FormDialog>
  );
}
