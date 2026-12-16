import { readDelimitedRows } from './delimited-text';
import type { Editor } from './editor';
import { HTMLExporter } from './exporters/html-exporter';
import { Node, type Attributes } from './schema';
import { inheritBlockLineage } from './schema/block-lineage';
import { CellSelection, NodeSelection, Selection } from './selection';
import type { TableAppearance } from './table-appearance';
import { TableMap, type TableCellInfo, type TableRect } from './table-map';
import type { EditorState } from './state';
import { comparePaths, getNodeAtPath, replaceNodeAtPath } from './transaction/path';
import { nodeRangeAtPath } from './transaction/mapping';
import { Step } from './transaction/step';
import { pasteRichTableCells } from './table-clipboard';

const CELL_NAMES = new Set(['table_cell', 'table_header']);
const MIN_COLUMN_WIDTH = 40;
const MAX_COLUMN_WIDTH = 2_000;

function pathKey(path: readonly number[]): string { return path.join('.'); }

function cellPathFromSelection({ state: { doc, selection } }: Editor): readonly number[] | null {
  if (selection instanceof CellSelection) return selection.headCellPath;
  // Projected text points can be inside a table even for Select All or a gap before it.
  if (selection.kind === 'all' || selection.kind === 'gap') return null;
  const start = selection.path;
  for (let length = start.length; length >= 3; length--) {
    const path = start.slice(0, length);
    if (!CELL_NAMES.has(getNodeAtPath(doc, path).type.name)) continue;
    if ('structuralFrom' in selection) {
      const { from, to } = nodeRangeAtPath(doc, path);
      return selection.structuralFrom > from && selection.structuralTo < to ? path : null;
    }
    return path.every((n, i) => selection.endPath[i] === n) ? path : null;
  }
  return null;
}

export interface ActiveTableCell {
  readonly tablePath: readonly number[];
  readonly table: Node;
  readonly map: TableMap;
  readonly cell: TableCellInfo;
}

export function getActiveTableCell(editor: Editor, requestedPath?: readonly number[]): ActiveTableCell | null {
  const cellPath = requestedPath ?? cellPathFromSelection(editor);
  if (!cellPath || cellPath.length < 3) return null;
  const tablePath = cellPath.slice(0, -2);
  try {
    const table = getNodeAtPath(editor.state.doc, tablePath);
    if (table.type.name !== 'table') return null;
    const map = TableMap.create(table, tablePath);
    const cell = map.cellInfo(cellPath);
    return cell ? { tablePath: Object.freeze(tablePath), table, map, cell } : null;
  } catch { return null; }
}

/** Clear row heights and cap vertical cell padding at one point in a single undo step. */
export function compactTableRows(editor: Editor): boolean {
  if (!editor.editable) return false;
  const { selection } = editor.state;
  const path = selection instanceof NodeSelection && selection.nodeType === 'table' ? selection.nodePath : undefined;
  const target = getActiveTableCell(editor, path && [...path, 0, 0]);
  if (!target?.map.valid) return false;
  const tr = editor.createTransaction();
  const parent = target.table.attrs.appearance as TableAppearance | undefined;
  target.table.content.forEach((row, index) => {
    if (row.attrs.rowHeight) tr.setNodeAttrs([...target.tablePath, index], { rowHeight: undefined });
  });
  for (const { path, node } of target.map.cells) {
    if (!node.type.spec.attrs?.appearance) return false;
    const own = node.attrs.appearance as TableAppearance | undefined;
    // The standard editor supplies 9px by 12px only for unstyled cells.
    const plain = !own && !parent;
    const padding = plain ? { left: 9, right: 9 } : { ...own?.padding };
    let changed = false;
    for (const side of ['top', 'bottom'] as const) {
      if (plain || (own?.padding?.[side] ?? parent?.padding?.[side] ?? 0) > 1) {
        padding[side] = 1;
        changed = true;
      }
    }
    if (changed) tr.setNodeAttrs(path, { appearance: { unit: 'pt', ...own, padding } });
  }
  return tr.docChanged && editor.dispatch(tr);
}

