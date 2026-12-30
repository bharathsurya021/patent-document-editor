import { captionSize, documentFont, headingSize, itemFont, type FontStyle } from '../../fonts';
import { renderTex } from '../math/tex';
import { placeholderText, type ImageMap } from '../shared/images';
import { bulletFor, documentLists, listHangings } from '../shared/lists';
import {
  alignOf, children, clamp, hasInlineContent, headingLevel, indentOf, latexOf, numberAttr, plainText, stringAttr,
  type Node,
} from '../shared/nodes';
import { resolveWidths, tableGrid, type GridCell } from '../shared/tables';
import type { Warnings } from '../shared/warnings';
import { CODE_FONT, type Fonts } from './fonts';
import { inlineText, invalidFormula, sourceText } from './inline';
import { svgNode, type Overlays } from './overlays';
import { CODE_SIZE, COLORS, HEADINGS, LINE_HEIGHT, LIST_GAP, PAGE, PARAGRAPH_GAP } from './theme';

export interface Services {
  fonts: Fonts;
  overlays: Overlays;
  images: ImageMap;
  warnings: Warnings;
}

/** Where blocks sit on the page. All lengths in points. */
interface Place {
  left: number;
  width: number;
  listDepth: number;
  isList: boolean;
  endsList: boolean;
  isHeader: boolean;
  /** Inside a table cell or quote, where blocks cannot be kept together. */
  isFramed: boolean;
  color: string;
}

interface Block {
  /** Left, top, right, bottom. */
  margin: [number, number, number, number];
  [key: string]: unknown;
}

interface ListItemLabel {
  label: string;
  hanging: number;
  /** Where the item's text differs from the document's font. */
  family: string | null;
  size: number | null;
}

const INDENT_STEP = 24;
const QUOTE_STEP = 14;
const LIST_STEP = 18;
const LABEL_GAP = 7;
const MAX_HANGING = 216;
const MIN_TEXT_WIDTH = 72;
const CELL = { x: 5.5, y: 4, line: 0.5 };
const CODE_PADDING = 7;
const MAX_IMAGE_HEIGHT = (PAGE.height - 2 * PAGE.margin) * 0.88;
const PX = 0.75;
const TAB_SIZE = 4;

export class BlockBuilder {
  private readonly labels = new Map<Node, ListItemLabel>();
  /** Outline ids of the enclosing headings, by level. */
  private readonly outline: { id: string; level: number }[] = [];
  private headingCount = 0;
  private readonly font: FontStyle;

  constructor(private readonly services: Services, private readonly doc: Node) {
    const lists = documentLists(doc);
    this.font = documentFont(doc.attrs);
    const measure = (label: string, item: Node) => {
      const own = itemFont(item);
      return this.labelWidth(label, own.size ?? this.font.size, own.family ?? this.font.family, false) + LABEL_GAP;
    };
    const hangings = listHangings(lists, measure, LIST_STEP, MAX_HANGING);
    lists.forEach((list, index) =>
      children(list.node).forEach((item, i) =>
        this.labels.set(item, { label: list.labels[i], hanging: hangings[index], ...itemFont(item) }),
      ),
    );
  }

  build(): Block[] {
    return this.blocks(children(this.doc), {
      left: 0,
      width: PAGE.width - 2 * PAGE.margin,
      listDepth: 0,
      isList: false,
      endsList: false,
      isHeader: false,
      isFramed: false,
      color: COLORS.text,
    });
  }

  private blocks(nodes: readonly Node[], place: Place): Block[] {
    const blocks = nodes.flatMap((node, i) =>
      this.block(node, i < nodes.length - 1 ? { ...place, endsList: false } : place),
    );
    return place.isFramed ? blocks : keepHeadingsWithNext(blocks, 2 * LINE_HEIGHT * this.font.size);
  }

  private block(node: Node, place: Place, label?: ListItemLabel): Block[] {
    switch (node.type) {
      case 'paragraph':
        return [this.paragraph(node, place, label)];
      case 'heading':
        return [this.heading(node, place, label)];
      case 'blockquote':
        return this.quote(node, place);
      case 'codeBlock':
        return [this.codeBlock(node, place)];
      case 'bulletList':
      case 'orderedList':
        return this.list(node, place);
      case 'table':
        return this.table(node, place);
      case 'figure':
        return [this.figure(node, place)];
      case 'blockMath':
        return [this.formula(node, place)];
      case 'horizontalRule':
        return [this.rule(place)];
      case 'pageBreak':
        return [{ text: '', fontSize: 1, lineHeight: 1, pageBreak: 'after', margin: [0, 0, 0, 0] }];
      default:
        return this.unknown(node, place);
    }
  }

