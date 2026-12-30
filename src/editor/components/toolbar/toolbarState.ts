import { findParentNode, type Editor } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import type { EditorState } from '@tiptap/pm/state';
import { documentFont } from '../../fonts';
import type { BlockStyle } from '../../extensions/blockStyle';
import { selectedFont } from '../../extensions/fontStyle';
import { isNumberedParagraphList, selectedBlocks } from '../../extensions/bulkNumbering';
import { activeOrderedList, previousOrderedList } from '../../extensions/numberedList';

export type Alignment = 'left' | 'center' | 'right' | 'justify';
export type ContextKind = 'table' | 'figure';

/** Everything the toolbar shows about the document at the cursor. */
export function readToolbarState(editor: Editor) {
  const { state } = editor;
  const context = contextKind(state);
  const numbered = activeOrderedList(state);
  const can = editor.can();
  return {
    hasSelection: !state.selection.empty,
    canUndo: can.undo(),
    canRedo: can.redo(),
    blockStyle: blockStyle(editor),
    font: selectedFont(state),
    documentFont: documentFont(state.doc.attrs),
    bold: editor.isActive('bold'),
    italic: editor.isActive('italic'),
    underline: editor.isActive('underline'),
    strike: editor.isActive('strike'),
    superscript: editor.isActive('superscript'),
    subscript: editor.isActive('subscript'),
    code: editor.isActive('code'),
    link: editor.isActive('link'),
    list: innermostList(state),
    canRestart: numbered !== null,
    canContinue: previousOrderedList(state) !== null && !numbered?.attrs.continued,
    alignment: alignment(editor),
    canIndent: can.indentBlock(),
    canOutdent: can.outdentBlock(),
    inTable: insideTable(state),
    context,
    table: context === 'table' ? tableState(editor) : null,
    figure: context === 'figure' ? figureState(editor) : null,
  };
}

export type ToolbarState = ReturnType<typeof readToolbarState>;

function blockStyle(editor: Editor): BlockStyle {
  if (editor.isActive('codeBlock')) return 'code';
  for (const level of [1, 2, 3, 4] as const) {
    if (editor.isActive('heading', { level })) return `heading${level}`;
  }
  if (editor.isActive('blockquote')) return 'quote';
  const blocks = selectedBlocks(editor.state.doc, editor.state.selection);
  return blocks.length > 0 && blocks.every(({ node }) => isNumberedParagraphList(node)) ? 'numbered' : 'paragraph';
}

function innermostList(state: EditorState): 'bulletList' | 'orderedList' | null {
  const list = findParentNode((node) => isList(node))(state.selection);
  return (list?.node.type.name as 'bulletList' | 'orderedList' | undefined) ?? null;
}

function isList(node: PMNode): boolean {
  return node.type.name === 'bulletList' || node.type.name === 'orderedList';
}

function alignment(editor: Editor): Alignment {
  for (const value of ['center', 'right', 'justify'] as const) {
    if (editor.isActive({ textAlign: value })) return value;
  }
  return 'left';
}

/** The innermost figure or table around the selection. */
function contextKind({ selection }: EditorState): ContextKind | null {
  if ('node' in selection && (selection.node as PMNode).type.name === 'figure') return 'figure';
  const parent = findParentNode((node) => ['figure', 'table'].includes(node.type.name))(selection);
  return (parent?.node.type.name as ContextKind | undefined) ?? null;
}

function insideTable({ selection }: EditorState): boolean {
  return findParentNode((node) => node.type.name === 'table')(selection) !== undefined;
}

function tableState(editor: Editor) {
  const table = findParentNode((node) => node.type.name === 'table')(editor.state.selection);
  const firstRow = table?.node.firstChild;
  const can = editor.can();
  return {
    hasHeaderRow: firstRow?.children.every((cell) => cell.type.name === 'tableHeader') ?? false,
    canMerge: can.mergeCells(),
    canSplit: can.splitCell(),
  };
}

function figureState(editor: Editor) {
  const { width, alt } = editor.getAttributes('figure');
  return { width: Number(width), hasAlt: Boolean(alt) };
}
