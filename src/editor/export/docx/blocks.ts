import {
  AlignmentType,
  BorderStyle,
  HeadingLevel,
  ImageRun,
  PageBreak,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableLayoutType,
  TableRow,
  VerticalAlignTable,
  WidthType,
  type IParagraphOptions,
} from 'docx';
import { captionSize, headingSize, itemFont } from '../../fonts';
import { placeholderText, type ImageMap } from '../shared/images';
import {
  alignOf, children, clamp, hasInlineContent, headingLevel, indentOf, numberAttr, plainText, stringAttr, type Node,
} from '../shared/nodes';
import { resolveWidths, tableGrid, type GridCell } from '../shared/tables';
import { cleanText } from '../shared/xml';
import { excerpt, type Warnings } from '../shared/warnings';
import { codeRuns, inlineRuns } from './inline';
import type { Formulas } from './math';
import { LIST_STEP, type Marker, type NumberingPlan } from './numbering';
import { COLORS, halfPoints, PARAGRAPH_GAP, STYLE } from './styles';

export type Block = Paragraph | Table;

export interface Services {
  numbering: NumberingPlan;
  formulas: Formulas;
  images: ImageMap;
  warnings: Warnings;
  /** Size of the document's text, in pt. */
  size: number;
}

/** Where blocks sit on the page. All lengths in twips. */
export interface Place {
  left: number;
  width: number;
  listDepth: number;
  isList: boolean;
  isHeader: boolean;
  inTable: boolean;
  /** The block ends a list, so it takes the normal gap to the text below. */
  endsList?: boolean;
  /** Position of the enclosing quote's bar, if any. */
  quoteBar?: number;
}

const INDENT_STEP = 480;
const QUOTE_STEP = 360;
const CELL_MARGIN = { x: 110, y: 50 };
const MIN_TEXT_WIDTH = 1440;
const MAX_IMAGE_HEIGHT = 12_400;
const TWIPS_PER_PX = 15;
/** Word allows a border at most 31 pt away from the text. */
const MAX_BORDER_SPACE = 31;

const ALIGN = {
  left: AlignmentType.LEFT,
  center: AlignmentType.CENTER,
  right: AlignmentType.RIGHT,
  justify: AlignmentType.JUSTIFIED,
} as const;
const HEADINGS = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3, HeadingLevel.HEADING_4];

export class BlockBuilder {
  constructor(private readonly services: Services) {}

  blocks(nodes: readonly Node[], place: Place): Block[] {
    return nodes.flatMap((node, i) =>
      this.block(node, place.endsList && i < nodes.length - 1 ? { ...place, endsList: false } : place),
    );
  }

  private block(node: Node, place: Place, marker?: Marker): Block[] {
    switch (node.type) {
      case 'paragraph':
        return [this.paragraph(node, place, marker)];
      case 'heading':
        return [this.paragraph(node, place, marker, HEADINGS[headingLevel(node) - 1])];
      case 'blockquote':
        return this.blocks(children(node), {
          ...narrow(place, QUOTE_STEP),
          isList: false,
          quoteBar: place.left + QUOTE_STEP / 4,
        });
      case 'codeBlock':
        return [this.codeBlock(node, place)];
      case 'bulletList':
      case 'orderedList':
        return this.list(node, place);
      case 'table':
        return this.table(node, place);
      case 'figure':
        return this.figure(node, place);
      case 'blockMath':
        return [
          new Paragraph({
            ...this.frame(place),
            alignment: AlignmentType.CENTER,
            children: [this.services.formulas.render(node, true, place.width / TWIPS_PER_PX, this.services.size)],
          }),
        ];
      case 'horizontalRule':
        return [
          new Paragraph({
            ...this.frame(place),
            spacing: { before: 60, after: 200, line: 120 },
            border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: COLORS.rule, space: 1 } },
          }),
        ];
      case 'pageBreak':
        return [new Paragraph({ children: [new PageBreak()], spacing: { before: 0, after: 0 } })];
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

