/**
 * Gives every imported ordered list the attributes that make `resolveLists`
 * show the labels Word shows.
 */
import type { JSONContent } from '@tiptap/core';
import {
  findContinued, isSameFormat, MAX_PAD, type NumberingAttrs,
} from '../../numbering/numbering';
import type { ListLabel } from './numbering';

export type NumberLabel = Extract<ListLabel, { kind: 'number' }>;
export type ItemLabels = WeakMap<JSONContent, NumberLabel>;

interface NumberedRun {
  attrs: NumberingAttrs;
  depth: number;
  counter: string;
  /** The number an item added to the end would get. */
  next: number;
}

/** Splits lists where Word's numbers jump or change format, and sets their attributes. */
export function assignNumbering(doc: JSONContent, labels: ItemLabels): void {
  const earlier: NumberedRun[] = [];

  const visit = (node: JSONContent, depth: number) => {
    if (!node.content) return;
    const inner = node.type === 'orderedList' || node.type === 'bulletList' ? depth + 1 : depth;
    const out: JSONContent[] = [];
    for (const child of node.content) {
      const parts = child.type === 'orderedList' ? splitRuns(child, labels) : [child];
      for (const part of parts) {
        if (part.type === 'orderedList') number(part, inner);
        out.push(part);
        visit(part, inner);
      }
    }
    node.content = out;
  };

  const number = (list: JSONContent, depth: number) => {
    const items = list.content ?? [];
    const first = labels.get(items[0]);
    if (!first) return;
    const next = first.value + items.length;
    const attrs: NumberingAttrs = { start: first.value, ...widenPadding(first.format, next - 1), continued: false };
    const previous = findContinued(earlier, attrs, depth);
    attrs.continued = previous?.counter === first.counter && previous.next === first.value;
    earlier.push({ attrs, depth, counter: first.counter, next });
    list.attrs = { ...attrs };
  };

  visit(doc, 0);
}

function splitRuns(list: JSONContent, labels: ItemLabels): JSONContent[] {
  const runs: JSONContent[] = [];
  let previous: NumberLabel | undefined;
  for (const item of list.content ?? []) {
    const label = labels.get(item);
    const follows =
      previous && label &&
      label.counter === previous.counter &&
      label.value === previous.value + 1 &&
      isSameFormat({ ...label.format, start: 1, continued: false }, { ...previous.format, start: 1, continued: false });
    if (follows) runs[runs.length - 1].content?.push(item);
    else runs.push({ type: 'orderedList', content: [item] });
    previous = label;
  }
  return runs;
}

/**
 * Word pads to five digits at most, so wider numbers carry fixed zeros in the
 * text around them. Folds those back into the padding.
 */
function widenPadding(format: NumberLabel['format'], last: number): NumberLabel['format'] {
  const zeros = /0+$/.exec(format.prefix)?.[0].length ?? 0;
  const pad = format.pad + zeros;
  if (!format.pad || !zeros || pad > MAX_PAD || String(last).length > format.pad) return format;
  return { ...format, prefix: format.prefix.slice(0, -zeros), pad };
}
