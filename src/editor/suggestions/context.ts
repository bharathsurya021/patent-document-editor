/** Turns document ranges into AI context blocks, and AI edits into suggestions. */
import { Fragment, type Node as PMNode, type ResolvedPos } from '@tiptap/pm/model';
import type { EditorState } from '@tiptap/pm/state';
import type { AiContextBlock, AiContextScope, AiEdit, JSONContent, Suggestion } from '../types';
import { parseInline, serializeInline } from './inlineMarkdown';
import { followFont, rewriteKeepingFonts } from './keepFonts';

/** Where a context block lives. Mapped through edits made while AI is working. */
export interface Anchor {
  blockId: string;
  from: number;
  to: number;
  /** The range spans the text block's entire content. */
  whole: boolean;
  original: Fragment;
}

export function collectContext(
  state: EditorState,
  scope: AiContextScope,
): { blocks: AiContextBlock[]; anchors: Anchor[] } {
  const blocks: AiContextBlock[] = [];
  const anchors: Anchor[] = [];
  if (scope === 'none') return { blocks, anchors };

  const ranges =
    scope === 'document'
      ? [{ from: 0, to: state.doc.content.size }]
      : state.selection.ranges.map(({ $from, $to }) => ({ from: $from.pos, to: $to.pos }));

  const add = (node: PMNode, from: number, to: number) => {
    const blockId = `b${blocks.length + 1}`;
    const content = state.doc.slice(from, to).content;
    const text = node.type.spec.code
      ? content.textBetween(0, content.size)
      : serializeInline(content);
    blocks.push({ id: blockId, type: node.type.name, text });
    anchors.push({ blockId, from, to, whole: to - from === node.content.size, original: content });
  };

  for (const range of ranges) {
    state.doc.nodesBetween(range.from, range.to, (node, pos) => {
      if (node.type.name === 'blockMath') {
        // Read-only context: no anchor, so no edit can target it.
        blocks.push({ id: `b${blocks.length + 1}`, type: 'blockMath', text: `$$${node.attrs.latex}$$` });
        return false;
      }
      if (!node.isTextblock) return true;
      const from = Math.max(range.from, pos + 1);
      const to = Math.min(range.to, pos + 1 + node.content.size);
      if (to > from) add(node, from, to);
      return false;
    });
  }

  // Give AI a place to write in an empty document.
  if (!blocks.length && scope === 'document') {
    state.doc.descendants((node, pos) => {
      if (!anchors.length && node.isTextblock) add(node, pos + 1, pos + 1);
      return !anchors.length;
    });
  }
  return { blocks, anchors };
}

export type SuggestionMeta = Pick<Suggestion, 'instruction' | 'groupId' | 'author' | 'mock' | 'createdAt'>;

type Draft = Pick<Suggestion, 'kind' | 'from' | 'to'> & { original: Fragment; replacement: Fragment };

/** `skipped` counts edits whose text changed while the request was running. */
export function buildSuggestions(
  doc: PMNode,
  anchors: Anchor[],
  edits: AiEdit[],
  meta: SuggestionMeta,
): { suggestions: Suggestion[]; skipped: number } {
  const drafts: Draft[] = [];
  let skipped = 0;

  for (const edit of edits) {
    const anchor = anchors.find((candidate) => candidate.blockId === edit.blockId);
    if (!anchor || !isCurrent(doc, anchor)) {
      skipped += 1;
      continue;
    }
    const $from = doc.resolve(anchor.from);
    if (edit.op === 'delete') drafts.push(deletion(anchor, $from));
    else if (edit.op === 'insert_after') drafts.push(...insertion($from, edit.blockType, edit.text, true));
    else drafts.push(...replacement(anchor, $from, edit.text));
  }

  return {
    skipped,
    suggestions: drafts.map((draft) => ({
      ...draft,
      ...meta,
      id: crypto.randomUUID(),
      original: (draft.original.toJSON() ?? []) as JSONContent[],
      replacement: (draft.replacement.toJSON() ?? []) as JSONContent[],
    })),
  };
}

export function isCurrent(doc: PMNode, range: { from: number; to: number; original: Fragment }): boolean {
  if (range.to < range.from || range.to > doc.content.size) return false;
  return doc.slice(range.from, range.to).content.eq(range.original);
}