  private paragraph(node: Node, place: Place, marker?: Marker, heading?: IParagraphOptions['heading']): Paragraph {
    const align = alignOf(node);
    const left = place.left + indentOf(node) * INDENT_STEP;
    const { warnings, formulas, size } = this.services;
    return new Paragraph({
      ...this.frame({ ...place, left }, marker?.hanging),
      heading,
      style: heading ? undefined : bodyStyle(place),
      alignment: align && ALIGN[align],
      spacing: place.endsList && !heading ? { after: PARAGRAPH_GAP } : undefined,
      numbering: marker && { reference: marker.reference, level: marker.level, instance: 0 },
      // The paragraph mark decides how the label looks.
      run: marker && labelFont(node),
      children: inlineRuns(children(node), {
        warnings,
        formulas,
        bold: place.isHeader,
        size: heading ? headingSize(headingLevel(node), size) : size,
        maxWidth: place.width / TWIPS_PER_PX,
      }),
    });
  }

  /** Indentation, plus the bar of an enclosing quote. */
  private frame(place: Place, hanging = 0): Pick<IParagraphOptions, 'indent' | 'border'> {
    const indent = place.left || hanging ? { left: place.left, hanging: hanging || undefined } : undefined;
    if (place.quoteBar === undefined) return { indent };
    const space = clamp(Math.round((place.left - hanging - place.quoteBar) / 20), 0, MAX_BORDER_SPACE);
    return { indent, border: { left: { style: BorderStyle.SINGLE, size: 18, color: COLORS.border, space } } };
  }

  private codeBlock(node: Node, place: Place): Paragraph {
    const edge = { style: BorderStyle.SINGLE, size: 4, color: COLORS.codeFill, space: 5 };
    return new Paragraph({
      style: STYLE.code,
      indent: { left: place.left + 120, right: 120 },
      shading: { type: ShadingType.CLEAR, color: 'auto', fill: COLORS.codeFill },
      border: { top: edge, bottom: edge, left: edge, right: edge },
      children: codeRuns(plainText(node)),
    });
  }

  private list(node: Node, place: Place): Block[] {
    const isOrdered = node.type === 'orderedList';
    const { numbering } = this.services;
    const inner = (hanging: number): Place => ({
      ...narrow(place, hanging),
      listDepth: place.listDepth + 1,
      isList: true,
    });
    const endsList = !place.isList || place.endsList;
    const items = children(node);
    return items.flatMap((item, i) => {
      const marker = isOrdered
        ? numbering.ordered(item, inner(numbering.hanging(item)).left)
        : numbering.bullet(place.listDepth, inner(LIST_STEP).left);
      return this.listItem(item, { ...inner(marker.hanging), endsList: endsList && i === items.length - 1 }, marker);
    });
  }

  /** Only the first paragraph is numbered; the rest of the item aligns with its text. */
  private listItem(item: Node, place: Place, marker: Marker): Block[] {
    const [first, ...rest] = children(item);
    if (first?.type === 'paragraph' || first?.type === 'heading') {
      const isLast = rest.length === 0;
      return [...this.block(first, isLast ? place : { ...place, endsList: false }, marker), ...this.blocks(rest, place)];
    }
    // Word can only number a paragraph, so other content gets one above it.
    return [this.paragraph({ type: 'paragraph' }, { ...place, endsList: false }, marker), ...this.blocks(children(item), place)];
  }

  private table(node: Node, place: Place): Block[] {
    const grid = tableGrid(node);
    if (!grid) return [];
    const widths = resolveWidths(grid.columnWidths, place.width, TWIPS_PER_PX).map(Math.floor);
    const total = widths.reduce((sum, width) => sum + width, 0);
    const line = { style: BorderStyle.SINGLE, size: 4, color: COLORS.border };
    const table = new Table({
      layout: TableLayoutType.FIXED,
      width: { size: total, type: WidthType.DXA },
      indent: { size: place.left, type: WidthType.DXA },
      columnWidths: widths,
      margins: {
        marginUnitType: WidthType.DXA,
        top: CELL_MARGIN.y,
        bottom: CELL_MARGIN.y,
        left: CELL_MARGIN.x,
        right: CELL_MARGIN.x,
      },
      borders: { top: line, bottom: line, left: line, right: line, insideHorizontal: line, insideVertical: line },
      rows: grid.rows.map(
        (cells, row) =>
          new TableRow({
            tableHeader: row < grid.headerRows,
            children: cells.map((cell) => this.cell(cell, widths, place)),
          }),
      ),
    });
    // Word merges adjacent tables and needs a paragraph at the end of a cell.
    return [table, new Paragraph({ spacing: { before: 0, after: 0, line: 160, lineRule: 'exact' } })];
  }

