import { InputRule, type Editor } from '@tiptap/core';
import { OrderedList } from '@tiptap/extension-list';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, type EditorState, type Transaction } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import {
  DEFAULT_NUMBERING,
  findContinued,
  normalizeNumbering,
  resolveLists,
  type NumberingAttrs,
  type ResolvedList,
  type TreeReader,
} from '../numbering/numbering';
import { documentFont, fontStack, type FontStyle } from '../fonts';
import { blockFont, effectiveFont } from './fontStyle';
import {
  applyParagraphNumbers,
  isNumberedParagraphList,
  numberBlocks,
  removeParagraphNumbers,
  selectedBlocks,
} from './bulkNumbering';

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    numberedList: {
      /**
       * Formats the ordered list at the cursor, creating one if needed. A selection
       * of several blocks becomes one sequence that skips headings and tables.
       */
      setNumbering: (attrs: Partial<NumberingAttrs>) => ReturnType;
      /**
       * Applies the "Numbered paragraph" style ([0001], [0002]...). Its sequence
       * carries on across headings. Among several selected blocks, headings and
       * equation lines are left out.
       */
      setNumberedParagraph: () => ReturnType;
      /** Removes that style from the selected paragraphs. */
      unsetNumberedParagraph: () => ReturnType;
      /** Restarts numbering at the current item, splitting the list there. */
      restartNumbering: (start?: number) => ReturnType;
      /** Makes the current list continue the previous one. */
      continueNumbering: () => ReturnType;
    };
  }
}

const pmReader: TreeReader<PMNode> = {
  type: (node) => node.type.name,
  attrs: (node) => node.attrs,
  children: (node) => node.children,
};

const numberingKey = new PluginKey<DecorationSet>('numberedListLabels');

/** Marks a split the user asked for, which must not be continued again. */
const RESTART_META = 'numberedListRestart';

/** Accepts "1. ", "[0001] ", "(01) " and similar at the start of a paragraph. */
const FORMATTED_NUMBER = /^([[(])(\d{1,7})([\])])\s$/;

