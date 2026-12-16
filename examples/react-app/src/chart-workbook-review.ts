import { unzipSync } from 'fflate';
import type { DOCXChartWorkbook } from 'fountainjs-editor/docx';
import type { Editor, Node } from 'fountainjs-editor';
import { exportChartSVG } from 'fountainjs-editor/charts';

type Change = { address: string; plotted: number; stored: string; row: number; column: number };
export type WorksheetReview = { chartPart: string; changes: Change[]; series: number; rows: number };

const chart = 'http://schemas.openxmlformats.org/drawingml/2006/chart';
const sheet = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const office = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const rels = 'http://schemas.openxmlformats.org/package/2006/relationships';
const utf8 = new TextDecoder('utf-8', { fatal: true });

function xml(bytes: Uint8Array | undefined, ns: string, tag: string) {
  if (!bytes) throw Error('Missing part');
  const source = utf8.decode(bytes);
  if (/<!DOCTYPE|<!ENTITY|<\?xml-stylesheet/i.test(source)) throw Error('Unsupported XML');
  const root = new DOMParser().parseFromString(source, 'application/xml').documentElement;
  if (root.namespaceURI !== ns || root.localName !== tag || root.getElementsByTagName('parsererror').length)
    throw Error('Unexpected XML part');
  return root;
}

function children(parent: Element, tag: string) {
  return Array.from(parent.children).filter(node => node.namespaceURI === parent.namespaceURI && node.localName === tag);
}

function one(parent: Element, tag: string) {
  const items = children(parent, tag);
  if (items.length !== 1) throw Error('Ambiguous chart data');
  return items[0]!;
}

function numeric(parent: Element) {
  const value = one(parent, 'v');
  const text = value.textContent?.trim() ?? '';
  if (value.childElementCount || !/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(text) || !Number.isFinite(Number(text)))
    throw Error('Unsupported numeric cell');
  return Number(text);
}

function columnIndex(label: string) {
  let value = 0;
  for (const letter of label) value = value * 26 + letter.charCodeAt(0) - 64;
  return value;
}

function columnLabel(index: number) {
  let label = '';
  while (index > 0) {
    label = String.fromCharCode(65 + (index - 1) % 26) + label;
    index = Math.floor((index - 1) / 26);
  }
  return label;
}

// Match only a direct A1 reference to this sheet. Absolute and relative
// markers make no difference when reading the saved range in place.
function pointAddress(formula: string, sheetName: string, count: number) {
  const bang = formula.lastIndexOf('!');
  const tab = formula.slice(0, bang);
  if (bang < 1 || (tab !== sheetName && tab !== "'" + sheetName.replaceAll("'", "''") + "'")) return;
  const range = /^\$?([A-Z]{1,3})\$?([1-9]\d{0,6})(?::\$?([A-Z]{1,3})\$?([1-9]\d{0,6}))?$/.exec(formula.slice(bang + 1));
  if (!range) return;
  const left = columnIndex(range[1]!), right = columnIndex(range[3] ?? range[1]!);
  const top = Number(range[2]), bottom = Number(range[4] ?? range[2]);
  if (right > 16384 || bottom > 1048576 || !count) return;
  if (left === right && bottom - top + 1 === count) return (i: number) => range[1]! + (top + i);
  if (top === bottom && right - left + 1 === count) return (i: number) => columnLabel(left + i) + top;
}

// Only follow a direct single-sheet relationship. Never calculate a formula,
// load an external workbook or use worksheet data to overwrite plotted values.
function differences(plot: Element, parts: Record<string, Uint8Array>, chartPart: string, reviews?: WorksheetReview[]) {
  const root = xml(parts['_rels/.rels'], rels, 'Relationships');
  const targets = children(root, 'Relationship').filter(item => item.getAttribute('Type') === office + '/officeDocument');
  const target = targets[0];
  if (targets.length !== 1 || !target || ![null, 'Internal'].includes(target.getAttribute('TargetMode'))
    || !['xl/workbook.xml', '/xl/workbook.xml'].includes(target.getAttribute('Target') ?? '')) return;
  const book = xml(parts['xl/workbook.xml'], sheet, 'workbook');
  const tab = one(one(book, 'sheets'), 'sheet');
  const id = tab.getAttributeNS(office, 'id');
  const name = tab.getAttribute('name');
  if (!id || !name) return;
  const links = xml(parts['xl/_rels/workbook.xml.rels'], rels, 'Relationships');
  const matches = children(links, 'Relationship').filter(link => link.getAttribute('Id') === id);
  const link = matches[0];
  if (matches.length !== 1 || !link || link.getAttribute('Type') !== office + '/worksheet'
    || ![null, 'Internal'].includes(link.getAttribute('TargetMode'))
    || !['worksheets/sheet1.xml', '/xl/worksheets/sheet1.xml'].includes(link.getAttribute('Target') ?? '')) return;
  const page = xml(parts['xl/worksheets/sheet1.xml'], sheet, 'worksheet');
  const cells = new Map<string, Element>();
  for (const row of children(one(page, 'sheetData'), 'row')) {
    for (const cell of children(row, 'c')) {
      const address = cell.getAttribute('r');
      if (!address || cells.has(address)) return;
      cells.set(address, cell);
    }
  }
  let count = 0, first = '';
  const area = one(one(plot, 'chart'), 'plotArea');
  // Follow the same plot order as readNativeChart. Series IDs and physical
  // XML positions can both differ from the columns of the editable table.
  const all = Array.from(area.getElementsByTagNameNS(chart, 'ser'), (series, index) => {
    const orders = children(series, 'order');
    const order = Number(orders[0]?.getAttribute('val') ?? index);
    if (orders.length > 1 || !Number.isSafeInteger(order) || order < 0) throw Error('Invalid series order');
    return { series, order };
  }).sort((a, b) => a.order - b.order);
  const changes: Change[] = [];
  let eligible = !!reviews, rows = 0;
  for (const [column, { series, order }] of all.entries()) {
    if (all[column - 1]?.order === order) return;
    const ref = one(one(series, 'val'), 'numRef');
    const cache = one(ref, 'numCache'), points = children(cache, 'pt');
    if (column && points.length !== rows) eligible = false;
    rows = points.length;
    const at = pointAddress(one(ref, 'f').textContent ?? '', name, rows);
    if (!at || one(cache, 'ptCount').getAttribute('val') !== String(rows)) return;
    const seen = new Set<number>();
    for (const point of points) {
      const raw = point.getAttribute('idx'), i = Number(raw);
      if (!Number.isInteger(i) || i < 0 || i >= rows || raw !== String(i) || seen.has(i)) return;
      seen.add(i);
      const address = at(i);
      const cell = cells.get(address);
      if (!cell || ![null, 'n'].includes(cell.getAttribute('t')) || children(cell, 'f').length) continue;
      const plotted = numeric(point), stored = numeric(cell);
      if (plotted === stored) continue;
      count++;
      if (count > 100) eligible = false;
      if (eligible) changes.push({ address, plotted, stored: one(cell, 'v').textContent!.trim(), row: i + 1, column: column + 1 });
      first ||= 'The plot shows ' + plotted + ' but worksheet cell ' + address + ' contains ' + stored + '.';
    }
  }
  if (count && eligible) reviews?.push({ chartPart, changes, series: all.length, rows });
  if (count) return first + (count > 1 ? ' Different plotted values: ' + count + '.' : '') +
    ' The chart keeps the plotted values. Check the original worksheet before publishing.';
}

