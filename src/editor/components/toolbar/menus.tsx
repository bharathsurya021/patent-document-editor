import type { ChainedCommands, Editor } from '@tiptap/core';
import {
  Image as ImageIcon,
  Link,
  Minus,
  Omega,
  Sigma,
  SeparatorHorizontal,
  SquareSigma,
  Redo2,
  Table,
  TextAlignCenter,
  TextAlignEnd,
  TextAlignJustify,
  TextAlignStart,
  TextSelect,
  Trash2,
  Undo2,
} from 'lucide-react';
import type { NumberingAttrs } from '../../numbering/numbering';
import type { EditorFeatures, InsertAction } from '../../types';
import type { DialogRequest } from '../dialogs/Dialogs';
import {
  BLOCK_STYLE_SHORTCUTS,
  CLEAR_FORMATTING_SHORTCUT,
  clearFormatting,
  setBlockStyle,
  type BlockStyle,
} from '../../extensions/blockStyle';
import { FONT_SIZE_SHORTCUTS } from '../../extensions/fontStyle';
import { PARAGRAPH_NUMBERING } from '../../extensions/bulkNumbering';
import { insertAfterSelection } from '../../extensions/insertion';
import type { MenuItem } from '../ui/Menu';
import type { Alignment, ToolbarState } from './toolbarState';

export interface MenuContext {
  editor: Editor;
  features: EditorFeatures;
  state: ToolbarState;
  onOpenDialog: (request: DialogRequest) => void;
}

export const BLOCK_STYLE_LABELS: Record<BlockStyle, string> = {
  paragraph: 'Normal text',
  numbered: 'Numbered paragraph',
  heading1: 'Heading 1',
  heading2: 'Heading 2',
  heading3: 'Heading 3',
  heading4: 'Heading 4',
  quote: 'Quote',
  code: 'Code block',
};

export function blockStyleItems({ editor, features, state }: MenuContext): MenuItem[] {
  const styles: BlockStyle[] = [
    'paragraph',
    ...(features.lists ? (['numbered'] as const) : []),
    ...(features.headings ? (['heading1', 'heading2', 'heading3', 'heading4'] as const) : []),
    ...(features.quotes ? (['quote'] as const) : []),
    ...(features.code ? (['code'] as const) : []),
  ];
  if (styles.length === 1) return [];
  return styles.map((style) => ({
    id: style,
    label: BLOCK_STYLE_LABELS[style],
    shortcut: BLOCK_STYLE_SHORTCUTS[style],
    checked: state.blockStyle === style,
    disabled: style === 'numbered' && (state.inTable || state.context === 'figure'),
    onSelect: () => void setBlockStyle(editor, style),
  }));
}

const NUMBERING_PRESETS: ReadonlyArray<{ label: string } & Partial<NumberingAttrs>> = [
  { label: '1. 2. 3.', numStyle: 'decimal', prefix: '', suffix: '.', pad: 0 },
  { label: '1) 2) 3)', numStyle: 'decimal', prefix: '', suffix: ')', pad: 0 },
  { label: '(a) (b) (c)', numStyle: 'lower-alpha', prefix: '(', suffix: ')', pad: 0 },
  { label: 'i. ii. iii.', numStyle: 'lower-roman', prefix: '', suffix: '.', pad: 0 },
];

export function numberingItems({ editor, state, onOpenDialog }: MenuContext): MenuItem[] {
  return [
    ...NUMBERING_PRESETS.map(({ label, ...attrs }) => ({
      id: label,
      label,
      onSelect: () => void editor.chain().focus().setNumbering(attrs).run(),
    })),
    {
      id: 'paragraphs',
      label: '[0001] [0002]',
      onSelect: () => {
        const chain = editor.chain().focus();
        // In a list this formats the list, as the other presets do.
        void (state.list ? chain.setNumbering(PARAGRAPH_NUMBERING) : chain.setNumberedParagraph()).run();
      },
    },
    {
      id: 'continue',
      label: 'Continue previous list',
      separatorBefore: true,
      disabled: !state.canContinue,
      onSelect: () => void editor.chain().focus().continueNumbering().run(),
    },
    {
      id: 'restart',
      label: 'Restart at 1',
      disabled: !state.canRestart,
      onSelect: () => void editor.chain().focus().restartNumbering(1).run(),
    },
    {
      id: 'custom',
      label: 'Custom numbering…',
      separatorBefore: true,
      onSelect: () => onOpenDialog({ type: 'numbering' }),
    },
  ];
}