  private unknown(node: Node, place: Place): Block[] {
    this.services.warnings.add(`Unsupported content "${node.type ?? 'unknown'}" was exported as plain text.`);
    if (hasInlineContent(node)) return [this.paragraph(node, place)];
    if (children(node).length) return this.blocks(children(node), place);
    return node.text ? [this.paragraph({ type: 'paragraph', content: [{ type: 'text', text: node.text }] }, place)] : [];
  }

  private paragraph(node: Node, place: Place, label?: ListItemLabel): Block {
    const indent = indentOf(node) * INDENT_STEP;
    const gap = place.isList && !place.endsList ? LIST_GAP : PARAGRAPH_GAP * this.font.size;
    return {
      ...this.textLine(node, place, this.font.size, place.isHeader, label),
      margin: [place.left + indent, 0, 0, gap],
    };
  }

  private heading(node: Node, place: Place, label?: ListItemLabel): Block {
    const level = headingLevel(node);
    const { above, below } = HEADINGS[level - 1];
    const size = headingSize(level, this.font.size);
    return {
      ...this.textLine(node, { ...place, color: COLORS.heading }, size, true, label),
      ...this.outlineEntry(plainText(node), level),
      lineHeight: 1.25,
      headlineLevel: level,
      margin: [place.left + indentOf(node) * INDENT_STEP, above, 0, below],
    };
  }

  private textLine(node: Node, place: Place, size: number, bold: boolean, label?: ListItemLabel): object {
    const text = this.inline(children(node), place, size, bold);
    return {
      alignment: alignOf(node),
      ...(label && { leadingIndent: -label.hanging }),
      text: label ? [...this.labelText(label, place, size, bold), ...text] : text.length ? text : '',
    };
  }

  /**
   * The label hangs in the margin of the first line. The unbreakable space
   * after it is stretched so that the text starts exactly at the margin.
   */
  private labelText(item: ListItemLabel, place: Place, blockSize: number, bold: boolean): object[] {
    const { fonts } = this.services;
    const { label, hanging } = item;
    const size = item.size ?? blockSize;
    const family = item.family ?? this.font.family;
    const context = { ...this.services, family, size, bold, color: place.color, maxWidth: hanging };
    const pieces = inlineText([{ type: 'text', text: label }], context).map((piece) => ({ ...piece, noWrap: true }));
    const gap = Math.max(LABEL_GAP / 2, hanging - this.labelWidth(label, size, family, bold));
    const spacing = gap - fonts.widthOf('\u00A0', size, { family });
    return [
      ...pieces,
      {
        text: '\u00A0',
        font: fonts.nameOf(family),
        fontSize: size,
        characterSpacing: spacing,
        noWrap: true,
        preserveTrailingSpaces: true,
      },
    ];
  }

  private labelWidth(label: string, size: number, family: string, bold: boolean): number {
    const { fonts } = this.services;
    const typeface = { family, bold };
    return fonts.split(label, typeface).reduce((sum, piece) => sum + fonts.widthOfPiece(piece, size, typeface), 0);
  }

  private outlineEntry(text: string, level: number): object {
    const title = text.replace(/\s+/g, ' ').trim();
    if (!title) return {};
    while (this.outline.length && this.outline[this.outline.length - 1].level >= level) this.outline.pop();
    const parent = this.outline[this.outline.length - 1];
    const id = `heading-${++this.headingCount}`;
    this.outline.push({ id, level });
    return { id, outline: true, outlineText: title, outlineExpanded: true, outlineParentId: parent?.id };
  }

  private quote(node: Node, place: Place): Block[] {
    const content = this.blocks(children(node), {
      ...place,
      left: 0,
      width: Math.max(1, place.width - QUOTE_STEP),
      isList: false,
      endsList: false,
      isFramed: true,
      color: COLORS.muted,
    });
    if (!content.length) return [];
    trimEnd(content);
    return [
      frame(content, [place.left, 2, 0, 10], place.width - QUOTE_STEP, {
        hLineWidth: () => 0,
        vLineWidth: (i: number) => (i === 0 ? 2.25 : 0),
        vLineColor: () => COLORS.border,
        paddingLeft: () => QUOTE_STEP - 2.25,
        paddingRight: () => 0,
        paddingTop: () => 1,
        paddingBottom: () => 1,
      }),
    ];
  }