export const NumberedList = OrderedList.extend({
  addAttributes() {
    const data = (name: string, attr: keyof NumberingAttrs) => ({
      default: DEFAULT_NUMBERING[attr],
      parseHTML: (element: HTMLElement) => element.getAttribute(name) ?? DEFAULT_NUMBERING[attr],
      renderHTML: (attrs: Record<string, unknown>) =>
        attrs[attr] === DEFAULT_NUMBERING[attr] ? {} : { [name]: String(attrs[attr]) },
    });
    return {
      start: {
        default: DEFAULT_NUMBERING.start,
        parseHTML: (element) => normalizeNumbering({ start: element.getAttribute('start') }).start,
      },
      numStyle: {
        ...data('data-num-style', 'numStyle'),
        parseHTML: (element) =>
          element.getAttribute('data-num-style') ?? styleFromTypeAttribute(element.getAttribute('type')),
      },
      prefix: data('data-num-prefix', 'prefix'),
      suffix: data('data-num-suffix', 'suffix'),
      pad: {
        ...data('data-num-pad', 'pad'),
        parseHTML: (element) => normalizeNumbering({ pad: element.getAttribute('data-num-pad') }).pad,
      },
      continued: {
        ...data('data-num-continued', 'continued'),
        parseHTML: (element) => element.getAttribute('data-num-continued') === 'true',
      },
    };
  },

  addCommands() {
    return {
      ...this.parent?.(),
      setNumbering:
        (attrs) =>
        ({ editor, state, chain, can, tr, dispatch }) => {
          const blocks = selectedBlocks(state.doc, state.selection);
          if (blocks.length > 1 && blocks[0].node.isTextblock) {
            return !dispatch || numberBlocks(tr, blocks, normalizeNumbering(attrs)).length > 0;
          }
          const wrap = chain();
          if (!activeOrderedList(state)) {
            if (editor.isActive('bulletList')) {
              wrap.toggleOrderedList();
            } else {
              // Toggling would merge with, and so reformat, an adjacent list.
              if (!can().wrapInList(this.name)) wrap.clearNodes();
              wrap.wrapInList(this.name);
            }
          }
          return wrap
            .command(({ tr }) => {
              const list = findOrderedList(tr.selection.$from);
              if (!list) return false;
              const next = normalizeNumbering({ ...list.node.attrs, ...attrs });
              tr.setNodeMarkup(list.pos, undefined, { ...list.node.attrs, ...next });
              return true;
            })
            .run();
        },

      setNumberedParagraph:
        () =>
        ({ state, chain }) => {
          const blocks = selectedBlocks(state.doc, state.selection);
          if (blocks.length > 0 && blocks.every(({ node }) => isNumberedParagraphList(node))) return true;
          // Cells and captions hold no lists of their own in this sequence.
          if (blocks.length === 1 && ['table', 'figure'].includes(blocks[0].node.type.name)) return false;
          const chained = chain();
          // Like any style, it replaces what a single block was before.
          if (blocks.length === 1 && blocks[0].node.type.name !== 'paragraph') chained.clearNodes();
          return chained.command(({ tr, dispatch }) => !dispatch || applyParagraphNumbers(tr)).run();
        },

      unsetNumberedParagraph:
        () =>
        ({ tr, dispatch }) => {
          if (dispatch) removeParagraphNumbers(tr);
          return true;
        },

      restartNumbering:
        (start = 1) =>
        ({ state, tr, dispatch }) => {
          const list = activeOrderedList(state);
          if (!list) return false;
          const attrs = {
            ...list.node.attrs,
            ...normalizeNumbering({ ...list.node.attrs, start, continued: false }),
          };
          if (!dispatch) return true;
          tr.setMeta(RESTART_META, true);
          if (list.itemIndex === 0) tr.setNodeMarkup(list.pos, undefined, attrs);
          else tr.split(list.itemPos, 1, [{ type: list.node.type, attrs }]);
          return true;
        },

      continueNumbering:
        () =>
        ({ state, tr, dispatch }) => {
          const list = activeOrderedList(state);
          const previous = previousOrderedList(state);
          if (!list || !previous) return false;
          if (dispatch) {
            tr.setNodeMarkup(list.pos, undefined, {
              ...list.node.attrs,
              ...previous.attrs,
              start: list.node.attrs.start,
              continued: true,
            });
          }
          return true;
        },
    };
  },

  addInputRules() {
    const type = this.type;
    return [
      ...(this.parent?.() ?? []),
      new InputRule({
        find: FORMATTED_NUMBER,
        handler: ({ range, match, chain }) => {
          const [, prefix, digits, suffix] = match;
          chain()
            .deleteRange(range)
            .wrapInList(type, {
              ...DEFAULT_NUMBERING,
              numStyle: 'decimal',
              prefix,
              suffix,
              start: Number(digits),
              pad: digits.length > 1 ? digits.length : 0,
            })
            .run();
        },
      }),
    ];
  },

  addProseMirrorPlugins() {
    return [
      ...(this.parent?.() ?? []),
      new Plugin<DecorationSet>({
        key: numberingKey,
        state: {
          init: (_, state) => labelDecorations(state.doc),
          apply: (tr, current) => (tr.docChanged ? labelDecorations(tr.doc) : current),
        },
        appendTransaction: (transactions, oldState, newState) =>
          continueSplitLists(transactions, oldState.doc, newState),
        props: {
          decorations: (state) => numberingKey.getState(state),
        },
      }),
    ];
  },
});

/**
 * Lifting an item out of a list (Backspace, or Enter on an empty item) splits
 * the list. Both halves carry the same attributes, so the second would start
 * over; mark it as a continuation instead.
 */
function continueSplitLists(
  transactions: readonly Transaction[],
  oldDoc: PMNode,
  { doc, tr }: EditorState,
): Transaction | null {
  if (!transactions.some((t) => t.docChanged)) return null;
  // Undo and redo restore exact documents, and an explicit restart is a choice.
  if (transactions.some((t) => t.getMeta('history$') || t.getMeta(RESTART_META))) return null;

  // Untouched items are the same objects before and after, which identifies
  // the list they came from.
  const origin = new Map<PMNode, { list: PMNode; index: number }>();
  oldDoc.descendants((node) => {
    if (node.type.name === 'orderedList') {
      node.forEach((item, _offset, index) => origin.set(item, { list: node, index }));
    }
    return !node.isTextblock;
  });
  if (!origin.size) return null;

  const lists = orderedListsWithPositions(doc);
  lists.forEach((list, i) => {
    if (list.attrs.continued) return;
    const source = list.node.children.map((item) => origin.get(item)).find(Boolean);
    if (!source || source.index === 0 || !source.list.hasMarkup(list.node.type, list.node.attrs)) return;
    const previous = findContinued(lists.slice(0, i), list.attrs, list.depth);
    const isOtherHalf = previous?.node.children.some((item) => origin.get(item)?.list === source.list);
    if (isOtherHalf) tr.setNodeMarkup(list.pos, undefined, { ...list.node.attrs, continued: true });
  });
  return tr.docChanged ? tr : null;
}

