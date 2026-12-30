/** Walks document content as it reads with every tracked change accepted. */
import type { Warnings } from './warnings';
import { child, children } from './xml';

const WRAPPERS = new Set(['sdt', 'sdtContent', 'customXml', 'smartTag', 'dir', 'bdo']);

export function contentOf(element: Element | null | undefined, warnings: Warnings): Element[] {
  return children(element).flatMap((node) => {
    switch (node.localName) {
      case 'ins':
      case 'moveTo':
        warnings.add('trackedChanges');
        return contentOf(node, warnings);
      case 'del':
      case 'moveFrom':
        warnings.add('trackedChanges');
        return [];
      default:
        return WRAPPERS.has(node.localName) ? contentOf(node, warnings) : [node];
    }
  });
}

/** Whether a paragraph's end was deleted, which joins it to the next one. */
export function isParagraphEndDeleted(paragraph: Element): boolean {
  const mark = child(child(paragraph, 'pPr'), 'rPr');
  return !!(child(mark, 'del') ?? child(mark, 'moveFrom'));
}