export function insertItems(
  { editor, features, state, onOpenDialog }: MenuContext,
  insertActions: InsertAction[],
): MenuItem[] {
  const items: Array<MenuItem | false> = [
    features.tables && {
      id: 'table',
      label: 'Table…',
      icon: <Table />,
      // Nested tables cannot be merged, resized or exported dependably.
      disabled: state.inTable,
      onSelect: () => onOpenDialog({ type: 'table' }),
    },
    features.images && {
      id: 'image',
      label: 'Image…',
      icon: <ImageIcon />,
      onSelect: () => onOpenDialog({ type: 'image' }),
    },
    features.links && {
      id: 'link',
      label: 'Link…',
      icon: <Link />,
      shortcut: 'Mod+K',
      onSelect: () => onOpenDialog({ type: 'link' }),
    },
    features.math && {
      id: 'inline-math',
      label: 'Formula in text…',
      icon: <Sigma />,
      onSelect: () => onOpenDialog({ type: 'math', display: false }),
    },
    features.math && {
      id: 'block-math',
      label: 'Formula on its own line…',
      icon: <SquareSigma />,
      onSelect: () => onOpenDialog({ type: 'math', display: true }),
    },
    features.symbols && {
      id: 'symbol',
      label: 'Symbol…',
      icon: <Omega />,
      onSelect: () => onOpenDialog({ type: 'symbol' }),
    },
    features.horizontalRules && {
      id: 'rule',
      label: 'Horizontal line',
      icon: <Minus />,
      onSelect: () => void insertAfterSelection(editor, 'block').setHorizontalRule().run(),
    },
    features.pageBreaks && {
      id: 'page-break',
      label: 'Page break',
      icon: <SeparatorHorizontal />,
      shortcut: 'Mod+Enter',
      onSelect: () => void insertAfterSelection(editor, 'block').insertPageBreak().run(),
    },
  ];
  const builtIn = items.filter((item) => item !== false);
  const fromHost = insertActions.map((action, index) => ({
    id: `host-${action.id}`,
    label: action.label,
    separatorBefore: index === 0 && builtIn.length > 0,
    onSelect: () => action.run(editor),
  }));
  return [...builtIn, ...fromHost];
}

export function editItems({ editor, state }: MenuContext): MenuItem[] {
  return [
    {
      id: 'undo',
      label: 'Undo',
      icon: <Undo2 />,
      shortcut: 'Mod+Z',
      disabled: !state.canUndo,
      onSelect: () => void editor.chain().focus().undo().run(),
    },
    {
      id: 'redo',
      label: 'Redo',
      icon: <Redo2 />,
      shortcut: 'Mod+Shift+Z',
      disabled: !state.canRedo,
      onSelect: () => void editor.chain().focus().redo().run(),
    },
    {
      id: 'select-all',
      label: 'Select all',
      icon: <TextSelect />,
      shortcut: 'Mod+A',
      separatorBefore: true,
      onSelect: () => void editor.chain().focus().selectAll().run(),
    },
    {
      id: 'delete',
      label: 'Delete',
      icon: <Trash2 />,
      shortcut: 'Delete',
      disabled: !state.hasSelection,
      onSelect: () => void editor.chain().focus().deleteSelection().run(),
    },
  ];
}