function replacement(anchor: Anchor, $from: ResolvedPos, text: string): Draft[] {
  const { schema } = $from.doc.type;
  const block = $from.parent;
  if (block.type.spec.code) {
    const next = text ? Fragment.from(schema.text(text)) : Fragment.empty;
    return next.eq(anchor.original) ? [] : [inlineDraft(anchor, next)];
  }

  // Only a whole block can be followed by new paragraphs; a partial selection
  // still has the rest of its own paragraph after it.
  const paragraphs = text.trim().split(/\n{2,}/);
  const canSplit = anchor.whole && block.type.name !== 'figure';
  const own = canSplit ? paragraphs[0] : paragraphs.join('\n');
  const lead = canSplit ? '' : (/^\s+/.exec(anchor.original.textBetween(0, anchor.original.size))?.[0] ?? '');
  const trail = canSplit ? '' : (/\s+$/.exec(anchor.original.textBetween(0, anchor.original.size))?.[0] ?? '');

  const drafts: Draft[] = [];
  const next = rewriteKeepingFonts(anchor.original, parseInline(lead + own + trail, schema));
  if (!next.eq(anchor.original)) drafts.push(inlineDraft(anchor, next));
  if (canSplit) {
    for (const extra of paragraphs.slice(1)) drafts.push(...insertion($from, 'paragraph', extra, false));
  }
  return drafts;
}

function inlineDraft(anchor: Anchor, next: Fragment): Draft {
  const kind = anchor.from === anchor.to ? 'insert' : next.size ? 'replace' : 'delete';
  return { kind, from: anchor.from, to: anchor.to, original: anchor.original, replacement: next };
}

function insertion($from: ResolvedPos, blockType: string, text: string, asSibling: boolean): Draft[] {
  const { schema } = $from.doc.type;
  let blocks = text
    .trim()
    .split(/\n{2,}/)
    .filter(Boolean)
    .map((part) => {
      const heading = /^(#{1,4})\s+/.exec(part);
      if (blockType !== 'heading' && !heading) {
        const content = parseInline(part, schema);
        const isSameKind = $from.parent.type.name === 'paragraph';
        return schema.nodes.paragraph.create(null, isSameKind ? followFont(content, $from.parent) : content);
      }
      const inherited = $from.parent.type.name === 'heading' ? $from.parent.attrs.level : 2;
      return schema.nodes.heading.create(
        { level: heading ? heading[1].length : inherited },
        parseInline(part.slice(heading?.[0].length ?? 0), schema),
      );
    });
  if (!blocks.length) return [];

  // A new block after a list item becomes a list item, so numbering follows.
  let depth = $from.depth;
  if (asSibling && depth > 1 && $from.node(depth - 1).type.name === 'listItem') {
    depth -= 1;
    blocks = blocks.map((block) =>
      schema.nodes.listItem.create(
        null,
        block.type.name === 'paragraph' ? block : schema.nodes.paragraph.create(null, block.content),
      ),
    );
  }
  const at = $from.after(depth);
  return blocks.map((block) => ({
    kind: 'insert',
    from: at,
    to: at,
    original: Fragment.empty,
    replacement: Fragment.from(block),
  }));
}

function deletion(anchor: Anchor, $from: ResolvedPos): Draft {
  const range = anchor.whole ? removableBlock($from) : null;
  if (!range) return inlineDraft(anchor, Fragment.empty);
  return {
    kind: 'delete',
    ...range,
    original: $from.doc.slice(range.from, range.to).content,
    replacement: Fragment.empty,
  };
}

/** The block to remove along with its text, or null when only text can go. */
function removableBlock($pos: ResolvedPos): { from: number; to: number } | null {
  if ($pos.parent.type.name === 'figure') return null;
  let depth = $pos.depth;
  while (depth > 1 && $pos.node(depth - 1).childCount === 1) {
    if (isCell($pos.node(depth - 1))) return null;
    depth -= 1;
  }
  const parent = $pos.node(depth - 1);
  if (depth === 1 && parent.childCount === 1) return null;
  // A list item must start with a paragraph.
  if (parent.type.name === 'listItem' && $pos.index(depth - 1) === 0) return null;
  return { from: $pos.before(depth), to: $pos.after(depth) };
}

export function isCell(node: PMNode): boolean {
  return node.type.name === 'tableCell' || node.type.name === 'tableHeader';
}