function normalizedWidths(cell: Node, colspan = Number(cell.attrs.colspan) || 1): number[] | null {
  const source = Array.isArray(cell.attrs.colwidth) ? cell.attrs.colwidth : [];
  const widths = Array.from({ length: colspan }, (_, index) => {
    const width = Number(source[index]);
    return Number.isFinite(width) && width >= MIN_COLUMN_WIDTH && width <= MAX_COLUMN_WIDTH ? width : 0;
  });
  return widths.some(Boolean) ? widths : null;
}

function cellAttrs(cell: Node, overrides: Attributes = {}, targetName = cell.type.name): Attributes {
  const colspan = Number(overrides.colspan ?? cell.attrs.colspan) || 1;
  const attrs: Attributes = {
    colspan,
    rowspan: Number(overrides.rowspan ?? cell.attrs.rowspan) || 1,
    colwidth: overrides.colwidth === undefined ? normalizedWidths(cell, colspan) : overrides.colwidth,
    background: overrides.background ?? cell.attrs.background ?? '',
    appearance: overrides.appearance ?? cell.attrs.appearance,
  };
  if (cell.type.schema.nodes[targetName]?.spec.attrs?.dir) {
    attrs.dir = Object.hasOwn(overrides, 'dir') ? overrides.dir : cell.attrs.dir;
  }
  if (targetName === 'table_header') {
    attrs.scope = overrides.scope ?? cell.attrs.scope ?? 'col';
  }
  return attrs;
}

function recreateCell(cell: Node, attrs: Attributes = {}, targetName = cell.type.name, content = cell.content): Node {
  const type = cell.type.schema.nodes[targetName];
  if (!type) throw new Error(`Schema is missing ${targetName}.`);
  const retained = Object.fromEntries(Object.entries(cell.attrs).filter(([name]) => Object.hasOwn(type.spec.attrs ?? {}, name)));
  const next = type.create({ ...retained, ...cellAttrs(cell, attrs, targetName) }, content);
  return type === cell.type ? inheritBlockLineage(cell, next) : next;
}

function emptyCell(reference: Node, targetName = reference.type.name, attrs: Attributes = {}): Node {
  const schema = reference.type.schema;
  return schema.node(targetName, cellAttrs(reference, { colspan: 1, rowspan: 1, colwidth: null, ...attrs }, targetName), [
    schema.node('paragraph', {}, [schema.text('')]),
  ]);
}

interface NextCellSelection {
  readonly anchor: readonly number[];
  readonly head?: readonly number[];
}

function replaceTable(editor: Editor, tablePath: readonly number[], table: Node, selection?: NextCellSelection): boolean {
  const transaction = editor.state.createTransaction().replaceNode(tablePath, [table]);
  if (selection) transaction.setSelection(new CellSelection(transaction.doc, selection.anchor, selection.head));
  else {
    const current = editor.state.selection;
    try {
      if (current instanceof CellSelection) {
        transaction.setSelection(new CellSelection(transaction.doc, current.anchorCellPath, current.headCellPath));
      } else if (current instanceof Selection) {
        const start = getNodeAtPath(transaction.doc, current.path);
        const end = getNodeAtPath(transaction.doc, current.endPath);
        if (start.isText && end.isText) {
          transaction.setSelection(Selection.range(
            current.path,
            Math.min(current.from, start.text?.length ?? 0),
            current.endPath,
            Math.min(current.to, end.text?.length ?? 0),
          ));
        }
      }
    } catch { /* Keep the transaction's recoverable mapped selection. */ }
  }
  try { editor.state.schema.validate(transaction.doc); }
  catch { return false; }
  return editor.dispatch(transaction);
}