function styleFromTypeAttribute(type: string | null): string {
  switch (type) {
    case 'a':
      return 'lower-alpha';
    case 'A':
      return 'upper-alpha';
    case 'i':
      return 'lower-roman';
    case 'I':
      return 'upper-roman';
    case '1':
      return 'decimal';
    default:
      return DEFAULT_NUMBERING.numStyle;
  }
}

/** Ordered lists with positions. Relies on both walks being pre-order. */
export function orderedListsWithPositions(doc: PMNode): Array<ResolvedList<PMNode> & { pos: number }> {
  const positions: number[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name === 'orderedList') positions.push(pos);
    return !node.isTextblock;
  });
  return resolveLists(doc, pmReader).map((list, i) => ({ ...list, pos: positions[i] }));
}

function labelDecorations(doc: PMNode): DecorationSet {
  const decorations: Decoration[] = [];
  const documentSize = documentFont(doc.attrs).size;
  for (const list of orderedListsWithPositions(doc)) {
    const fonts = list.node.children.map((item) => labelFont(doc, item));
    const width = list.labels.reduce((max, label) => Math.max(max, label.length), 0);
    decorations.push(
      Decoration.node(list.pos, list.pos + list.node.nodeSize, {
        style: `--aie-label-space: ${labelSpace(width, Math.max(...fonts.map(({ size }) => size)))}pt`,
      }),
    );
    list.node.forEach((item, offset, index) => {
      const from = list.pos + 1 + offset;
      decorations.push(
        Decoration.node(from, from + item.nodeSize, {
          'data-label': list.labels[index],
          style: labelStyle(fonts[index], documentSize),
        }),
      );
    });
  }
  return DecorationSet.create(doc, decorations);
}

/** A number looks like the first text of its item. */
function labelFont(doc: PMNode, item: PMNode): FontStyle {
  const block = item.firstChild;
  const text = block?.children.find((node) => node.type.name !== 'hardBreak');
  return effectiveFont(text?.marks ?? [], block ? blockFont(doc, block) : documentFont(doc.attrs));
}

/** Room for the longest label, in points. Digits are a little over half as wide as the font is high. */
function labelSpace(characters: number, size: number): number {
  return Math.round(size * Math.max(1.6, characters * 0.56 + 0.75) * 10) / 10;
}

function labelStyle({ family, size }: FontStyle, documentSize: number): string {
  // A line is never lower than the document's font, so a smaller label moves down to its baseline.
  const top = Math.max(0, documentSize - size);
  return `--label-font: ${fontStack(family)}; --label-size: ${size}pt; --label-drop: ${top}pt`;
}

export interface ActiveOrderedList {
  pos: number;
  node: PMNode;
  attrs: NumberingAttrs;
  /** Index and position of the list item holding the cursor. */
  itemIndex: number;
  itemPos: number;
}

function findOrderedList($pos: EditorState['selection']['$from']): ActiveOrderedList | null {
  for (let depth = $pos.depth; depth > 0; depth -= 1) {
    const node = $pos.node(depth);
    if (node.type.name !== 'orderedList') continue;
    return {
      pos: $pos.before(depth),
      node,
      attrs: normalizeNumbering(node.attrs),
      itemIndex: $pos.index(depth),
      itemPos: $pos.before(depth + 1),
    };
  }
  return null;
}

/** The innermost ordered list around the cursor. */
export function activeOrderedList(state: EditorState): ActiveOrderedList | null {
  return findOrderedList(state.selection.$from);
}

/** The list that "continue numbering" would continue, if there is one. */
export function previousOrderedList(state: EditorState): (ResolvedList<PMNode> & { pos: number }) | null {
  const active = activeOrderedList(state);
  if (!active) return null;
  const lists = orderedListsWithPositions(state.doc);
  const index = lists.findIndex((list) => list.pos === active.pos);
  return findContinued(lists.slice(0, index), lists[index].attrs, lists[index].depth) ?? null;
}

/** Labels as displayed for the active list, for previews. */
export function activeListInfo(editor: Editor) {
  const active = activeOrderedList(editor.state);
  if (!active) return null;
  return orderedListsWithPositions(editor.state.doc).find((list) => list.pos === active.pos) ?? null;
}
