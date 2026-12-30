'use client';

import type { Editor } from '@tiptap/core';
import type { EditorFeatures } from '../../types';
import { editItems, formatItems, insertItems } from '../toolbar/menus';
import { readToolbarState } from '../toolbar/toolbarState';
import { Dialog } from '../ui/Dialog';
import type { MenuItem } from '../ui/Menu';
import { formatShortcut } from '../ui/shortcut';

interface ShortcutsDialogProps {
  editor: Editor;
  features: EditorFeatures;
  fileItems: MenuItem[];
  viewItems: MenuItem[];
  onClose: () => void;
}

interface Section {
  title: string;
  rows: Array<{ label: string; shortcut: string }>;
}

/** Lists what the menus offer, so it cannot disagree with them, plus the keys that have no menu item. */
export function ShortcutsDialog({ editor, features, fileItems, viewItems, onClose }: ShortcutsDialogProps) {
  const context = { editor, features, state: readToolbarState(editor), onOpenDialog: () => {} };
  const format = formatItems(context);
  const sections: Section[] = [
    { title: 'Document', rows: rowsOf([...fileItems, ...viewItems]) },
    { title: 'Edit', rows: rowsOf(editItems(context)) },
    ...format.filter((item) => item.submenu).map((item) => ({ title: item.label, rows: rowsOf(item.submenu ?? []) })),
    { title: 'Insert and clear', rows: rowsOf([...insertItems(context, []), ...format]) },
    {
      title: 'While typing',
      rows: [
        { label: 'New line in the same paragraph', shortcut: 'Shift+Enter' },
        ...(features.lists
          ? [
              { label: 'List: one level deeper', shortcut: 'Tab' },
              { label: 'List: one level up', shortcut: 'Shift+Tab' },
            ]
          : []),
        ...(features.tables ? [{ label: 'Table: next cell', shortcut: 'Tab' }] : []),
      ],
    },
  ].filter(({ rows }) => rows.length > 0);

  return (
    <Dialog title="Keyboard shortcuts" className="aie-shortcuts" onClose={onClose}>
      {sections.map(({ title, rows }) => (
        <section key={title}>
          <h3>{title}</h3>
          <dl>
            {rows.map(({ label, shortcut }) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>
                  <kbd className="aie-kbd">{formatShortcut(shortcut)}</kbd>
                </dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </Dialog>
  );
}

function rowsOf(items: MenuItem[]): Section['rows'] {
  return items.flatMap(({ label, shortcut }) => (shortcut ? [{ label: label.replace(/…$/, ''), shortcut }] : []));
}