function selectionContext(editor: Editor): { selection: CellSelection; tablePath: readonly number[]; table: Node; map: TableMap } | null {
  const { selection } = editor.state;
  if (!(selection instanceof CellSelection)) return null;
  const tablePath = selection.anchorCellPath.slice(0, -2);
  if (comparePaths(tablePath, selection.headCellPath.slice(0, -2)) !== 0) return null;
  const table = getNodeAtPath(editor.state.doc, tablePath);
  if (table.type.name !== 'table') return null;
  return { selection, tablePath, table, map: TableMap.create(table, tablePath) };
}

function pathForCell(tablePath: readonly number[], row: number, cellIndex: number): readonly number[] {
  return Object.freeze([...tablePath, row, cellIndex]);
}

export function mergeTableCells(editor: Editor): boolean {
  if (!editor.editable) return false;
  const context = selectionContext(editor);
  if (!context || context.selection.cellPaths.length < 2) return false;
  const { selection, tablePath, table, map } = context;
  const rect: TableRect = {
    rowFrom: selection.rowFrom,
    rowTo: selection.rowTo,
    columnFrom: selection.columnFrom,
    columnTo: selection.columnTo,
  };
  const selected = map.cellsInRect(rect);
  const selectedKeys = new Set(selected.map((cell) => pathKey(cell.path)));
  if (selected.some((cell) => cell.row < rect.rowFrom || cell.column < rect.columnFrom
    || cell.row + cell.rowspan - 1 > rect.rowTo || cell.column + cell.colspan - 1 > rect.columnTo)) return false;
  for (let row = rect.rowFrom; row <= rect.rowTo; row += 1) {
    for (let column = rect.columnFrom; column <= rect.columnTo; column += 1) {
      const cell = map.cellAt(row, column);
      if (!cell || !selectedKeys.has(pathKey(cell.path))) return false;
    }
  }
  const anchor = map.cellAt(rect.rowFrom, rect.columnFrom);
  if (!anchor || anchor.row !== rect.rowFrom || anchor.column !== rect.columnFrom) return false;
  const colwidth = Array.from({ length: rect.columnTo - rect.columnFrom + 1 }, (_, offset) => map.columnWidth(rect.columnFrom + offset) ?? 0);
  const merged = recreateCell(anchor.node, {
    colspan: rect.columnTo - rect.columnFrom + 1,
    rowspan: rect.rowTo - rect.rowFrom + 1,
    colwidth: colwidth.some(Boolean) ? colwidth : null,
  }, anchor.node.type.name, selected.flatMap((cell) => cell.node.content));
  const anchorKey = pathKey(anchor.path);
  let mergedIndex = anchor.path.at(-1) as number;
  const rows = table.content.map((row, rowIndex) => {
    const content: Node[] = [];
    row.content.forEach((cell, cellIndex) => {
      const key = pathKey(pathForCell(tablePath, rowIndex, cellIndex));
      if (!selectedKeys.has(key)) content.push(cell);
      else if (key === anchorKey) {
        mergedIndex = content.length;
        content.push(merged);
      }
    });
    return row.copy(content);
  });
  const next = table.copy(rows);
  const nextPath = [...tablePath, rect.rowFrom, mergedIndex];
  return replaceTable(editor, tablePath, next, { anchor: nextPath });
}

