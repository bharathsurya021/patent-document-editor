'use client';

import type { Editor } from '@tiptap/core';
import { useState } from 'react';
import { normalizeLink } from '../../urls';
import { Button } from '../ui/Button';
import { Field } from '../ui/Field';
import { FormDialog } from './FormDialog';
import { applyLink, findLinkTarget, removeLink } from './linkTarget';

interface LinkDialogProps {
  editor: Editor;
  onClose: () => void;
}

export function LinkDialog({ editor, onClose }: LinkDialogProps) {
  const [target] = useState(() => findLinkTarget(editor));
  const [url, setUrl] = useState(target.href);
  const [text, setText] = useState(target.text);
  const [urlError, setUrlError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const isEditing = target.href !== '';

  const submit = () => {
    const href = normalizeLink(url);
    if (!href) {
      setUrlError(
        url.trim()
          ? 'Enter a web address, email address or phone link, such as example.com or tel:+15550100.'
          : 'Enter an address.',
      );
      return;
    }
    if (!applyLink(editor, target, href, text.trim() ? text : url.trim())) {
      setError('Links are not allowed in code. Close this and place the cursor in normal text.');
      return;
    }
    onClose();
  };

  return (
    <FormDialog
      title={isEditing ? 'Edit link' : 'Add link'}
      submitLabel={isEditing ? 'Save' : 'Add link'}
      onSubmit={submit}
      onClose={onClose}
      error={error}
      secondaryAction={
        isEditing && (
          <Button
            variant="ghost"
            onClick={() => {
              removeLink(editor, target);
              onClose();
            }}
          >
            Remove link
          </Button>
        )
      }
    >
      <Field label="Address" error={urlError}>
        {(control) => (
          <input
            {...control}
            data-autofocus
            className="aie-input"
            type="text"
            inputMode="url"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="https://example.com"
            value={url}
            onChange={(event) => {
              setUrl(event.target.value);
              setUrlError(null);
            }}
          />
        )}
      </Field>
      {target.canEditText && (
        <Field label="Text" hint="Leave empty to show the address.">
          {(control) => (
            <input
              {...control}
              className="aie-input"
              type="text"
              autoComplete="off"
              value={text}
              onChange={(event) => setText(event.target.value)}
            />
          )}
        </Field>
      )}
    </FormDialog>
  );
}
