'use client';

import { useId, type ReactNode } from 'react';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { FormError } from '../ui/Field';

export interface FormDialogProps {
  title: string;
  submitLabel: string;
  onSubmit: () => void;
  onClose: () => void;
  children: ReactNode;
  /** A failure that belongs to no single field. */
  error?: string | null;
  busy?: boolean;
  /** Placed at the start of the footer, away from the main actions. */
  secondaryAction?: ReactNode;
}

/** A dialog around one form. Enter in any field submits it. */
export function FormDialog({
  title,
  submitLabel,
  onSubmit,
  onClose,
  children,
  error,
  busy = false,
  secondaryAction,
}: FormDialogProps) {
  const formId = useId();
  return (
    <Dialog
      title={title}
      onClose={onClose}
      footer={
        <>
          {secondaryAction}
          <span className="aie-dialog__spacer" />
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" form={formId} variant="primary" aria-disabled={busy || undefined}>
            {submitLabel}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        className="aie-form"
        noValidate
        onKeyDown={(event) => {
          // Browsers submit on Enter from every field but a select.
          if (event.key === 'Enter' && event.target instanceof HTMLSelectElement) {
            event.preventDefault();
            event.currentTarget.requestSubmit();
          }
        }}
        onSubmit={(event) => {
          event.preventDefault();
          // Portalled or nested forms of the host must not react.
          event.stopPropagation();
          if (!busy) onSubmit();
        }}
      >
        {children}
        <FormError>{error}</FormError>
      </form>
    </Dialog>
  );
}
