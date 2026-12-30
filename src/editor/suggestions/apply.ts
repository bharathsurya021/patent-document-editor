import { Fragment, type Node as PMNode } from '@tiptap/pm/model';
import type { Transaction } from '@tiptap/pm/state';
import type { Suggestion } from '../types';
import { isCell, isCurrent } from './context';

const parsed = new WeakMap<object, Fragment>();

/** Parses stored content once; suggestion objects are re-created when mapped. */
export function contentOf(doc: PMNode, json: Suggestion['original']): Fragment {
  let fragment = parsed.get(json);
  if (!fragment) {
    fragment = Fragment.fromJSON(doc.type.schema, json);
    parsed.set(json, fragment);
  }
  return fragment;
}

/** False once the user has edited the text the suggestion was based on. */
export function isApplicable(doc: PMNode, suggestion: Suggestion): boolean {
  if (suggestion.from > doc.content.size) return false;
  if (suggestion.from === suggestion.to) return true;
  return isCurrent(doc, { ...suggestion, original: contentOf(doc, suggestion.original) });
}

/** Applies suggestions to `tr`, last position first so none needs remapping. */
export function applySuggestions(tr: Transaction, suggestions: Suggestion[]): void {
  const ordered = suggestions
    .map((suggestion, index) => ({ suggestion, index }))
    .sort((a, b) => b.suggestion.from - a.suggestion.from || b.index - a.index);

  for (const { suggestion } of ordered) {
    const content = contentOf(tr.doc, suggestion.replacement);
    if (content.size) tr.replaceWith(suggestion.from, suggestion.to, content);
    else removeRange(tr, suggestion.from, suggestion.to);
  }
}

/** Deletes a range along with any list or quote it would leave empty. */
function removeRange(tr: Transaction, from: number, to: number): void {
  const $from = tr.doc.resolve(from);
  if ($from.parent.isTextblock) {
    tr.delete(from, to);
    return;
  }
  let start = from;
  let end = to;
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    const node = $from.node(depth);
    if (isCell(node) || start !== $from.start(depth) || end !== $from.end(depth)) break;
    start = $from.before(depth);
    end = $from.after(depth);
  }
  const $start = tr.doc.resolve(start);
  const isOnlyContent = start === $start.start() && end === $start.end();
  if (isOnlyContent) tr.replaceWith(start, end, tr.doc.type.schema.nodes.paragraph.create());
  else tr.delete(start, end);
}
