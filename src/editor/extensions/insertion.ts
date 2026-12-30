import type { Editor } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { NodeSelection, Selection, TextSelection, type Transaction } from '@tiptap/pm/state';

/**
 * Starts a chain that inserts after the selection. Without this, inserting a
 * table or formula while text or an image is selected would silently delete it.
 */
export function insertAfterSelection(editor: Editor, content: 'inline' | 'block') {
  return editor
    .chain()
    .focus()
    .command(({ tr }) => {
      const block = blockToFollow(tr.selection, content);
      if (block) startParagraphAfter(tr, block);
      else tr.setSelection(cursorAtEnd(tr.selection));
      return true;
    });
}

/** A block that new content must go after, because it cannot be split or replaced. */
function blockToFollow(selection: Selection, content: 'inline' | 'block') {
  if (selection instanceof NodeSelection && selection.node.isBlock) {
    return { node: selection.node, pos: selection.from };
  }
  const { $to } = selection;
  // A block placed in an empty caption would take the place of the whole figure.
  if (content === 'block' && $to.parent.type.name === 'figure') {
    return { node: $to.parent, pos: $to.before() };
  }
  return null;
}

function startParagraphAfter(tr: Transaction, { node, pos }: { node: PMNode; pos: number }) {
  const after = pos + node.nodeSize;
  tr.insert(after, tr.doc.type.schema.nodes.paragraph.create());
  tr.setSelection(TextSelection.create(tr.doc, after + 1));
}

function cursorAtEnd({ $to }: Selection): Selection {
  return $to.parent.inlineContent ? TextSelection.create($to.doc, $to.pos) : Selection.near($to, -1);
}
