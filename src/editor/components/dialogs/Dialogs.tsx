'use client';

import type { Editor } from '@tiptap/core';
import type { ImageUploadResult } from '../../types';
import { ImageDialog } from './ImageDialog';
import { LinkDialog } from './LinkDialog';
import { MathDialog } from './MathDialog';
import { NumberingDialog } from './NumberingDialog';
import { SymbolDialog } from './SymbolDialog';
import { TableDialog } from './TableDialog';

export type DialogRequest =
  | { type: 'link' }
  | { type: 'image' }
  /** With `pos`, edits the formula at that position. */
  | { type: 'math'; pos?: number; latex?: string; display?: boolean }
  | { type: 'numbering' }
  | { type: 'symbol' }
  | { type: 'table' };

export interface DialogsProps {
  editor: Editor;
  /** The dialog to show, or null for none. */
  request: DialogRequest | null;
  onClose: () => void;
  /** Without it, images can only be added by URL. */
  onImageUpload?: (file: File) => Promise<ImageUploadResult>;
  /** For failures that leave no dialog open to show them in. */
  onError: (message: string) => void;
}

export function Dialogs({ editor, request, onClose, onImageUpload, onError }: DialogsProps) {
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
  }
}