export function splitTableCell(editor: Editor): boolean {
  if (!editor.editable) return false;
  const context = getActiveTableCell(editor);
  if (!context) return false;
  const { tablePath, table, map, cell } = context;
  if (cell.colspan === 1 && cell.rowspan === 1) return false;
  if (cell.row + cell.rowspan > map.height) return false;
  const widths = normalizedWidths(cell.node, cell.colspan) ?? Array(cell.colspan).fill(0);
  const generated = Array.from({ length: cell.colspan }, (_, column) => column === 0
    ? recreateCell(cell.node, { colspan: 1, rowspan: 1, colwidth: widths[column] ? [widths[column]] : null })
    : emptyCell(cell.node, cell.node.type.name, { colwidth: widths[column] ? [widths[column]] : null }));
  const targetIndex = cell.path.at(-1) as number;
  const rows = table.content.map((row, rowIndex) => {
    if (rowIndex === cell.row) {
      return row.copy([...row.content.slice(0, targetIndex), ...generated, ...row.content.slice(targetIndex + 1)]);
    }
    if (rowIndex <= cell.row || rowIndex >= cell.row + cell.rowspan) return row;
    const rowCells = map.cells.filter((candidate) => candidate.row === rowIndex).sort((left, right) => left.column - right.column);
    const nextAnchor = rowCells.find((candidate) => candidate.column > cell.column);
    const insertionIndex = nextAnchor ? nextAnchor.path.at(-1) as number : row.childCount;
    const additions = Array.from({ length: cell.colspan }, (_, column) => emptyCell(
      cell.node,
      cell.node.type.name,
      { colwidth: widths[column] ? [widths[column]] : null },
    ));
    return row.copy([...row.content.slice(0, insertionIndex), ...additions, ...row.content.slice(insertionIndex)]);
  });
  const next = table.copy(rows);
  const nextPath = [...tablePath, cell.row, targetIndex];
  return replaceTable(editor, tablePath, next, { anchor: nextPath });
}

function convertCells(editor: Editor, cells: readonly TableCellInfo[], toHeader: boolean, scope: 'col' | 'row'): boolean {
  const context = getActiveTableCell(editor, cells[0]?.path);
  if (!context || !cells.length) return false;
  const selected = new Set(cells.map((cell) => pathKey(cell.path)));
  const targetName = toHeader ? 'table_header' : 'table_cell';
  if (!editor.state.schema.nodes[targetName]) return false;
  const rows = context.table.content.map((row, rowIndex) => row.copy(row.content.map((cell, cellIndex) => {
    const key = pathKey(pathForCell(context.tablePath, rowIndex, cellIndex));
    if (!selected.has(key)) return cell;
    return recreateCell(cell, { scope: cell.attrs.colspan === 1 ? scope : scope === 'col' ? 'colgroup' : 'rowgroup' }, targetName);
  })));
  return replaceTable(editor, context.tablePath, context.table.copy(rows));
}

function tableAxis(editor: Editor, axis: 'row' | 'column', requested?: number) {
  const context = getActiveTableCell(editor);
  if (!context) return null;
  const { map, cell } = context;
  const index = requested ?? cell[axis];
  if (!Number.isInteger(index) || index < 0 || index >= (axis === 'row' ? map.height : map.width)) return null;
  const rect = axis === 'row'
    ? { rowFrom: index, rowTo: index, columnFrom: 0, columnTo: map.width - 1 }
    : { rowFrom: 0, rowTo: map.height - 1, columnFrom: index, columnTo: index };
  return { map, rect };
}

function toggleTableHeader(editor: Editor, axis: 'row' | 'column', requested?: number): boolean {
  if (!editor.editable) return false;
  const target = tableAxis(editor, axis, requested);
  if (!target) return false;
  const cells = target.map.cellsInRect(target.rect);
  return convertCells(editor, cells, !cells.every(cell => cell.node.type.name === 'table_header'), axis === 'row' ? 'col' : 'row');
}

export function toggleTableHeaderRow(editor: Editor, requestedRow?: number): boolean {
  return toggleTableHeader(editor, 'row', requestedRow);
}

export function toggleTableHeaderColumn(editor: Editor, requestedColumn?: number): boolean {
  return toggleTableHeader(editor, 'column', requestedColumn);
}

export function toggleTableHeaderCell(editor: Editor): boolean {
  if (!editor.editable) return false;
  const context = getActiveTableCell(editor);
  return context ? convertCells(editor, [context.cell], context.cell.node.type.name !== 'table_header', 'col') : false;
}

