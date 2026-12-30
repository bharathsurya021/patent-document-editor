/** Turns table JSON, which may be irregular, into a complete rectangular grid. */
import { children, clamp, numberAttr, type Node } from './nodes';

const MAX_COLUMNS = 63; // Word's limit.
const MIN_COLUMN_PX = 30;

export interface GridCell {
  node: Node;
  row: number;
  column: number;
  colspan: number;
  rowspan: number;
  isHeader: boolean;
}

export interface TableGrid {
  columns: number;
  /** Cells that start in each row, left to right. Every row has at least one. */
  rows: GridCell[][];
  /** Leading rows made of header cells only; they repeat on each page. */
  headerRows: number;
  /** Stored width in CSS px, or null when the column has none. */
  columnWidths: (number | null)[];
}

export function tableGrid(table: Node): TableGrid | null {
  const source = children(table).filter((row) => row.type === 'tableRow');
  const taken: boolean[][] = source.map(() => []);
  const cells: GridCell[] = [];

  source.forEach((rowNode, row) => {
    let column = 0;
    for (const node of children(rowNode)) {
      while (taken[row][column]) column++;
      if (column >= MAX_COLUMNS) break;
      let colspan = clamp(Math.trunc(numberAttr(node, 'colspan', 1)), 1, MAX_COLUMNS - column);
      const free = taken[row].findIndex((used, i) => used && i > column && i < column + colspan);
      if (free !== -1) colspan = free - column;
      const rowspan = clamp(Math.trunc(numberAttr(node, 'rowspan', 1)), 1, source.length - row);
      claim(taken, row, column, colspan, rowspan);
      cells.push({ node, row, column, colspan, rowspan, isHeader: node.type === 'tableHeader' });
      column += colspan;
    }
  });

  const columns = Math.max(0, ...cells.map((cell) => cell.column + cell.colspan));
  if (columns === 0) return null;

  const rows = dropCoveredRows(cells, source.length);
  fillHoles(rows, columns);
  return { columns, rows, headerRows: countHeaderRows(rows), columnWidths: storedWidths(rows, columns) };
}

function claim(taken: boolean[][], row: number, column: number, colspan: number, rowspan: number) {
  for (let r = row; r < row + rowspan; r++) {
    for (let c = column; c < column + colspan; c++) taken[r][c] = true;
  }
}

/** Removes rows in which no cell starts; neither Word nor pdfmake can lay them out. */
function dropCoveredRows(cells: GridCell[], rowCount: number): GridCell[][] {
  const kept = Array.from({ length: rowCount }, (_, row) => row).filter((row) => cells.some((cell) => cell.row === row));
  return kept.map((row, index) =>
    cells
      .filter((cell) => cell.row === row)
      .map((cell) => ({
        ...cell,
        row: index,
        rowspan: kept.filter((r) => r >= cell.row && r < cell.row + cell.rowspan).length,
      })),
  );
}

function fillHoles(rows: GridCell[][], columns: number) {
  const taken: boolean[][] = rows.map(() => []);
  for (const cell of rows.flat()) claim(taken, cell.row, cell.column, cell.colspan, cell.rowspan);
  rows.forEach((cells, row) => {
    for (let column = 0; column < columns; column++) {
      if (!taken[row][column]) {
        cells.push({ node: { type: 'tableCell' }, row, column, colspan: 1, rowspan: 1, isHeader: false });
      }
    }
    cells.sort((a, b) => a.column - b.column);
  });
}

function countHeaderRows(rows: GridCell[][]): number {
  let count = 0;
  while (count < rows.length && rows[count].every((cell) => cell.isHeader)) count++;
  // A header that is the whole table, or that spans into the body, cannot repeat.
  const spansBody = rows.slice(0, count).flat().some((cell) => cell.row + cell.rowspan > count);
  return count === rows.length || spansBody ? 0 : count;
}

function storedWidths(rows: GridCell[][], columns: number): (number | null)[] {
  const widths: (number | null)[] = Array(columns).fill(null);
  for (const cell of rows.flat()) {
    const stored: unknown = cell.node.attrs?.colwidth;
    if (!Array.isArray(stored)) continue;
    for (let i = 0; i < cell.colspan; i++) {
      const width: unknown = stored[i];
      if (typeof width === 'number' && width > 0) widths[cell.column + i] ??= width;
    }
  }
  return widths;
}

/** Resolves column widths to `available`, given in units of `perPx` per CSS px. */
export function resolveWidths(stored: (number | null)[], available: number, perPx: number): number[] {
  const min = Math.min(MIN_COLUMN_PX * perPx, available / stored.length);
  const known = stored.map((width) => (width === null ? null : Math.max(min, width * perPx)));
  const missing = known.filter((width) => width === null).length;
  const used = known.reduce<number>((sum, width) => sum + (width ?? 0), 0);
  const share = missing ? Math.max(min, (available - used) / missing) : 0;
  const widths = known.map((width) => width ?? share);
  const total = widths.reduce((sum, width) => sum + width, 0);
  return total > available ? widths.map((width) => (width * available) / total) : widths;
}
