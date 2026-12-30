import type { EditorState } from '@tiptap/pm/state';
import {
  activeOrderedList,
  orderedListsWithPositions,
  previousOrderedList,
} from '../../extensions/numberedList';
import { formatLabel, type NumberingAttrs } from '../../numbering/numbering';

export interface EarlierList {
  attrs: NumberingAttrs;
  /** Number the continuing list would begin with. */
  next: number;
  lastLabel: string;
}

/** The list that numbering at the cursor would continue, also before a list exists there. */
export function earlierList(state: EditorState): EarlierList | null {
  const list = activeOrderedList(state) ? previousOrderedList(state) : lastListBefore(state);
  if (!list) return null;
  const next = list.start + list.labels.length;
  return { attrs: list.attrs, next, lastLabel: formatLabel(next - 1, list.attrs, list.depth) };
}

function lastListBefore(state: EditorState) {
  const { $from } = state.selection;
  const depth = Math.max(0, listDepth(state) - 1);
  return orderedListsWithPositions(state.doc).findLast(
    (list) => list.pos < $from.pos && list.depth === depth,
  );
}

/** How many lists of any kind surround the cursor. */
export function listDepth({ selection: { $from } }: EditorState): number {
  let count = 0;
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    if (['orderedList', 'bulletList'].includes($from.node(depth).type.name)) count += 1;
  }
  return count;
}
