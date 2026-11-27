import { StarterKit, TableMap } from '../../src/index';
import { isTableColumnWidth } from '../../src/core/table-column-width';
import { insertStandaloneBlock } from './horizontal-rule';
import { renderDOMOutputSpec } from '../../src/core/exporters/html-exporter';
import { blockMetadata, isBlockMetadata, readBlockMetadata } from './block-formats';
import { cellLegacyNames, legacyAttribute, readLegacyAttributes, rowLegacyNames, tableLegacyNames } from './legacy-attributes';

// TableKit stores an explicit colgroup and cell spans even for an unsized table.
// Limit the custom import rules to that dialect. Ordinary Fountain HTML keeps
// its original projection, and the field's exact-source comparison still applies.
const gridSelector = 'table[style]:has(> colgroup + tbody)';
const gridWidthStyle = /^(min-width|width): \d+(?:\.\d+)?px;$/;
const textAlignments = ['left', 'center', 'right'];
const readCellAlign = element => /^text-align: (left|center|right);$/.exec(element.getAttribute('style'))?.[1];
const cellPresentation = new WeakMap();
const additionalAttributes = (element, legacyNames) => ({
  ...readBlockMetadata(element),
  ...(legacyNames && readLegacyAttributes(element, legacyNames)),
});
const outputAttributes = node => ({
  ...node.attrs.directusBlockAttrs,
  ...(node.type.spec.attrs?.directusLegacyAttrs?.validate(node.attrs.directusLegacyAttrs) && node.attrs.directusLegacyAttrs),
});

export function prepareLegacyTableCells(body, excluded) {
  for (const cell of body.querySelectorAll('td,th')) {
    if (excluded && cell.closest(excluded)) continue;
    const directusCellAlign = readCellAlign(cell);
    if (!cell.hasAttribute('align') && !directusCellAlign) continue;
    cellPresentation.set(cell, { ...readLegacyAttributes(cell, cellLegacyNames), directusCellAlign });
    // The table cell owns these attributes. Prevent ordinary paragraph import
    // from materializing them again on each descendant text block.
    cell.removeAttribute('align');
    if (directusCellAlign) cell.removeAttribute('style');
  }
}

function stockTableAttributes(table, keepLegacy) {
  const [first, second] = table.children;
  const hasGrid = first?.localName === 'colgroup';
  const body = hasGrid ? second : first;
  if (body?.localName !== 'tbody' || body.attributes.length
    || table.children.length !== (hasGrid ? 2 : 1)
    || table.getAttributeNames().some(name => name !== 'style' && !isBlockMetadata(name) && !(keepLegacy && tableLegacyNames.has(name)))) return false;
  if (hasGrid && (!gridWidthStyle.test(table.getAttribute('style')) || first.attributes.length
    || Array.from(first.children).some(col => col.localName !== 'col' || col.attributes.length !== 1
      || !gridWidthStyle.test(col.getAttribute('style'))))) return false;
  if (Array.from(body.children).some(row => row.localName !== 'tr'
    || row.getAttributeNames().some(name => !isBlockMetadata(name) && !(keepLegacy && rowLegacyNames.has(name)))
    || Array.from(row.children).some(cell => !['th', 'td'].includes(cell.localName) || !readStockCell(cell, keepLegacy)))) return false;
  return { directusGrid: true, ...additionalAttributes(table, keepLegacy && tableLegacyNames) };
}

function readStockCell(element, keepLegacy) {
  const colspan = element.colSpan, rowspan = element.rowSpan;
  const raw = element.getAttribute('colwidth');
  const colwidth = raw === null ? null : raw.split(',').map(Number);
  if (colwidth && (colwidth.length !== colspan || !colwidth.every(isTableColumnWidth))) return false;
  const align = keepLegacy ? readCellAlign(element) : undefined;
  if (element.getAttributeNames().some(name => !['rowspan', 'colspan', 'colwidth'].includes(name) && !isBlockMetadata(name)
    && !(keepLegacy && cellLegacyNames.has(name)) && !(align && name === 'style'))) return false;
  return { colspan, rowspan, colwidth, ...additionalAttributes(element, keepLegacy && cellLegacyNames),
    ...(align && { directusCellAlign: align }), ...(keepLegacy && cellPresentation.get(element)) };
}
const nodes = StarterKit.schema.nodes;
function firstRowWidths(table) {
  return table.child(0).content.flatMap(cell =>
    Array.from({ length: cell.attrs.colspan }, (_, col) => cell.attrs.colwidth?.[col] || 0));
}
const gridWidth = widths => (widths.every(Boolean) ? 'width' : 'min-width') + ': '
  + widths.reduce((sum, col) => sum + (col || 25), 0) + 'px;';
const columnStyle = col => (col ? 'width: ' + col : 'min-width: 25') + 'px;';

