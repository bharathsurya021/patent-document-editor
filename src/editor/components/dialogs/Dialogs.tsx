'use client';

import type { Editor } from '@tiptap/core';
import type { EditorFeatures, ImageUploadResult } from '../../types';
import type { MenuItem } from '../ui/Menu';
import { DocumentFontDialog } from './DocumentFontDialog';
import { ImageDialog } from './ImageDialog';
import { LinkDialog } from './LinkDialog';
import { MathDialog } from './MathDialog';
import { NumberingDialog } from './NumberingDialog';
import { SaveVersionDialog } from './SaveVersionDialog';
import { ShortcutsDialog } from './ShortcutsDialog';
import { SymbolDialog } from './SymbolDialog';
import { TableDialog } from './TableDialog';

export type DialogRequest =
  | { type: 'link' }
  | { type: 'image' }
  /** With `pos`, edits the formula at that position. */
  | { type: 'math'; pos?: number; latex?: string; display?: boolean }
  | { type: 'numbering' }
  | { type: 'symbol' }
  | { type: 'table' }
  | { type: 'documentFont' }
  | { type: 'saveVersion' }
  | { type: 'shortcuts' };

export interface DialogsProps {
  editor: Editor;
  /** The dialog to show, or null for none. */
  request: DialogRequest | null;
  onClose: () => void;
  features: EditorFeatures;
  /** Listed among the shortcuts. */
  fileItems: MenuItem[];
  viewItems: MenuItem[];
  /** Without it, images can only be added by URL. */
  onImageUpload?: (file: File) => Promise<ImageUploadResult>;
  onSaveVersion: (name: string) => Promise<void>;
  /** For failures that leave no dialog open to show them in. */
  onError: (message: string) => void;
}

export function Dialogs({
  editor,
  request,
  onClose,
  features,
  fileItems,
  viewItems,
  onImageUpload,
  onSaveVersion,
  onError,
}: DialogsProps) {
  if (!request) return null;
  const common = { editor, onClose };
  switch (request.type) {
    case 'link':
      return <LinkDialog {...common} />;
    case 'image':
      return <ImageDialog {...common} onImageUpload={onImageUpload} />;
    case 'math':
      return (
        <MathDialog
          key={request.pos}
          {...common}
          pos={request.pos}
          initialLatex={request.latex}
          initialDisplay={request.display}
        />
      );
    case 'numbering':
      return <NumberingDialog {...common} />;
    case 'symbol':
      return <SymbolDialog {...common} onError={onError} />;
    case 'table':
      return <TableDialog {...common} />;
    case 'documentFont':
      return <DocumentFontDialog {...common} />;
    case 'saveVersion':
      return <SaveVersionDialog onSave={onSaveVersion} onClose={onClose} />;
    case 'shortcuts':
      return <ShortcutsDialog {...common} features={features} fileItems={fileItems} viewItems={viewItems} />;
  }
}
