import { Extension, Node, mergeAttributes, type CommandProps } from '@tiptap/core';
import { NodeSelection, Plugin } from '@tiptap/pm/state';
import type { Node as ProseMirrorNode, NodeType } from '@tiptap/pm/model';
import { Selection, type Transaction } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { isSafeImageSrc } from '../urls';
import { insertAfterSelection } from './insertion';

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    figure: {
      insertFigure: (attrs: { src: string; alt?: string; width?: number; caption?: string }) => ReturnType;
      /** Updates the figure that is selected or holds the cursor. */
      updateFigure: (attrs: { alt?: string; width?: number }) => ReturnType;
    };
    pageBreak: { insertPageBreak: () => ReturnType };
    blockIndent: {
      /** Nests a list item, or indents the selected paragraphs. */
      indentBlock: () => ReturnType;
      outdentBlock: () => ReturnType;
    };
  }
}

const MIN_WIDTH = 10;
const DEFAULT_WIDTH = 100;

function clampWidth(value: unknown): number {
  const width = Number(value);
  return Number.isFinite(width) && width > 0
    ? Math.min(100, Math.max(MIN_WIDTH, Math.round(width)))
    : DEFAULT_WIDTH;
}

/** The hint in an empty caption hangs on this class. A class from `renderHTML` would stay when the text changes. */
function markEmptyCaptions(doc: ProseMirrorNode): DecorationSet {
  const marks: Decoration[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name === 'figure' && !node.childCount) {
      marks.push(Decoration.node(pos, pos + node.nodeSize, { class: 'has-empty-caption' }));
    }
    return !node.isTextblock;
  });
  return DecorationSet.create(doc, marks);
}

/** An image with an editable caption. */
export const Figure = Node.create({
  name: 'figure',
  group: 'block',
  content: 'inline*',
  draggable: true,
  isolating: true,

  addAttributes() {
    return {
      src: {
        default: '',
        parseHTML: (element) => {
          const src = element.querySelector('img')?.getAttribute('src') ?? '';
          return isSafeImageSrc(src) ? src : '';
        },
        rendered: false,
      },
      alt: {
        default: '',
        parseHTML: (element) => element.querySelector('img')?.getAttribute('alt') ?? '',
        rendered: false,
      },
      width: {
        default: DEFAULT_WIDTH,
        parseHTML: (element) => clampWidth(element.getAttribute('data-width')),
        rendered: false,
      },
    };
  },

  parseHTML() {
    return [
      {
        tag: 'figure',
        contentElement: (element) => element.querySelector('figcaption') ?? document.createElement('div'),
        getAttrs: (element) => (element.querySelector('img') ? null : false),
      },
    ];
  },

  renderHTML({ node, HTMLAttributes }) {
    const { alt } = node.attrs;
    const src = isSafeImageSrc(node.attrs.src) ? node.attrs.src : '';
    const width = clampWidth(node.attrs.width);
    return [
      'figure',
      mergeAttributes(HTMLAttributes, { 'data-width': String(width) }),
      ['img', { src, alt, style: `width: ${width}%`, contenteditable: 'false', draggable: 'false' }],
      ['figcaption', 0],
    ];
  },

  addCommands() {
    return {
      insertFigure:
        ({ src, alt = '', width = DEFAULT_WIDTH, caption = '' }) =>
        ({ commands }) =>
          isSafeImageSrc(src) &&
          commands.insertContent({
            type: this.name,
            attrs: { src, alt, width: clampWidth(width) },
            content: caption ? [{ type: 'text', text: caption }] : undefined,
          }),
      updateFigure:
        (attrs) =>
        ({ commands }) =>
          commands.updateAttributes(this.name, {
            ...attrs,
            ...(attrs.width === undefined ? {} : { width: clampWidth(attrs.width) }),
          }),
    };
  },

  // Clicking the picture selects the figure. Browsers differ on where they would
  // put the cursor, and touch browsers do not move it at all.
  addProseMirrorPlugins() {
    return [
      new Plugin({
        props: {
          decorations: ({ doc }) => markEmptyCaptions(doc),
          handleClickOn: (view, _pos, node, nodePos, event) => {
            if (node.type.name !== this.name || !(event.target instanceof HTMLImageElement)) return false;
            view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, nodePos)));
            return true;
          },
        },
      }),
    ];
  },

  addKeyboardShortcuts() {
    return {
      // A caption is one line: Enter leaves it instead of splitting the image.
      Enter: ({ editor }) => {
        const { $from } = editor.state.selection;
        if ($from.parent.type.name !== this.name) return false;
        const after = $from.after();
        return editor
          .chain()
          .insertContentAt(after, { type: 'paragraph' })
          .setTextSelection(after + 1)
          .run();
      },
    };
  },
});