  private codeBlock(node: Node, place: Place): Block {
    const source = plainText(node).replace(/\r\n?/g, '\n').split('\n').map(expandTabs).join('\n');
    const code: Block = {
      text: this.source(source, place),
      font: CODE_FONT,
      fontSize: CODE_SIZE,
      lineHeight: 1.3,
      alignment: 'left',
      preserveLeadingSpaces: true,
      preserveTrailingSpaces: true,
      margin: [0, 0, 0, 0],
    };
    return frame([code], [place.left, 2, 0, 10], place.width - 2 * CODE_PADDING, {
      hLineWidth: () => 0,
      vLineWidth: () => 0,
      fillColor: () => COLORS.codeFill,
      paddingLeft: () => CODE_PADDING,
      paddingRight: () => CODE_PADDING,
      paddingTop: () => CODE_PADDING - 1,
      paddingBottom: () => CODE_PADDING - 1,
    });
  }

  private list(node: Node, place: Place): Block[] {
    const items = children(node);
    const endsList = !place.isList || place.endsList;
    const bullet = { label: bulletFor(place.listDepth), hanging: LIST_STEP };
    return items.flatMap((item, i) => {
      const label = (node.type === 'orderedList' && this.labels.get(item)) || { ...bullet, ...itemFont(item) };
      const shift = Math.min(label.hanging, Math.max(0, place.width - MIN_TEXT_WIDTH));
      return this.listItem(item, label, {
        ...place,
        left: place.left + shift,
        width: place.width - shift,
        listDepth: place.listDepth + 1,
        isList: true,
        endsList: endsList && i === items.length - 1,
      });
    });
  }

  /** Only the first paragraph is labelled; the rest of the item aligns with its text. */
  private listItem(item: Node, label: ListItemLabel, place: Place): Block[] {
    const [first, ...rest] = children(item);
    const notLast = { ...place, endsList: false };
    if (first?.type === 'paragraph' || first?.type === 'heading') {
      return [...this.block(first, rest.length ? notLast : place, label), ...this.blocks(rest, place)];
    }
    return [this.paragraph({ type: 'paragraph' }, notLast, label), ...this.blocks(children(item), place)];
  }

  private table(node: Node, place: Place): Block[] {
    const grid = tableGrid(node);
    if (!grid) return [];
    const lines = CELL.line * (grid.columns + 1);
    const outer = resolveWidths(grid.columnWidths, place.width - lines, PX);
    const body: object[][] = grid.rows.map(() => Array.from({ length: grid.columns }, () => ({ text: '' })));
    for (const cell of grid.rows.flat()) body[cell.row][cell.column] = this.cell(cell, outer, place);
    return [
      {
        margin: [place.left, 3, 0, 11],
        table: {
          headerRows: grid.headerRows,
          keepWithHeaderRows: grid.headerRows ? 1 : 0,
          widths: outer.map((width) => Math.max(1, width - 2 * CELL.x)),
          body,
        },
        layout: {
          hLineWidth: () => CELL.line,
          vLineWidth: () => CELL.line,
          hLineColor: () => COLORS.border,
          vLineColor: () => COLORS.border,
          paddingLeft: () => CELL.x,
          paddingRight: () => CELL.x,
          paddingTop: () => CELL.y,
          paddingBottom: () => CELL.y,
        },
      },
    ];
  }

  private cell(cell: GridCell, widths: number[], place: Place): object {
    const width = widths.slice(cell.column, cell.column + cell.colspan).reduce((sum, w) => sum + w, 0);
    const stack = this.blocks(children(cell.node), {
      left: 0,
      width: Math.max(1, width - 2 * CELL.x),
      listDepth: place.listDepth,
      isList: false,
      endsList: false,
      isHeader: cell.isHeader,
      isFramed: true,
      color: COLORS.text,
    });
    trimEnd(stack);
    return {
      stack: stack.length ? stack : [{ text: '' }],
      ...(cell.colspan > 1 && { colSpan: cell.colspan }),
      ...(cell.rowspan > 1 && { rowSpan: cell.rowspan }),
      ...(cell.isHeader && { fillColor: COLORS.headerFill }),
    };
  }