export function formatItems(context: MenuContext): MenuItem[] {
  const { editor, features, state, onOpenDialog } = context;
  const act = (command: (chain: ChainedCommands) => ChainedCommands) => () =>
    void command(editor.chain().focus()).run();
  const parent = (id: string, label: string, submenu: MenuItem[]): MenuItem | false =>
    submenu.length > 0 && { id, label, submenu, onSelect: () => {} };

  const text: MenuItem[] = [
    { id: 'bold', label: 'Bold', shortcut: 'Mod+B', onSelect: act((c) => c.toggleBold()) },
    { id: 'italic', label: 'Italic', shortcut: 'Mod+I', onSelect: act((c) => c.toggleItalic()) },
    { id: 'underline', label: 'Underline', shortcut: 'Mod+U', onSelect: act((c) => c.toggleUnderline()) },
    { id: 'strike', label: 'Strikethrough', shortcut: 'Mod+Shift+S', onSelect: act((c) => c.toggleStrike()) },
    ...(features.code
      ? [{ id: 'code', label: 'Inline code', shortcut: 'Mod+E', onSelect: act((c) => c.toggleCode()) }]
      : []),
    { id: 'superscript', label: 'Superscript', shortcut: 'Mod+.', onSelect: act((c) => c.toggleSuperscript()) },
    { id: 'subscript', label: 'Subscript', shortcut: 'Mod+,', onSelect: act((c) => c.toggleSubscript()) },
  ];
  const { larger, smaller } = FONT_SIZE_SHORTCUTS;
  const fonts: MenuItem[] = [
    { id: 'larger', label: 'Larger text', shortcut: larger.label, onSelect: act((c) => c.stepFontSize(1)) },
    { id: 'smaller', label: 'Smaller text', shortcut: smaller.label, onSelect: act((c) => c.stepFontSize(-1)) },
    { id: 'document-font', label: 'Document font…', separatorBefore: true, onSelect: () => onOpenDialog({ type: 'documentFont' }) },
  ];
  const indentation: MenuItem[] = [
    {
      id: 'indent',
      label: 'Increase indent',
      shortcut: 'Mod+]',
      disabled: !state.canIndent,
      onSelect: act((c) => c.indentBlock()),
    },
    {
      id: 'outdent',
      label: 'Decrease indent',
      shortcut: 'Mod+[',
      disabled: !state.canOutdent,
      onSelect: act((c) => c.outdentBlock()),
    },
  ];
  const lists: MenuItem[] = [
    { id: 'bullets', label: 'Bulleted list', shortcut: 'Mod+Shift+8', onSelect: act((c) => c.toggleBulletList()) },
    { id: 'numbers', label: 'Numbered list', shortcut: 'Mod+Shift+7', onSelect: act((c) => c.toggleOrderedList()) },
    ...(features.customNumbering
      ? numberingItems(context).map((item, index) => (index === 0 ? { ...item, separatorBefore: true } : item))
      : []),
  ];
  const alignment = ALIGNMENTS.map(({ value, label, shortcut }) => ({
    id: value,
    label,
    shortcut,
    checked: state.alignment === value,
    onSelect: act((c) => align(c, value)),
  }));

  const items: Array<MenuItem | false> = [
    parent('text', 'Text', text),
    parent('fonts', 'Font', features.fonts ? fonts : []),
    parent('styles', 'Paragraph styles', blockStyleItems(context)),
    parent('align', 'Align', features.alignment ? alignment : []),
    parent('indentation', 'Indent', indentation),
    parent('lists', 'Bullets and numbering', features.lists ? lists : []),
    {
      id: 'clear',
      label: 'Clear formatting',
      separatorBefore: true,
      shortcut: CLEAR_FORMATTING_SHORTCUT,
      onSelect: act(clearFormatting),
    },
  ];
  return items.filter((item) => item !== false);
}

export const ALIGNMENTS = [
  { value: 'left', label: 'Align left', shortcut: 'Mod+Shift+L', icon: <TextAlignStart /> },
  { value: 'center', label: 'Align center', shortcut: 'Mod+Shift+E', icon: <TextAlignCenter /> },
  { value: 'right', label: 'Align right', shortcut: 'Mod+Shift+R', icon: <TextAlignEnd /> },
  { value: 'justify', label: 'Justify', shortcut: 'Mod+Shift+J', icon: <TextAlignJustify /> },
] as const;

export function align(chain: ChainedCommands, value: Alignment): ChainedCommands {
  // Left is the default and is stored as no alignment.
  return value === 'left' ? chain.unsetTextAlign() : chain.setTextAlign(value);
}
