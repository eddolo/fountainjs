import type { Attributes, DOMOutputSpec, Node } from './schema';
import { tableProjection } from './table-projection';
import { tableAppearanceDOMAttributes } from './table-appearance';
import { isTablePreferredWidth, readTablePreferredWidth, tablePreferredWidthDOMAttributes } from './table-width';
import { textDirectionDOMAttributes } from './text-direction';
import { isStableNodeId } from './schema/stable-node-id';

export const tableLayoutAttribute = {
  default: undefined,
  validate: (value: unknown) => value === undefined || value === 'auto' || value === 'fixed',
};

export const tableBlockSpacingAttribute = {
  default: undefined,
  validate: (value: unknown) => value === undefined || value === 'none',
};

export function isTablePlacement(value: unknown): value is 'left' | 'center' | 'right' {
  return value === 'left' || value === 'center' || value === 'right';
}

export const tablePlacementAttribute = {
  default: undefined,
  validate: (value: unknown) => value === undefined || isTablePlacement(value),
};

export function isTableIndent(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= -32_768 && value <= 32_767;
}

export const tableIndentAttribute = { default: undefined,
  validate: (value: unknown) => value === undefined || isTableIndent(value) };

const TABLE_INDENT_DATA = 'data-fountain-table-indent';
const TABLE_PLACEMENT_DATA = 'data-fountain-table-placement';
const TABLE_SPACING_DATA = 'data-fountain-table-spacing';
const ROW_HEIGHT_DATA = 'data-fountain-row-height';
const ROW_KEEP_TOGETHER_DATA = 'data-fountain-row-keep-together';

/** A bounded physical row height in twentieths of a point. */
export interface TableRowHeight {
  readonly twips: number;
  readonly rule: 'atLeast' | 'exact';
}

export function isTableRowHeight(value: unknown): value is TableRowHeight {
  if (!value || typeof value !== 'object') return false;
  const { twips, rule } = value as TableRowHeight;
  return Object.keys(value).sort().join() === 'rule,twips' && Number.isInteger(twips) && twips <= 31_680
    && ((rule === 'atLeast' && twips >= 0) || (rule === 'exact' && twips > 0));
}

export const tableRowHeightAttribute = { default: undefined,
  validate: (value: unknown) => value === undefined || isTableRowHeight(value) };

export function readTablePlacement(element: { getAttribute(name: string): string | null; style?: { marginLeft?: string; marginRight?: string } }): Attributes {
  // HTML-only clipboards may strip the model attributes but retain CSS.
  // A leading indent has its own meaning, even when its value is zero.
  const left = element.style?.marginLeft?.toLowerCase(), right = element.style?.marginRight?.toLowerCase();
  const zero = (side?: string) => !side || /^0(?:px|pt|%)?$/.test(side);
  const css = left === 'auto' && right === 'auto' ? 'center'
    : left === 'auto' && zero(right) ? 'right'
    : right === 'auto' && zero(left) ? 'left' : undefined;
  const value = element.getAttribute(TABLE_PLACEMENT_DATA)
    ?? (element.getAttribute(TABLE_INDENT_DATA) === null ? css : undefined)
    ?? element.getAttribute('align')?.trim().toLowerCase();
  return isTablePlacement(value) ? { placement: value } : {};
}

export function readTableIndent(element: { getAttribute(name: string): string | null }): Attributes {
  const raw = element.getAttribute(TABLE_INDENT_DATA);
  const indentTwips = raw && /^-?\d{1,5}$/u.test(raw) ? Number(raw) : undefined;
  return isTableIndent(indentTwips) ? { indentTwips } : {};
}

export function readTableRow(element: { getAttribute(name: string): string | null }): Attributes {
  const value = element.getAttribute('data-fountain-repeat-header');
  const attrs: Record<string, unknown> = value === 'true' || value === 'false' ? { repeatHeader: value === 'true' } : {};
  const keepTogether = element.getAttribute(ROW_KEEP_TOGETHER_DATA);
  if (keepTogether === 'true' || keepTogether === 'false') attrs.keepTogether = keepTogether === 'true';
  const encoded = /^(atLeast|exact):(\d{1,5})$/u.exec(element.getAttribute(ROW_HEIGHT_DATA) ?? '');
  if (encoded) {
    const height = { rule: encoded[1], twips: Number(encoded[2]) };
    if (isTableRowHeight(height)) attrs.rowHeight = height;
  }
  return attrs;
}

export function tableRowDOMSpec(node: Node): DOMOutputSpec {
  const height = node.attrs.rowHeight;
  const keepTogether = node.attrs.keepTogether;
  const validHeight = isTableRowHeight(height);
  const hasBreakPolicy = typeof keepTogether === 'boolean';
  const styles: string[] = [];
  if (validHeight) styles.push(`height:${height.twips / 20}pt`);
  if (hasBreakPolicy) styles.push(`break-inside:${keepTogether ? 'avoid' : 'auto'}`);
  return ['tr', { ...textDirectionDOMAttributes(node.attrs), ...(typeof node.attrs.repeatHeader === 'boolean'
    ? { 'data-fountain-repeat-header': String(node.attrs.repeatHeader) } : {}),
    ...(validHeight ? { [ROW_HEIGHT_DATA]: `${height.rule}:${height.twips}` } : {}),
    ...(hasBreakPolicy ? { [ROW_KEEP_TOGETHER_DATA]: String(keepTogether) } : {}),
    ...(styles.length ? { style: styles.join(';') } : {}) }, 0];
}