  private figure(node: Node, place: Place): Block {
    const image = this.services.images.get(stringAttr(node, 'src'));
    const caption = children(node);
    const stack: object[] = [];
    if (image) {
      const wanted = (place.width * clamp(numberAttr(node, 'width', 100), 10, 100)) / 100;
      const scale = Math.min(wanted / image.width, MAX_IMAGE_HEIGHT / image.height);
      stack.push({
        image: imageKey(stringAttr(node, 'src'), this.services.images),
        width: image.width * scale,
        height: image.height * scale,
        alignment: 'center',
      });
    } else {
      const text = { type: 'text', text: placeholderText(node), marks: [{ type: 'italic' }] };
      stack.push({ text: this.inline([text], place, this.font.size, false), alignment: 'center' });
    }
    if (caption.length) {
      const muted = { ...place, color: COLORS.muted };
      stack.push({
        text: this.inline(caption, muted, captionSize(this.font.size), false),
        alignment: 'center',
        margin: [0, 5, 0, 0],
      });
    }
    return { stack, unbreakable: true, margin: [place.left, 6, 0, 12] };
  }

  private formula(node: Node, place: Place): Block {
    const latex = latexOf(node);
    const margin: Block['margin'] = [place.left, 4, 0, 11];
    try {
      const drawing = renderTex(latex, true);
      this.services.fonts.checkFormula(drawing.svg);
      const scale = Math.min(
        this.font.size * 1.1,
        place.width / drawing.width,
        MAX_IMAGE_HEIGHT / (drawing.ascent + drawing.descent),
      );
      return { ...svgNode(drawing, scale, place.color), alignment: 'center', margin };
    } catch {
      if (latex.trim()) this.services.warnings.add(invalidFormula(latex));
      return { text: this.source(latex, place), alignment: 'center', margin };
    }
  }

  private rule(place: Place): Block {
    const line = { type: 'line', x1: 0, y1: 0, x2: place.width, y2: 0, lineWidth: 0.75, lineColor: COLORS.rule };
    return { canvas: [line], margin: [place.left, 6, 0, 13] };
  }

  private source(text: string, place: Place): object[] {
    return sourceText(text, CODE_SIZE, { ...this.services, color: place.color, maxWidth: place.width });
  }

  private inline(nodes: readonly Node[], place: Place, size: number, bold: boolean): object[] {
    return inlineText(nodes, { ...this.services, family: this.font.family, size, bold, color: place.color, maxWidth: place.width });
  }
}

/** A one-cell table, the only pdfmake box that can carry a fill or side bar across pages. */
function frame(content: Block[], margin: Block['margin'], width: number, layout: object): Block {
  return { margin, table: { widths: [Math.max(1, width)], body: [[{ stack: content }]] }, layout };
}

/**
 * Keeps each heading on the page of the block below it. pdfmake's own hook
 * for this lays the whole document out again for every heading it moves, so
 * instead the heading reserves some room below itself, and the next block
 * moves back up into it.
 */
function keepHeadingsWithNext(blocks: Block[], twoLines: number): Block[] {
  return blocks.map((block, i) => {
    const next = blocks[i + 1];
    if (block.headlineLevel === undefined || !next || next.pageBreak) return block;
    const room = next.table ? 2 * twoLines : next.unbreakable ? reservedHeight(next, twoLines) : twoLines;
    next.margin = [next.margin[0], next.margin[1] - room, next.margin[2], next.margin[3]];
    return {
      stack: [block, { text: '', fontSize: 0.1, margin: [0, room, 0, 0] }],
      unbreakable: true,
      margin: [0, 0, 0, 0],
    };
  });
}

/** Height a figure needs: its image, plus a line for the caption. */
function reservedHeight(figure: Block, caption: number): number {
  const image = (figure.stack as { height?: number }[])[0];
  return Math.min((image.height ?? 0) + caption, MAX_IMAGE_HEIGHT);
}

/** Removes the gap below the last block, which would double the frame's padding. */
function trimEnd(blocks: Block[]) {
  const last = blocks[blocks.length - 1];
  if (last) last.margin = [last.margin[0], last.margin[1], last.margin[2], 0];
}

function expandTabs(line: string): string {
  let out = '';
  for (const character of line) {
    out += character === '\t' ? ' '.repeat(TAB_SIZE - (out.length % TAB_SIZE)) : character;
  }
  return out;
}

/** pdfmake looks images up by name. */
export function imageKey(src: string, images: ImageMap): string {
  return `image-${[...images.keys()].indexOf(src)}`;
}