function selectTableAxis(editor: Editor, axis: 'row' | 'column', requested?: number): boolean {
  const target = tableAxis(editor, axis, requested);
  if (!target) return false;
  const { map, rect } = target;
  const anchor = map.cellAt(rect.rowFrom, rect.columnFrom);
  const head = map.cellAt(rect.rowTo, rect.columnTo);
  if (!anchor || !head) return false;
  editor.dispatch(editor.state.createTransaction().setSelection(new CellSelection(editor.state.doc, anchor.path, head.path)));
  return true;
}

export function selectTableRow(editor: Editor, requestedRow?: number): boolean {
  return selectTableAxis(editor, 'row', requestedRow);
}

export function selectTableColumn(editor: Editor, requestedColumn?: number): boolean {
  return selectTableAxis(editor, 'column', requestedColumn);
}

/** Column geometry changes attributes only. Retain every content position and
 * rebuild the affected rows once, including during command-batch replay. */
class ResizeTableColumnStep extends Step {
  readonly path: readonly number[];

  constructor(path: readonly number[], readonly column: number, readonly width: number) {
    super();
    this.path = Object.freeze([...path]);
  }

  apply(doc: Node): Node {
    const table = getNodeAtPath(doc, this.path);
    if (table.type.name !== 'table') throw new Error('Column resizing requires a table.');
    const map = TableMap.create(table, this.path);
    if (this.column < 0 || this.column >= map.width) throw new RangeError('Invalid resize column.');
    const rows = table.content.map((row, rowIndex) => row.copy(row.content.map((cell, cellIndex) => {
      const info = map.cellInfo(pathForCell(this.path, rowIndex, cellIndex));
      if (!info || this.column < info.column || this.column >= info.column + info.colspan) return cell;
      const widths = normalizedWidths(cell, info.colspan) ?? Array(info.colspan).fill(0);
      widths[this.column - info.column] = this.width;
      return recreateCell(cell, { colwidth: widths });
    })));
    return replaceNodeAtPath(doc, this.path, table.copy(rows));
  }
}

export function resizeTableColumn(
  editor: Editor,
  width: number,
  requestedColumn?: number,
  requestedTablePath?: readonly number[],
): boolean {
  if (!editor.editable || !Number.isFinite(width)) return false;
  const context = getActiveTableCell(editor);
  const tablePath = requestedTablePath ?? context?.tablePath;
  if (!tablePath) return false;
  let table: Node;
  try { table = getNodeAtPath(editor.state.doc, tablePath); } catch { return false; }
  if (table.type.name !== 'table') return false;
  const map = TableMap.create(table, tablePath);
  const column = requestedColumn ?? context?.cell.column;
  if (column === undefined || column < 0 || column >= map.width) return false;
  const nextWidth = Math.max(MIN_COLUMN_WIDTH, Math.min(MAX_COLUMN_WIDTH, width));
  const transaction = editor.state.createTransaction().step(new ResizeTableColumnStep(tablePath, column, nextWidth)).setMeta('table$resize', true);
  if (!transaction.docChanged) return true;
  try { editor.state.schema.validate(transaction.doc); } catch { return false; }
  return editor.dispatch(transaction);
}

function repairedTable(table: Node): Node {
  const map = TableMap.create(table);
  if (map.valid) return table;
  const schema = table.type.schema;
  const width = Math.max(1, map.width);
  const rows = table.content.map((row, rowIndex) => {
    const anchors = map.cells.filter((cell) => cell.row === rowIndex).sort((left, right) => left.column - right.column);
    const byColumn = new Map(anchors.map((cell) => [cell.column, cell]));
    const content: Node[] = [];
    const headers = row.content.length > 0 && row.content.every((cell) => cell.type.name === 'table_header');
    let column = 0;
    while (column < width) {
      const covering = map.cellAt(rowIndex, column);
      if (covering && covering.row < rowIndex) {
        column += 1;
        continue;
      }
      const anchor = byColumn.get(column);
      if (anchor) {
        const rowspan = Math.max(1, Math.min(anchor.rowspan, map.height - rowIndex));
        content.push(recreateCell(anchor.node, { rowspan }));
        column += anchor.colspan;
      } else {
        const typeName = headers && schema.nodes.table_header ? 'table_header' : 'table_cell';
        const reference = row.content[0] ?? table.content[0]?.content[0];
        if (!reference) throw new Error('Cannot repair a table without a cell type.');
        content.push(emptyCell(reference, typeName));
        column += 1;
      }
    }
    return row.copy(content);
  });
  return table.copy(rows);
}