/** A role is the legacy host default, not a replacement for explicit page intent. */
export function tableRowRepeats(node: Node): boolean {
  return typeof node.attrs.repeatHeader === 'boolean' ? node.attrs.repeatHeader
    : node.childCount > 0 && node.content.every(cell => cell.type.name === 'table_header');
}

/** Only a contiguous, rowspan-safe leading band can be repeated. */
export function repeatedDOMTableRows<T extends {
  getAttribute(name: string): string | null;
  cells: ArrayLike<{ tagName: string; rowSpan: number }>;
}>(rows: readonly T[]): readonly T[] {
  const headers: T[] = [];
  for (const row of rows) {
    const intent = readTableRow(row).repeatHeader;
    const cells = Array.from(row.cells);
    if (!(intent ?? (cells.length > 0 && cells.every(cell => cell.tagName === 'TH')))) break;
    headers.push(row);
  }
  return headers.every((row, index) => Array.from(row.cells).every(cell =>
    index + (cell.rowSpan === 0 ? rows.length - index : Math.max(1, cell.rowSpan)) <= headers.length))
    ? headers : [];
}

export function readTableLayout(element: { getAttribute(name: string): string | null; style: { tableLayout?: string } }, supportsBlockSpacing: boolean): Attributes {
  const value = element.getAttribute('data-fountain-table-layout') || element.style.tableLayout;
  const nodeId = element.getAttribute('data-fountain-node-id');
  return { ...readTablePreferredWidth(element), ...(value === 'auto' || value === 'fixed' ? { layout: value } : {}),
    ...(isStableNodeId(nodeId) ? { nodeId } : {}),
    ...(supportsBlockSpacing && element.getAttribute(TABLE_SPACING_DATA) === 'none' ? { blockSpacing: 'none' } : {}) };
}

/** Layout is document state; columns are derived from the existing cell grid. */
export function tableDOMSpec(node: Node): DOMOutputSpec {
  const preferred = tablePreferredWidthDOMAttributes(node.attrs.preferredWidth);
  const paint = tableAppearanceDOMAttributes(node.attrs.appearance);
  const placement = node.attrs.placement;
  const placed = isTablePlacement(placement);
  const indent = node.attrs.indentTwips;
  const leadingIndent = isTableIndent(indent) && (placement === undefined || placement === 'left');
  const margins = leadingIndent ? `margin-left:${indent / 20}pt;margin-right:auto` : placed ? `margin-left:${placement === 'left' ? '0' : 'auto'};margin-right:${placement === 'right' ? '0' : 'auto'}` : '';
  const preference = node.attrs.preferredWidth;
  const flush = node.attrs.blockSpacing === 'none';
  const combinedStyle = [paint.style, preferred.style, margins, flush && 'margin-block:0'].filter(Boolean).join(';');
  const appearance = { ...paint, ...preferred, ...textDirectionDOMAttributes(node.attrs),
    ...(isStableNodeId(node.attrs.nodeId) ? { 'data-fountain-node-id': node.attrs.nodeId } : {}),
    ...(flush ? { [TABLE_SPACING_DATA]: 'none' } : {}),
    ...(isTableIndent(indent) ? { [TABLE_INDENT_DATA]: String(indent) } : {}),
    ...(placed ? { [TABLE_PLACEMENT_DATA]: placement } : {}), ...(combinedStyle ? { style: combinedStyle } : {}) };
  const style = appearance.style ? `${appearance.style};` : '';
  if (node.attrs.layout !== 'fixed' && node.attrs.layout !== 'auto') return ['table', appearance, ['tbody', 0]];
  if (node.attrs.layout === 'auto') return ['table', { ...appearance, 'data-fountain-table-layout': 'auto', style: `${style}table-layout:auto` }, ['tbody', 0]];
  const { widths } = tableProjection(node);
  const complete = widths.length > 0 && widths.every(width => width !== null);
  const width = complete ? widths.reduce<number>((sum, item) => sum + item!, 0) : undefined;
  const physical = width !== undefined && (!preferred.style || (isTablePreferredWidth(preference)
    && preference.unit === 'pt' && Math.abs(preference.value * 4 / 3 - width) < 1e-6));
  const followsGrid = physical || (isTablePreferredWidth(preference) && preference.unit === 'percent');
  // Keep the physical width for interchange. Fitted views use the same
  // value in min() because WebKit can ignore max-width on fixed tables.
  const sizing = physical ? `${preferred.style ? '' : `;width:${width}px`};--fountain-grid-width:${width}px` : '';
  return ['table', { ...appearance, 'data-fountain-table-layout': 'fixed',
    style: `${style}table-layout:fixed;box-sizing:border-box;overflow-wrap:anywhere${sizing}` },
    // An inferred whole-table width already includes the standard outer border.
    // Divide that box by the stored grid ratios instead of adding absolute
    // column widths to the border again. A matching physical preference uses
    // the same projection after DOCX reopening. Percentage preferences
    // distribute the grid inside the available width as the page changes.
    ['colgroup', ...widths.map(item => ['col', item === null ? {} : { style: `width:${followsGrid && width ? `${item / width * 100}%` : `${item}px`}` }] as DOMOutputSpec)],
    ['tbody', 0]];
}
