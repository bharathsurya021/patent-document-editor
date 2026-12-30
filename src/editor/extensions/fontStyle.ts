/** Font and size: a mark for passages, and attributes on `doc` for the whole document. */
import { Extension, Mark } from '@tiptap/core';
import { Document } from '@tiptap/extension-document';
import type { Mark as PMMark, Node as PMNode } from '@tiptap/pm/model';
import { Plugin, type EditorState, type Transaction } from '@tiptap/pm/state';
import {
  captionSize,
  DEFAULT_FONT,
  documentFont,
  FONT_MARK,
  FONT_SIZES,
  fontStack,
  headingSize,
  normalizeFontFamily,
  normalizeFontSize,
  type FontStyle,
} from '../fonts';

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    fontStyle: {
      setFontFamily: (family: string) => ReturnType;
      /** In points. */
      setFontSize: (size: number) => ReturnType;
      /** Moves the selected text to the next larger (1) or smaller (-1) common size. */
      stepFontSize: (direction: 1 | -1) => ReturnType;
      /** Returns the selection to the document's font and size. */
      unsetFont: () => ReturnType;
      /** Changes the font of all text without one of its own; `everywhere` drops those first. */
      setDocumentFont: (font: Partial<FontStyle>, options?: { everywhere?: boolean }) => ReturnType;
    };
  }
}

/** Shown in the menus; `keys` are how browsers report them. */
export const FONT_SIZE_SHORTCUTS = {
  larger: { label: 'Mod+Shift+>', keys: ['Mod-Shift->', 'Mod-Shift-.'] },
  smaller: { label: 'Mod+Shift+<', keys: ['Mod-Shift-<', 'Mod-Shift-,'] },
} as const;

const POINTS: Record<string, number> = { pt: 1, px: 0.75 };

function parseSize(css: string): number | null {
  const match = /^([\d.]+)(pt|px)$/.exec(css.trim());
  return match ? normalizeFontSize(Number(match[1]) * POINTS[match[2]]) : null;
}

/** The nearest value set on a span or on the spans directly around it. */
function fromSpans<T>(element: HTMLElement, read: (style: CSSStyleDeclaration) => T | null): T | null {
  for (let span: HTMLElement | null = element; span?.tagName === 'SPAN'; span = span.parentElement) {
    const value = read(span.style);
    if (value !== null) return value;
  }
  return null;
}
const familyOf = (element: HTMLElement) => fromSpans(element, (style) => normalizeFontFamily(style.fontFamily));
const sizeOf = (element: HTMLElement) => fromSpans(element, (style) => parseSize(style.fontSize));

export const DocumentWithFont = Document.extend({
  addAttributes() {
    return {
      fontFamily: { default: DEFAULT_FONT.family, rendered: false },
      fontSize: { default: DEFAULT_FONT.size, rendered: false },
    };
  },
});

