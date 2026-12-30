/** Tables: resolves merged cells and widths into complete rows. */
import type { JSONContent } from '@tiptap/core';
import { contentOf } from './content';
import type { ImportContext } from './context';
import { attr, child, children, childVal, flag, isOn, toInt, twips } from './xml';

/** Word's own limit. */
const MAX_COLUMNS = 63;
const TWIPS_PER_PX = 15;
const MIN_COLUMN_PX = 25;
const CELL_PADDING = 220;

interface Cell {
  element: Element | null;
  column: number;
  span: number;
  rows: number;
}

type ConvertCell = (cell: Element, width: number) => JSONContent[];

export function tableLeft(table: Element): number {
  const indent = child(child(table, 'tblPr'), 'tblInd');
  return attr(indent, 'type') === 'pct' ? 0 : (twips(attr(indent, 'w')) ?? 0);
}

export function tableNode(table: Element, context: ImportContext, available: number, convertCell: ConvertCell): JSONContent | null {
  const { warnings } = context;
  const rowElements = contentOf(table, warnings).filter((row) => {
    if (row.localName !== 'tr') return false;
    const isDeleted = !!child(child(row, 'trPr'), 'del');
    if (isDeleted) warnings.add('trackedChanges');
    return !isDeleted;
  });
  const grid = readGrid(rowElements, context);
  const columns = Math.max(0, ...grid.flat().map((cell) => cell.column + cell.span));
  if (!columns) return null;

  const widths = columnWidths(table, grid, columns);
  const headers = headerRows(table, rowElements, context);
  const rows = grid.map((cells, row): JSONContent => {
    const isHeader = headers[row];
    return {
      type: 'tableRow',
      content: cells.map((cell) => {
        const spanned = widths?.slice(cell.column, cell.column + cell.span);
        const width = spanned ? spanned.reduce((sum, w) => sum + w, 0) : (available * cell.span) / columns;
        const content = cell.element ? convertCell(cell.element, Math.max(CELL_PADDING, width - CELL_PADDING)) : [{ type: 'paragraph' }];
        return {
          type: isHeader ? 'tableHeader' : 'tableCell',
          attrs: {
            colspan: cell.span,
            rowspan: cell.rows,
            colwidth: spanned?.map((w) => Math.max(MIN_COLUMN_PX, Math.round(w / TWIPS_PER_PX))) ?? null,
          },
          content: isHeader ? withoutUniformBold(content) : content,
        };
      }),
    };
  });
  return { type: 'table', content: rows };
}

function readGrid(rows: readonly Element[], context: ImportContext): Cell[][] {
  /** The vertically merged cell above each column. */
  let above: (Cell | undefined)[] = [];
  const grid = rows.map((row) => {
    const props = child(row, 'trPr');
    const cells: Cell[] = [];
    const merged: (Cell | undefined)[] = [];
    let column = 0;
    const skip = (count: number) => {
      for (const end = Math.min(MAX_COLUMNS, column + count); column < end; column++) {
        cells.push({ element: null, column, span: 1, rows: 1 });
      }
    };
    skip(toInt(childVal(props, 'gridBefore')) ?? 0);
    for (const element of contentOf(row, context.warnings)) {
      if (element.localName !== 'tc' || column >= MAX_COLUMNS) continue;
      const cellProps = child(element, 'tcPr');
      const span = Math.min(MAX_COLUMNS - column, Math.max(1, toInt(childVal(cellProps, 'gridSpan')) ?? 1));
      const previous = cells.at(-1);
      if (childVal(cellProps, 'hMerge') === 'continue' && previous) {
        previous.span += span;
        column += span;
        continue;
      }
      const vertical = child(cellProps, 'vMerge');
      const continues = vertical && attr(vertical, 'val') !== 'restart' ? above[column] : undefined;
      if (continues && continues.column === column && continues.span === span) {
        continues.rows++;
        merged[column] = continues;
      } else {
        const cell = { element, column, span, rows: 1 };
        cells.push(cell);
        if (vertical) merged[column] = cell;
      }
      column += span;
    }
    skip(toInt(childVal(props, 'gridAfter')) ?? 0);
    above = merged;
    return cells;
  });
  return complete(grid);
}

