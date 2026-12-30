'use client';

import { useState } from 'react';
import { Field } from '../ui/Field';
import { FormDialog } from './FormDialog';

interface SaveVersionDialogProps {
  onSave: (name: string) => Promise<void>;
  onClose: () => void;
}

export function SaveVersionDialog({ onSave, onClose }: SaveVersionDialogProps) {
  const [name, setName] = useState('');
  const [nameError, setNameError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    if (!name.trim()) return setNameError('Enter a name.');
    setSaving(true);
    setError(null);
    try {
      await onSave(name.trim());
      onClose();
    } catch (cause) {
      setError(cause instanceof Error && cause.message ? cause.message : 'The version could not be saved.');
      setSaving(false);
    }
  };

  return (
    <FormDialog
      title="Save version"
      submitLabel={saving ? 'Saving…' : 'Save version'}
      onSubmit={() => void submit()}
      onClose={onClose}
      error={error}
      busy={saving}
    >
      <Field label="Name" hint="Keeps the text as it is now, so that you can return to it." error={nameError}>
        {(control) => (
          <input
            {...control}
            data-autofocus
            className="aie-input"
            type="text"
            autoComplete="off"
            maxLength={100}
            placeholder="Sent to client"
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              setNameError(null);
            }}
          />
        )}
      </Field>
    </FormDialog>
  );
}