  private cell(cell: GridCell, widths: number[], place: Place): TableCell {
    const width = widths.slice(cell.column, cell.column + cell.colspan).reduce((sum, w) => sum + w, 0);
    const content = this.blocks(children(cell.node), {
      left: 0,
      width: Math.max(1, width - 2 * CELL_MARGIN.x),
      listDepth: place.listDepth,
      isList: false,
      isHeader: cell.isHeader,
      inTable: true,
    });
    return new TableCell({
      columnSpan: cell.colspan > 1 ? cell.colspan : undefined,
      rowSpan: cell.rowspan > 1 ? cell.rowspan : undefined,
      width: { size: width, type: WidthType.DXA },
      verticalAlign: VerticalAlignTable.TOP,
      shading: cell.isHeader ? { type: ShadingType.CLEAR, color: 'auto', fill: COLORS.headerFill } : undefined,
      children: content.length ? content : [new Paragraph({ style: STYLE.table })],
    });
  }

  private figure(node: Node, place: Place): Block[] {
    const image = this.services.images.get(stringAttr(node, 'src'));
    const hasCaption = children(node).length > 0;
    const base = { ...this.frame(place), alignment: AlignmentType.CENTER, keepNext: hasCaption };
    const out: Block[] = [];
    if (image) {
      const wanted = (place.width * clamp(numberAttr(node, 'width', 100), 10, 100)) / 100;
      const scale = Math.min(wanted / image.width, MAX_IMAGE_HEIGHT / image.height) / TWIPS_PER_PX;
      const alt = cleanText(stringAttr(node, 'alt'));
      const picture = new ImageRun({
        type: image.type,
        data: image.data,
        transformation: { width: Math.max(1, image.width * scale), height: Math.max(1, image.height * scale) },
        altText: { name: excerpt(alt) || 'Image', description: alt },
      });
      out.push(new Paragraph({ ...base, spacing: { before: 120, after: hasCaption ? 0 : 200 }, children: [picture] }));
    } else {
      const text = { type: 'text', text: placeholderText(node), marks: [{ type: 'italic' }] };
      out.push(new Paragraph({ ...base, children: this.inline([text], place, this.services.size) }));
    }
    if (hasCaption) {
      out.push(new Paragraph({ ...base, keepNext: false, style: 'Caption', children: this.inline(children(node), place, captionSize(this.services.size)) }));
    }
    return out;
  }

  private inline(nodes: readonly Node[], place: Place, size: number) {
    const { warnings, formulas } = this.services;
    return inlineRuns(nodes, { warnings, formulas, bold: false, size, maxWidth: place.width / TWIPS_PER_PX });
  }
}

function labelFont(paragraph: Node): IParagraphOptions['run'] {
  const { family, size } = itemFont({ content: [paragraph] });
  if (!family && !size) return undefined;
  return { font: family ?? undefined, size: size ? halfPoints(size) : undefined };
}

function bodyStyle(place: Place): string | undefined {
  if (place.isList) return 'ListParagraph';
  if (place.quoteBar !== undefined) return STYLE.quote;
  return place.inTable ? STYLE.table : undefined;
}

/** Moves the text right by `step`, but never leaves less than a readable width. */
function narrow(place: Place, step: number): Place {
  const shift = Math.min(step, Math.max(0, place.width - MIN_TEXT_WIDTH));
  return { ...place, left: place.left + shift, width: place.width - shift };
}