/** Fills gaps in uneven rows, and shortens spans over rows that hold nothing of their own. */
function complete(grid: Cell[][]): Cell[][] {
  const columns = Math.max(0, ...grid.flat().map((cell) => cell.column + cell.span));
  const taken = grid.map(() => new Set<number>());
  grid.forEach((cells, row) => {
    for (const cell of cells) {
      for (let r = row; r < row + cell.rows; r++) {
        for (let c = cell.column; c < cell.column + cell.span; c++) taken[r].add(c);
      }
    }
  });
  grid.forEach((cells, row) => {
    for (let column = 0; column < columns; column++) {
      if (!taken[row].has(column)) cells.push({ element: null, column, span: 1, rows: 1 });
    }
    cells.sort((a, b) => a.column - b.column);
  });
  grid.forEach((cells, row) => {
    for (const cell of cells) cell.rows -= grid.slice(row + 1, row + cell.rows).filter((below) => !below.length).length;
  });
  return grid.filter((cells) => cells.length);
}

/** Column widths in twips, or null when the file has none. */
function columnWidths(table: Element, grid: readonly Cell[][], columns: number): number[] | null {
  const declared = children(child(table, 'tblGrid'))
    .filter((column) => column.localName === 'gridCol')
    .map((column) => twips(attr(column, 'w')) ?? 0);
  const preferred: number[] = Array(columns).fill(0);
  for (const { element, column, span } of grid.flat()) {
    const width = child(child(element, 'tcPr'), 'tcW');
    if (span === 1 && attr(width, 'type') === 'dxa') preferred[column] ||= twips(attr(width, 'w')) ?? 0;
  }
  const sum = (widths: readonly number[]) => widths.reduce((total, width) => total + width, 0);
  // Some programs write a placeholder grid and put the real widths on the cells.
  const isPlaceholder = preferred.every((width) => width > 0) && sum(declared.slice(0, columns)) < sum(preferred) * 0.6;
  const widths = isPlaceholder ? preferred : declared.slice(0, columns);
  return widths.length === columns && widths.every((width) => width > 0) ? widths : null;
}

/** Leading rows that repeat as headers, or that the table's style sets apart. */
function headerRows(table: Element, rows: readonly Element[], { styles }: ImportContext): boolean[] {
  const marked = rows.map((row) => flag(child(row, 'trPr'), 'tblHeader') ?? false);
  const first = marked.indexOf(false);
  const count = first === -1 ? rows.length : first;
  if (count > 0) return rows.map((_, i) => i < count);
  const props = child(table, 'tblPr');
  return rows.map((_, i) => i === 0 && rows.length > 1 && usesFirstRow(child(props, 'tblLook')) && styles.hasDistinctFirstRow(childVal(props, 'tblStyle')));
}

function usesFirstRow(look: Element | undefined): boolean {
  if (!look) return false;
  const explicit = attr(look, 'firstRow');
  if (explicit !== null) return isOn(look) && !['0', 'false'].includes(explicit);
  return (Number.parseInt(attr(look, 'val') ?? '0', 16) & 0x20) !== 0;
}

/** Header cells are bold already; a mark on all of their text would only repeat that. */
function withoutUniformBold(blocks: JSONContent[]): JSONContent[] {
  const texts = blocks.flatMap((block) => (block.type === 'paragraph' ? (block.content ?? []) : [])).filter((node) => node.type === 'text');
  const isBold = (node: JSONContent) => node.marks?.some((mark) => mark.type === 'bold') || !node.text?.trim();
  if (!texts.every((node) => isBold(node) || node.marks?.some((mark) => mark.type === 'code'))) return blocks;
  for (const node of texts) {
    const marks = node.marks?.filter((mark) => mark.type !== 'bold');
    if (marks?.length) node.marks = marks;
    else delete node.marks;
  }
  return blocks;
}