export function repairTableNode(table: Node): Node {
  return repairedTable(table);
}

export function createTableRepairTransaction(state: EditorState): ReturnType<EditorState['createTransaction']> | null {
  const paths: number[][] = [];
  state.doc.descendants((node, path) => { if (node.type.name === 'table' && !TableMap.create(node, path).valid) paths.push(path); });
  if (!paths.length) return null;
  const transaction = state.createTransaction();
  [...paths].sort((left, right) => right.length - left.length || comparePaths(right, left)).forEach((path) => {
    const table = getNodeAtPath(transaction.doc, path);
    transaction.replaceNode(path, [repairedTable(table)]);
  });
  transaction.setMeta('addToHistory', false).setMeta('table$repair', true);
  return transaction;
}

export function repairTable(editor: Editor, requestedTablePath?: readonly number[]): boolean {
  if (!editor.editable) return false;
  const tablePath = requestedTablePath ?? getActiveTableCell(editor)?.tablePath;
  if (!tablePath) return false;
  let table: Node;
  try { table = getNodeAtPath(editor.state.doc, tablePath); } catch { return false; }
  const repaired = repairedTable(table);
  return !repaired.eq(table) && replaceTable(editor, tablePath, repaired);
}

export function pasteTableCells(editor: Editor, text: string | Node): boolean {
  if (typeof text !== 'string') return pasteRichTableCells(editor, text);
  if (!editor.editable) return false;
  if (!/[\t\r\n]/.test(text)) return false;
  const matrix = readDelimitedRows(text, 'tsv');
  if (!matrix) return false;
  const context = selectionContext(editor);
  if (!context) {
    const { selection, schema } = editor.state;
    if (!(selection instanceof Selection) || !selection.isCollapsed || !text.includes('\t')) return false;
    const target = getActiveTableCell(editor);
    if (!target || !target.map.valid || !schema.nodes.table_cell || !schema.nodes.paragraph) return false;
    const rows = matrix.map((values, dy) => {
      const y = target.cell.row + dy;
      const original = target.table.content[y];
      const extendHeader = original?.childCount && original.content.every(cell =>
        cell.type.name === 'table_header' && cell.attrs.scope !== 'row' && cell.attrs.scope !== 'rowgroup');
      return schema.node('table_row', {}, values.map((value, dx) => {
        const existing = target.map.cellAt(y, target.cell.column + dx);
        const paragraph = schema.node('paragraph', {}, [schema.text(value)]);
        if (existing) return existing.node.copy([paragraph]);
        return extendHeader ? schema.node('table_header', { scope: 'col' }, [paragraph])
          : schema.node('table_cell', {}, [paragraph]);
      }));
    });
    // An inferred text grid carries no merge information. Leave merged ownership intact.
    if (rows.some(row => row.content.some(cell => Number(cell.attrs.rowspan) > 1 || Number(cell.attrs.colspan) > 1))) return false;
    return pasteRichTableCells(editor, schema.node('table', {}, rows));
  }
  const selected = context.selection;
  const pasteHeight = matrix.length;
  const pasteWidth = matrix[0]?.length ?? 0;
  const single = selected.rowFrom === selected.rowTo && selected.columnFrom === selected.columnTo;
  const rect: TableRect = single
    ? {
      rowFrom: selected.rowFrom,
      rowTo: selected.rowFrom + pasteHeight - 1,
      columnFrom: selected.columnFrom,
      columnTo: selected.columnFrom + pasteWidth - 1,
    }
    : { rowFrom: selected.rowFrom, rowTo: selected.rowTo, columnFrom: selected.columnFrom, columnTo: selected.columnTo };
  if (rect.rowTo >= context.map.height || rect.columnTo >= context.map.width) return false;
  const targets = context.map.cellsInRect(rect);
  if (targets.some((cell) => cell.rowspan !== 1 || cell.colspan !== 1)) return false;
  const paragraph = editor.state.schema.nodes.paragraph;
  if (!paragraph) return false;
  const transaction = editor.state.createTransaction();
  for (let row = rect.rowFrom; row <= rect.rowTo; row += 1) {
    for (let column = rect.columnFrom; column <= rect.columnTo; column += 1) {
      const cell = context.map.cellAt(row, column);
      if (!cell) return false;
      const value = matrix[(row - rect.rowFrom) % pasteHeight]?.[(column - rect.columnFrom) % pasteWidth] ?? '';
      transaction.replaceNode(cell.path, [cell.node.copy([paragraph.create({}, [editor.state.schema.text(value)])])]);
    }
  }
  const anchor = context.map.cellAt(rect.rowFrom, rect.columnFrom);
  const head = context.map.cellAt(rect.rowTo, rect.columnTo);
  if (!anchor || !head) return false;
  transaction.setSelection(new CellSelection(transaction.doc, anchor.path, head.path));
  return editor.dispatch(transaction);
}