/**
 * Inside a list, table or quote the break belongs between top-level blocks.
 * A list is divided around the current item, as Word does; its second half
 * keeps counting (see NumberedList).
 */
function breakOutsideBlock(tr: Transaction, pageBreak: NodeType): void {
  const { $from } = tr.selection;
  const block = $from.node(1);
  const isList = block.type.name === 'orderedList' || block.type.name === 'bulletList';
  let at = $from.after(1);
  let hasContentAfter = false;

  if (isList) {
    const isAtItemStart = $from.pos === $from.start(2) + 1;
    const index = $from.index(1) + (isAtItemStart ? 0 : 1);
    if (index === 0) {
      at = $from.before(1);
      hasContentAfter = true;
    } else if (index < block.childCount) {
      const between = isAtItemStart ? $from.before(2) : $from.after(2);
      tr.split(between, 1);
      at = between + 1;
      hasContentAfter = true;
    }
  }

  tr.insert(at, pageBreak.create());
  const next = at + 1;
  if (!hasContentAfter) tr.insert(next, tr.doc.type.schema.nodes.paragraph.create());
  tr.setSelection(Selection.near(tr.doc.resolve(next), 1)).scrollIntoView();
}

export const PageBreak = Node.create({
  name: 'pageBreak',
  group: 'block',
  atom: true,
  selectable: true,
  parseHTML: () => [{ tag: 'div[data-type="page-break"]' }],
  renderHTML: () => [
    'div',
    { 'data-type': 'page-break', role: 'separator', 'aria-label': 'Page break' },
  ],
  addCommands() {
    return {
      insertPageBreak:
        () =>
        ({ commands, tr, dispatch }) => {
          const { $from } = tr.selection;
          if ($from.depth <= 1) return commands.insertContent([{ type: this.name }, { type: 'paragraph' }]);
          if (dispatch) breakOutsideBlock(tr, this.type);
          return true;
        },
    };
  },
  addKeyboardShortcuts() {
    return { 'Mod-Enter': () => insertAfterSelection(this.editor, 'block').insertPageBreak().run() };
  },
});

export const MAX_INDENT = 8;
const INDENTABLE = ['paragraph', 'heading'];

export const BlockIndent = Extension.create({
  name: 'blockIndent',

  addGlobalAttributes() {
    return [
      {
        types: INDENTABLE,
        attributes: {
          indent: {
            default: 0,
            parseHTML: (element) =>
              Math.min(MAX_INDENT, Math.max(0, Number.parseInt(element.dataset.indent ?? '0', 10) || 0)),
            renderHTML: ({ indent }) => (indent ? { 'data-indent': indent } : {}),
          },
        },
      },
    ];
  },

  addCommands() {
    const shift =
      (delta: 1 | -1) =>
      () =>
      ({ editor, commands, state, tr, dispatch }: CommandProps) => {
        if (editor.isActive('listItem')) {
          return delta > 0 ? commands.sinkListItem('listItem') : commands.liftListItem('listItem');
        }
        let changed = false;
        const { from, to } = state.selection;
        state.doc.nodesBetween(from, to, (node, pos) => {
          if (!INDENTABLE.includes(node.type.name)) return;
          const indent = Math.min(MAX_INDENT, Math.max(0, (node.attrs.indent ?? 0) + delta));
          if (indent === node.attrs.indent) return;
          changed = true;
          if (dispatch) tr.setNodeMarkup(pos, undefined, { ...node.attrs, indent });
        });
        return changed;
      };
    return { indentBlock: shift(1), outdentBlock: shift(-1) };
  },

  // Tab stays free outside lists and tables so keyboard users can leave the editor.
  addKeyboardShortcuts() {
    return {
      'Mod-]': () => this.editor.commands.indentBlock(),
      'Mod-[': () => this.editor.commands.outdentBlock(),
    };
  },
});