export const FontMark = Mark.create({
  name: FONT_MARK,
  priority: 101,

  addAttributes() {
    return {
      fontFamily: {
        default: null,
        parseHTML: familyOf,
        renderHTML: (attrs) => {
          const family = normalizeFontFamily(attrs.fontFamily);
          return family ? { style: `font-family: ${fontStack(family)}` } : {};
        },
      },
      fontSize: {
        default: null,
        parseHTML: sizeOf,
        renderHTML: (attrs) => {
          const size = normalizeFontSize(attrs.fontSize);
          return size ? { style: `font-size: ${size}pt` } : {};
        },
      },
    };
  },

  parseHTML() {
    return [
      {
        tag: 'span',
        consuming: false,
        getAttrs: (element) => (familyOf(element) !== null || sizeOf(element) !== null) && null,
      },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    return ['span', HTMLAttributes, 0];
  },
});

/** The font text has in `parent` when no mark applies. */
export function blockFont(doc: PMNode, parent: PMNode): FontStyle {
  const { family, size } = documentFont(doc.attrs);
  if (parent.type.name === 'heading') return { family, size: headingSize(Number(parent.attrs.level), size) };
  return { family, size: parent.type.name === 'figure' ? captionSize(size) : size };
}

export function effectiveFont(marks: readonly PMMark[], base: FontStyle): FontStyle {
  const attrs = marks.find((mark) => mark.type.name === FONT_MARK)?.attrs;
  return {
    family: normalizeFontFamily(attrs?.fontFamily) ?? base.family,
    size: normalizeFontSize(attrs?.fontSize) ?? base.size,
  };
}

/** The font at the cursor or of the selection; null where the selection mixes several. */
export function selectedFont({ doc, selection, storedMarks }: EditorState): { family: string | null; size: number | null } {
  if (selection.empty) {
    const { $from } = selection;
    return effectiveFont(storedMarks ?? $from.marks(), blockFont(doc, $from.parent));
  }
  let found: { family: string | null; size: number | null } | null = null;
  for (const { $from, $to } of selection.ranges) {
    doc.nodesBetween($from.pos, $to.pos, (node, _pos, parent) => {
      if (!node.isInline || !parent || node.type.name === 'hardBreak') return;
      const font = effectiveFont(node.marks, blockFont(doc, parent));
      if (!found) found = font;
      else {
        if (found.family !== font.family) found.family = null;
        if (found.size !== font.size) found.size = null;
      }
    });
  }
  return found ?? effectiveFont([], blockFont(doc, selection.$from.parent));
}

/** Rewrites the font of the selected text. Values the block has anyway are not stored. */
function changeFont(tr: Transaction, state: EditorState, change: (font: FontStyle) => FontStyle): void {
  const type = state.schema.marks[FONT_MARK];
  const markFor = (marks: readonly PMMark[], parent: PMNode): PMMark | null => {
    const base = blockFont(tr.doc, parent);
    const next = change(effectiveFont(marks, base));
    const attrs = {
      fontFamily: next.family === base.family ? null : next.family,
      fontSize: next.size === base.size ? null : next.size,
    };
    return attrs.fontFamily === null && attrs.fontSize === null ? null : type.create(attrs);
  };

  const { selection } = tr;
  if (selection.empty) {
    const marks = tr.storedMarks ?? state.storedMarks ?? selection.$from.marks();
    const mark = markFor(marks, selection.$from.parent);
    const others = type.removeFromSet(marks);
    tr.setStoredMarks(mark ? mark.addToSet(others) : others);
    return;
  }
  for (const { $from, $to } of selection.ranges) {
    tr.doc.nodesBetween($from.pos, $to.pos, (node, pos, parent) => {
      if (!node.isInline || !parent) return;
      const from = Math.max(pos, $from.pos);
      const to = Math.min(pos + node.nodeSize, $to.pos);
      const mark = markFor(node.marks, parent);
      if (mark) tr.addMark(from, to, mark);
      else tr.removeMark(from, to, type);
    });
  }
}

export const FontStyles = Extension.create({
  name: 'fontStyle',

  addCommands() {
    return {
      setFontFamily:
        (value) =>
        ({ tr, state, dispatch }) => {
          const family = normalizeFontFamily(value);
          if (family !== null && dispatch) changeFont(tr, state, (font) => ({ ...font, family }));
          return family !== null;
        },
      setFontSize:
        (value) =>
        ({ tr, state, dispatch }) => {
          const size = normalizeFontSize(value);
          if (size !== null && dispatch) changeFont(tr, state, (font) => ({ ...font, size }));
          return size !== null;
        },
      stepFontSize:
        (direction) =>
        ({ tr, state, dispatch }) => {
          if (dispatch) changeFont(tr, state, (font) => ({ ...font, size: nextSize(font.size, direction) }));
          return true;
        },
      unsetFont:
        () =>
        ({ tr, state, dispatch }) => {
          if (!dispatch) return true;
          const type = state.schema.marks[FONT_MARK];
          for (const { $from, $to } of tr.selection.ranges) tr.removeMark($from.pos, $to.pos, type);
          tr.removeStoredMark(type);
          return true;
        },
      setDocumentFont:
        (font, { everywhere = false } = {}) =>
        ({ tr, dispatch }) => {
          if (!dispatch) return true;
          const next = documentFont({
            fontFamily: font.family ?? tr.doc.attrs.fontFamily,
            fontSize: font.size ?? tr.doc.attrs.fontSize,
          });
          if (everywhere) tr.removeMark(0, tr.doc.content.size, tr.doc.type.schema.marks[FONT_MARK]);
          tr.setDocAttribute('fontFamily', next.family);
          tr.setDocAttribute('fontSize', next.size);
          return true;
        },
    };
  },

  addKeyboardShortcuts() {
    const step = (direction: 1 | -1) => () => this.editor.commands.stepFontSize(direction);
    return Object.fromEntries([
      ...FONT_SIZE_SHORTCUTS.larger.keys.map((key) => [key, step(1)]),
      ...FONT_SIZE_SHORTCUTS.smaller.keys.map((key) => [key, step(-1)]),
    ]);
  },

  addProseMirrorPlugins() {
    return [new Plugin({ props: { attributes: (state) => ({ style: documentStyle(state.doc) }) } })];
  },
});

function nextSize(size: number, direction: 1 | -1): number {
  const next = direction > 0 ? FONT_SIZES.find((other) => other > size) : FONT_SIZES.findLast((other) => other < size);
  return next ?? size;
}

/** Heading and caption sizes are set here so that they match the exports exactly. */
function documentStyle(doc: PMNode): string {
  const { family, size } = documentFont(doc.attrs);
  const headings = [1, 2, 3, 4].map((level) => `--aie-h${level}: ${headingSize(level, size)}pt`);
  return [`font-family: ${fontStack(family)}`, `font-size: ${size}pt`, ...headings, `--aie-caption: ${captionSize(size)}pt`].join('; ');
}
