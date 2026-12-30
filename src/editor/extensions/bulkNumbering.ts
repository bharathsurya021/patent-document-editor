/** Numbers top-level paragraphs, leaving the blocks between them alone. */
import type { Node as PMNode } from '@tiptap/pm/model';
import { wrapRangeInList } from '@tiptap/pm/schema-list';
import type { Selection, Transaction } from '@tiptap/pm/state';
import { liftTarget } from '@tiptap/pm/transform';
import { normalizeNumbering, type NumberingAttrs } from '../numbering/numbering';

export interface Block {
  node: PMNode;
  pos: number;
}

/** The "Numbered paragraph" style: [0001], [0002] and so on, as in patent descriptions. */
export const PARAGRAPH_NUMBERING: NumberingAttrs = normalizeNumbering({
  numStyle: 'decimal',
  prefix: '[',
  suffix: ']',
  pad: 4,
});

/** A formula on its own line, such as "y = f(x)   Equation (1)", belongs to the paragraph above it. */
const EQUATION = /\bEq(?:uation|n)?\.?\s*\(\d+[a-z]?\)$/i;

/** A number typed as text, which real numbering replaces. */
const TYPED_NUMBER = /^\[\d{3,7}\]\s*/;

function topLevelBlocks(doc: PMNode): Block[] {
  const blocks: Block[] = [];
  doc.forEach((node, pos) => blocks.push({ node, pos }));
  return blocks;
}

/** The top-level blocks a selection touches. */
export function selectedBlocks(doc: PMNode, { from, to, empty }: Selection): Block[] {
  return topLevelBlocks(doc).filter(({ node, pos }) => {
    const end = pos + node.nodeSize;
    return empty ? pos <= from && from < end : pos < to && end > from;
  });
}

export function isNumberedParagraphList(node: PMNode): boolean {
  if (node.type.name !== 'orderedList') return false;
  const own = normalizeNumbering(node.attrs);
  return (['numStyle', 'prefix', 'suffix', 'pad'] as const).every((name) => own[name] === PARAGRAPH_NUMBERING[name]);
}

/**
 * Turns the paragraphs among `blocks` into one sequence and returns where its
 * lists begin. Headings, tables, figures, other lists and empty paragraphs stay.
 */
export function numberBlocks(
  tr: Transaction,
  blocks: readonly Block[],
  attrs: NumberingAttrs,
  skip: (node: PMNode) => boolean = isBlank,
): number[] {
  const listType = tr.doc.type.schema.nodes.orderedList;
  const runs: Block[][] = [];
  let run: Block[] | null = null;
  for (const block of blocks) {
    if (block.node.type.name !== 'paragraph' || skip(block.node)) {
      run = null;
      continue;
    }
    if (!run) runs.push((run = []));
    run.push(block);
  }

  const firstStep = tr.steps.length;
  // Last to first, so that earlier positions stay valid.
  for (const [index, paragraphs] of [...runs.entries()].reverse()) {
    const last = paragraphs[paragraphs.length - 1];
    const range = tr.doc
      .resolve(paragraphs[0].pos + 1)
      .blockRange(tr.doc.resolve(last.pos + last.node.nodeSize - 1));
    if (range) wrapRangeInList(tr, range, listType, { ...attrs, continued: index > 0 || attrs.continued });
  }
  const mapping = tr.mapping.slice(firstStep);
  // Mapped to the left of the insertion, which is where the new list begins.
  return runs.map(([first]) => mapping.map(first.pos, -1));
}

/** Applies the "Numbered paragraph" style, whose sequence runs through the whole document. */
export function applyParagraphNumbers(tr: Transaction): boolean {
  const count = selectedBlocks(tr.doc, tr.selection).length;
  // A single paragraph is numbered whatever it holds: the user pointed at it.
  const skip = count === 1 ? () => false : (node: PMNode) => isBlank(node) || EQUATION.test(node.textContent.trim());
  removeTypedNumbers(tr, skip);

  const sequence = () => topLevelBlocks(tr.doc).filter(({ node }) => isNumberedParagraphList(node));
  const formerFirst = sequence()[0]?.pos;
  const firstStep = tr.steps.length;
  const created = numberBlocks(tr, selectedBlocks(tr.doc, tr.selection), PARAGRAPH_NUMBERING, skip);
  if (!created.length) return false;

  // Lists that used to start the sequence, or are new, now follow what precedes them.
  const joined = new Set(created);
  if (formerFirst !== undefined) joined.add(tr.mapping.slice(firstStep).map(formerFirst));
  sequence().forEach(({ node, pos }, index) => {
    if (index > 0 && joined.has(pos)) tr.setNodeMarkup(pos, undefined, { ...node.attrs, continued: true });
  });
  return true;
}

/** Takes the selected paragraphs out of the "Numbered paragraph" style. */
export function removeParagraphNumbers(tr: Transaction): void {
  const { from, to } = tr.selection;
  const items: Block[] = [];
  for (const list of selectedBlocks(tr.doc, tr.selection)) {
    if (!isNumberedParagraphList(list.node)) continue;
    list.node.forEach((node, offset) => {
      const pos = list.pos + 1 + offset;
      if (pos <= to && pos + node.nodeSize > from) items.push({ node, pos });
    });
  }
  for (const { node, pos } of items.reverse()) {
    const $start = tr.doc.resolve(pos + 1);
    const range = $start.blockRange(tr.doc.resolve(pos + node.nodeSize - 1));
    const target = range && liftTarget(range);
    if (range && target !== null) tr.lift(range, target);
  }
}

function removeTypedNumbers(tr: Transaction, skip: (node: PMNode) => boolean) {
  for (const { node, pos } of selectedBlocks(tr.doc, tr.selection).reverse()) {
    if (node.type.name !== 'paragraph' || skip(node)) continue;
    const typed = TYPED_NUMBER.exec(node.firstChild?.text ?? '')?.[0].length ?? 0;
    if (typed) tr.delete(pos + 1, pos + 1 + typed);
  }
}

function isBlank(node: PMNode): boolean {
  return !node.textContent.trim();
}
