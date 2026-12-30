import { resolveLists, type ResolvedList, type TreeReader } from '../../numbering/numbering';
import { children, type Node } from './nodes';

const reader: TreeReader<Node> = {
  type: (node) => node.type ?? '',
  attrs: (node) => node.attrs,
  children,
};

export function documentLists(doc: Node): ResolvedList<Node>[] {
  return resolveLists(doc, reader);
}

/**
 * Distance from label to text for each list. Lists that continue one another
 * share the widest label's distance, so their text lines up.
 */
export function listHangings(
  lists: readonly ResolvedList<Node>[],
  labelWidth: (label: string) => number,
  min: number,
  max: number,
): number[] {
  const root = lists.map((_, i) => i);
  const widest = lists.map((list) => Math.max(min, ...list.labels.map(labelWidth)));
  lists.forEach((list, i) => {
    if (list.continues === null) return;
    root[i] = root[list.continues];
    widest[root[i]] = Math.max(widest[root[i]], widest[i]);
  });
  return root.map((i) => Math.min(max, widest[i]));
}

const BULLETS = ['\u2022', '\u25E6', '\u25AA'];

export function bulletFor(depth: number): string {
  return BULLETS[depth % BULLETS.length];
}
