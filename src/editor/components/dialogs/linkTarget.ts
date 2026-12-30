import { getMarkRange, type CommandProps, type Editor } from '@tiptap/core';
import type { Mark } from '@tiptap/pm/model';

export interface LinkTarget {
  from: number;
  to: number;
  text: string;
  /** Address of the existing link, or '' for a new one. */
  href: string;
  /** False when the range holds more than plain text of one block. */
  canEditText: boolean;
  /** Formatting to keep when the text is rewritten. */
  marks: readonly Mark[];
}

/** The link around the cursor, else the selected text. */
export function findLinkTarget({ state }: Editor): LinkTarget {
  const { selection, doc, schema } = state;
  const { $from, $to } = selection;
  const linkType = schema.marks.link;
  let { from, to } = selection;

  const linked = getMarkRange($from, linkType) ?? undefined;
  if (linked && linked.from <= from && linked.to >= to) ({ from, to } = linked);

  let href = '';
  let onlyText = $from.sameParent($to);
  let marks: readonly Mark[] | null = null;
  doc.nodesBetween(from, to, (node) => {
    if (node.isText) {
      marks ??= node.marks;
      href ||= linkType.isInSet(node.marks)?.attrs.href ?? '';
    } else if (node.isInline) {
      onlyText = false;
    }
  });
  marks ??= state.storedMarks ?? $from.marks();
  return {
    from,
    to,
    text: doc.textBetween(from, to, ' '),
    href,
    canEditText: onlyText,
    marks: marks.filter((mark) => mark.type !== linkType),
  };
}

/** Returns false, changing nothing, where the document does not allow a link. */
export function applyLink(editor: Editor, target: LinkTarget, href: string, text: string): boolean {
  const { from, to } = target;
  const linkType = editor.schema.marks.link;
  const chain = editor.chain().focus();
  if (target.canEditText && text !== target.text) {
    const marks = linkType.create({ href }).addToSet(target.marks);
    if (!linkType.isInSet(marks)) return false;
    if (!editor.state.doc.resolve(from).parent.type.allowsMarkType(linkType)) return false;
    return chain
      .command(({ tr, state }) => {
        tr.replaceWith(from, to, state.schema.text(text, marks));
        return true;
      })
      .setTextSelection(from + text.length)
      .setMeta('preventAutolink', true)
      .command(leaveLink)
      .run();
  }

  let applied = false;
  chain
    .setTextSelection({ from, to })
    .setLink({ href })
    .command(({ tr }) => {
      applied = tr.doc.rangeHasMark(from, to, linkType);
      return applied;
    })
    .setTextSelection(to)
    .command(leaveLink)
    .run();
  return applied;
}

/** Typing after a new link continues as plain text. */
function leaveLink({ tr, state }: CommandProps): boolean {
  tr.removeStoredMark(state.schema.marks.link);
  return true;
}

export function removeLink(editor: Editor, { from, to }: LinkTarget): void {
  editor.chain().focus().setTextSelection({ from, to }).unsetLink().setTextSelection(to).run();
}
