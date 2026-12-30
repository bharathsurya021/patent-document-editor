'use client';

import type { Editor } from '@tiptap/core';
import { useState } from 'react';
import { Field } from '../ui/Field';
import { FormDialog } from './FormDialog';
import { insertAfterSelection } from '../../extensions/insertion';
import { parseWholeNumber } from './parseWholeNumber';

const MAX_ROWS = 100;
const MAX_COLUMNS = 20;

interface TableDialogProps {
  editor: Editor;
  onClose: () => void;
}

export function TableDialog({ editor, onClose }: TableDialogProps) {
  const [rows, setRows] = useState('3');
  const [columns, setColumns] = useState('3');
  const [withHeaderRow, setWithHeaderRow] = useState(true);
  const [showErrors, setShowErrors] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const rowCount = parseWholeNumber(rows, 1, MAX_ROWS);
  const columnCount = parseWholeNumber(columns, 1, MAX_COLUMNS);

  const submit = () => {
    if (rowCount === null || columnCount === null) {
      setShowErrors(true);
      return;
    }
    const inserted = insertAfterSelection(editor, 'block')
      .insertTable({ rows: rowCount, cols: columnCount, withHeaderRow })
      .run();
    if (inserted) onClose();
    else setError('A table cannot be placed here. Close this and move the cursor to a paragraph.');
  };

  return (
    <FormDialog
      title="Insert table"
      submitLabel="Insert table"
      onSubmit={submit}
      onClose={onClose}
      error={error}
    >
      <div className="aie-form__row">
        <Field
          label="Rows"
          error={showErrors && rowCount === null ? `Enter 1 to ${MAX_ROWS}.` : null}
        >
          {(control) => (
            <input
              {...control}
              className="aie-input"
              type="number"
              min={1}
              max={MAX_ROWS}
              value={rows}
              onChange={(event) => setRows(event.target.value)}
            />
          )}
        </Field>
        <Field
          label="Columns"
          error={showErrors && columnCount === null ? `Enter 1 to ${MAX_COLUMNS}.` : null}
        >
          {(control) => (
            <input
              {...control}
              className="aie-input"
              type="number"
              min={1}
              max={MAX_COLUMNS}
              value={columns}
              onChange={(event) => setColumns(event.target.value)}
            />
          )}
        </Field>
      </div>
      <label className="aie-check">
        <input
          type="checkbox"
          checked={withHeaderRow}
          onChange={(event) => setWithHeaderRow(event.target.checked)}
        />
        <span>First row is a header</span>
      </label>
    </FormDialog>
  );
}