export interface SerializedTableSelection {
  readonly text: string;
  readonly html: string;
}

/** Extracts a complete rectangular slice, retaining merged spans and row/cell attributes. */
export function extractTableSelection(doc: Node, selection: CellSelection): Node | null {
  const tablePath = selection.anchorCellPath.slice(0, -2);
  try {
    const table = getNodeAtPath(doc, tablePath);
    if (table.type.name !== 'table') return null;
    const map = TableMap.create(table, tablePath);
    if (!map.valid) return null;
    const cells = map.cellsInRect(selection);
    if (cells.some(cell => cell.row < selection.rowFrom || cell.column < selection.columnFrom
      || cell.row + cell.rowspan - 1 > selection.rowTo || cell.column + cell.colspan - 1 > selection.columnTo)) return null;
    const grouped = new Map<number, Node[]>();
    for (const cell of cells) { const row = grouped.get(cell.row) ?? []; row.push(cell.node); grouped.set(cell.row, row); }
    const rows = table.content.slice(selection.rowFrom, selection.rowTo + 1).map((row, index) => row.copy(grouped.get(selection.rowFrom + index) ?? []));
    const result = doc.copy([table.copy(rows)]);
    doc.type.schema.validate(result);
    return result;
  } catch { return null; }
}

export function serializeTableSelection(doc: Node, selection: CellSelection): SerializedTableSelection | null {
  const tablePath = selection.anchorCellPath.slice(0, -2);
  let table: Node;
  try { table = getNodeAtPath(doc, tablePath); } catch { return null; }
  if (table.type.name !== 'table') return null;
  const map = TableMap.create(table, tablePath);
  const textRows: string[] = [];
  const htmlRows: string[] = [];
  for (let row = selection.rowFrom; row <= selection.rowTo; row += 1) {
    const textCells: string[] = [];
    const htmlCells: string[] = [];
    for (let column = selection.columnFrom; column <= selection.columnTo; column += 1) {
      const cell = map.cellAt(row, column);
      if (!cell) {
        textCells.push('');
        continue;
      }
      const isAnchor = cell.row === row && cell.column === column;
      const value = isAnchor ? cell.node.textContent : '';
      textCells.push(/["\t\r\n]/.test(value) ? '"' + value.replaceAll('"', '""') + '"' : value);
      if (isAnchor) htmlCells.push(HTMLExporter.export(cell.node, { document: false }));
    }
    textRows.push(textCells.join('\t'));
    htmlRows.push(`<tr>${htmlCells.join('')}</tr>`);
  }
  return Object.freeze({
    text: textRows.join('\n'),
    html: `<table><tbody>${htmlRows.join('')}</tbody></table>`,
  });
}