// Keep the existing resize handle and editable content DOM mounted on update.
function fieldCell(spec, selector, keepLegacy) {
  return { ...spec, attrs: { ...spec.attrs, directusBlockAttrs: blockMetadata,
    ...(keepLegacy && { directusLegacyAttrs: legacyAttribute(cellLegacyNames),
      directusCellAlign: { default: undefined, validate: value => value === undefined || textAlignments.includes(value) } }) },
    parseDOM: [{ tag: selector, getAttrs: element => readStockCell(element, keepLegacy) }],
    nodeView: class extends spec.nodeView {
      constructor(node, view, path) {
        super(node, view, path);
        this.syncMetadata(node);
      }
      update(node) {
        if (!super.update(node)) return false;
        this.syncMetadata(node);
        return true;
      }
      updateDocument() {
        super.updateDocument();
        this.applyPresentation();
      }
      syncMetadata(node) {
        const next = outputAttributes(node);
        for (const key of Object.keys(this.metadata ?? {})) {
          if (!Object.hasOwn(next, key)) this.dom.removeAttribute(key);
        }
        for (const [key, value] of Object.entries(next)) {
          if (this.dom.getAttribute(key) !== value) this.dom.setAttribute(key, value);
        }
        this.metadata = next;
        this.cellAlign = keepLegacy ? node.attrs.directusCellAlign : undefined;
        this.applyPresentation();
      }
      applyPresentation() {
        if (this.metadata?.scope !== undefined) this.dom.setAttribute('scope', this.metadata.scope);
        if (this.cellAlign) this.dom.style.textAlign = this.cellAlign;
      }
    },
  };
}

export function createTableNodes(keepLegacy = false) {
  const tableSelector = keepLegacy ? ':is(' + gridSelector + ',table:not([style]):has(> tbody:only-child))' : gridSelector;
  const rowSelector = tableSelector + ' > tbody > tr';
  return {
    table: {
      ...nodes.table,
      attrs: { ...nodes.table.attrs, directusGrid: { default: false }, directusBlockAttrs: blockMetadata,
        ...(keepLegacy && { directusLegacyAttrs: legacyAttribute(tableLegacyNames) }) },
      toDOM(node) {
        if (!node.attrs.directusGrid || hasOtherAttributes(node, ['directusGrid', 'directusBlockAttrs', 'directusLegacyAttrs']))
          return nodes.table.toDOM(node);
        const widths = firstRowWidths(node);
        return ['table', { ...outputAttributes(node), 'data-directus-grid': 'true', style: gridWidth(widths) },
          ['colgroup', ...widths.map(width => ['col', { style: columnStyle(width) }])], ['tbody', 0]];
      },
      parseDOM: [{ tag: tableSelector, contentElement: ':scope > tbody', getAttrs: element => stockTableAttributes(element, keepLegacy) }],
    },
    table_row: {
      ...nodes.table_row,
      attrs: { ...nodes.table_row.attrs, directusBlockAttrs: blockMetadata,
        ...(keepLegacy && { directusLegacyAttrs: legacyAttribute(rowLegacyNames) }) },
      toDOM(node) {
        const spec = nodes.table_row.toDOM(node);
        return ['tr', { ...spec[1], ...outputAttributes(node) }, 0];
      },
      parseDOM: [{ tag: rowSelector, getAttrs: element => additionalAttributes(element, keepLegacy && rowLegacyNames) }],
    },
    table_cell: fieldCell(nodes.table_cell, rowSelector + ' > td', keepLegacy),
    table_header: fieldCell(nodes.table_header, rowSelector + ' > th', keepLegacy),
  };
}

export const tableNodes = createTableNodes();

function hasOtherAttributes(node, allowed) {
  return Object.entries(node.attrs).some(([key, value]) =>
    !allowed.includes(key) && value !== node.type.spec.attrs?.[key]?.default);
}

export function renderDirectusTable(table, renderBlock) {
  if (!table.attrs.directusGrid || hasOtherAttributes(table, ['directusGrid', 'directusBlockAttrs', 'directusLegacyAttrs'])) return;
  const map = TableMap.create(table);
  if (!map.valid || table.content.some(row => hasOtherAttributes(row, ['directusBlockAttrs', 'directusLegacyAttrs']) || row.content.some(cell =>
    hasOtherAttributes(cell, ['colspan', 'rowspan', 'colwidth', 'scope', 'directusBlockAttrs', 'directusLegacyAttrs', 'directusCellAlign'])))) return;
  const widths = firstRowWidths(table);
  const columns = widths.map(col => '<col style="' + columnStyle(col) + '">').join('');
  const rows = table.content.map(row => renderDOMOutputSpec(['tr', outputAttributes(row), 0], row.content.map(cell => {
    const tag = cell.type.name === 'table_header' ? 'th' : 'td';
    const { colspan, rowspan, colwidth } = cell.attrs;
    const align = cell.attrs.directusCellAlign;
    const attrs = { ...outputAttributes(cell), colspan, rowspan, colwidth: colwidth?.join(','),
      ...(cell.type.spec.attrs.directusCellAlign && textAlignments.includes(align) && { style: 'text-align: ' + align + ';' }) };
    return renderDOMOutputSpec([tag, attrs, 0], cell.content.map((block, index) => renderBlock(block, index, cell)).join(''));
  }).join(''))).join('');
  return renderDOMOutputSpec(['table', { ...outputAttributes(table), style: gridWidth(widths) }, 0],
    '<colgroup>' + columns + '</colgroup><tbody>' + rows + '</tbody>');
}

export function insertFieldTable(editor, rows, columns) {
  if (!editor.editable || editor.state.selection.kind !== 'text' ||
    ![rows, columns].every(n => Number.isInteger(n) && n >= 1 && n <= 10)) return false;
  const { schema } = editor.state;
  const table = schema.node('table', { directusGrid: true }, Array.from({ length: rows }, () =>
    schema.node('table_row', {}, Array.from({ length: columns }, () => schema.node('table_cell', {},
      [schema.node('paragraph', {}, [schema.text('')])])))));
  return insertStandaloneBlock(editor, table, [0, 0, 0, 0]);
}