export function chartWorkbookWarnings(source: Uint8Array, books: readonly DOCXChartWorkbook[] = [], reviews?: WorksheetReview[]) {
  const issues: { code: string; sourcePart: string; message: string }[] = [];
  if (!books.length || typeof DOMParser === 'undefined') return issues;
  // Independent aggregate budget for this optional comparison, including
  // nested ZIPs. A failed comparison leaves the adapter's warning intact.
  let remaining = 8 * 1024 * 1024;
  function extract(bytes: Uint8Array, wanted: Set<string>) {
    const seen = new Set<string>();
    let entries = 0;
    return unzipSync(bytes, { filter(file) {
      if (++entries > 2048) throw Error('Too many parts');
      if (!wanted.has(file.name)) return false;
      if (seen.has(file.name) || file.originalSize > 2 * 1024 * 1024 || (remaining -= file.originalSize) < 0)
        throw Error('Unsupported part');
      seen.add(file.name);
      return true;
    } });
  }
  const candidates = books.slice(0, 32);
  let plots;
  try { plots = extract(source, new Set(candidates.map(item => item.chartPart))); }
  catch { return issues; }
  for (const { chartPart, bytes } of candidates) {
    if (bytes.length > 2 * 1024 * 1024 || !plots[chartPart]) continue;
    try {
      const parts = extract(bytes, new Set(['_rels/.rels', 'xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/worksheets/sheet1.xml']));
      const message = differences(xml(plots[chartPart], chart, 'chartSpace'), parts, chartPart, reviews);
      if (message) issues.push({ code: 'chart-worksheet-mismatch', sourcePart: chartPart, message });
    } catch { /* Unknown or incomplete workbooks remain opaque. */ }
  }
  return issues;
}

// Only prepare edits for an unambiguous original body chart. The map belongs
// to this import, so later charts with identical data cannot inherit its link.
export function worksheetTarget(doc: Node, sources: WeakMap<Node, string>, review: WorksheetReview) {
  const matches = doc.content.filter(node => sources.get(node) === review.chartPart);
  const node = matches[0];
  if (matches.length !== 1 || node?.type.name !== 'bar_chart') return;
  const tableIndex = node.childCount - 1;
  const table = node.child(tableIndex);
  if (table.childCount !== review.rows + 1 || table.child(0).childCount !== review.series + 1) return;
  const edits = [];
  for (const change of review.changes) {
    const cell = table.child(change.row).content[change.column];
    const paragraph = cell?.content[0], text = paragraph?.content[0];
    if (cell?.childCount !== 1 || paragraph?.childCount !== 1 || !text?.isText ||
        !text.text?.trim() || Number(text.text) !== change.plotted) return;
    const category = table.child(change.row).child(0).textContent;
    const series = table.child(0).child(change.column).textContent;
    edits.push({ path: [tableIndex, change.row, change.column, 0, 0], length: text.text.length, change, category, series });
  }
  return { node, index: doc.content.indexOf(node), edits };
}

export type WorksheetTarget = NonNullable<ReturnType<typeof worksheetTarget>>;

export function applyWorksheet(editor: Editor, target: WorksheetTarget) {
  const { index, node, edits } = target;
  const state = editor.state;
  if (state.doc.content[index] !== node) return false;
  const tr = state.createTransaction();
  for (const { path, length, change } of edits) tr.replaceText([index, ...path], 0, length, change.stored);
  // Validate the complete plot (including any manual axis bounds) before dispatch.
  exportChartSVG(tr.doc.child(index), tr.doc);
  return editor.dispatch(tr);
}
