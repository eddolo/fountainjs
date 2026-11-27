import { StarterKit, TableMap } from '../../src/index';
import { isTableColumnWidth } from '../../src/core/table-column-width';
import { insertStandaloneBlock } from './horizontal-rule';
import { renderDOMOutputSpec } from '../../src/core/exporters/html-exporter';
import { blockMetadata, isBlockMetadata, readBlockMetadata } from './block-formats';
import { cellLegacyNames, legacyAttribute, readLegacyAttributes, rowLegacyNames, tableLegacyNames } from './legacy-attributes';
import { addInlineStyle, inlineStyle, readContainerStyle } from './inline-styles';

// TableKit stores an explicit colgroup and cell spans even for an unsized table.
// Limit the custom import rules to that dialect. Ordinary Fountain HTML keeps
// its original projection, and the field's exact-source comparison still applies.
const gridSelector = 'table[style]:has(> colgroup + tbody)';
const styledTableSelector = 'table:has(> colgroup + tbody,> tbody:only-child)';
const gridWidthStyle = /^(min-width|width): \d+(?:\.\d+)?px;$/;
const textAlignments = ['left', 'center', 'right'];
const readCellAlign = element => /^text-align: (left|center|right);$/.exec(element.getAttribute('style'))?.[1];
const cellPresentation = new WeakMap();
const tablePresentation = new WeakMap();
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

function stockTableAttributes(table, keepLegacy, keepStyles) {
  const [first, second] = table.children;
  const hasGrid = first?.localName === 'colgroup';
  const body = hasGrid ? second : first;
  if (body?.localName !== 'tbody' || body.attributes.length
    || table.children.length !== (hasGrid ? 2 : 1)
    || table.getAttributeNames().some(name => name !== 'style' && !isBlockMetadata(name) && !(keepLegacy && tableLegacyNames.has(name)))) return false;
  const presentation = keepStyles && tablePresentation.get(table);
  if (!hasGrid && !keepLegacy && !presentation && !Array.from(body.children).some(row =>
    tablePresentation.has(row) || Array.from(row.children).some(cell => tablePresentation.has(cell)))) return false;
  if (hasGrid && (!gridWidthStyle.test(table.getAttribute('style')) && !presentation || first.attributes.length
    || Array.from(first.children).some(col => col.localName !== 'col' || col.attributes.length !== 1
      || !gridWidthStyle.test(col.getAttribute('style'))))) return false;
  if (Array.from(body.children).some(row => row.localName !== 'tr'
    || row.getAttributeNames().some(name => !isBlockMetadata(name) && !(keepLegacy && rowLegacyNames.has(name)))
    || Array.from(row.children).some(cell => !['th', 'td'].includes(cell.localName) || !readStockCell(cell, keepLegacy, keepStyles)))) return false;
  return { directusGrid: true, ...additionalAttributes(table, keepLegacy && tableLegacyNames), ...presentation };
}

function readStockCell(element, keepLegacy, keepStyles) {
  const colspan = element.colSpan, rowspan = element.rowSpan;
  const raw = element.getAttribute('colwidth');
  const colwidth = raw === null ? null : raw.split(',').map(Number);
  if (colwidth && (colwidth.length !== colspan || !colwidth.every(isTableColumnWidth))) return false;
  const align = keepLegacy ? readCellAlign(element) : undefined;
  if (element.getAttributeNames().some(name => !['rowspan', 'colspan', 'colwidth'].includes(name) && !isBlockMetadata(name)
    && !(keepLegacy && cellLegacyNames.has(name)) && !(align && name === 'style'))) return false;
  return { colspan, rowspan, colwidth, ...additionalAttributes(element, keepLegacy && cellLegacyNames),
    ...(align && { directusCellAlign: align }), ...(keepLegacy && cellPresentation.get(element)),
    ...(keepStyles && tablePresentation.get(element)) };
}
const nodes = StarterKit.schema.nodes;
function firstRowWidths(table) {
  return table.child(0).content.flatMap(cell =>
    Array.from({ length: cell.attrs.colspan }, (_, col) => cell.attrs.colwidth?.[col] || 0));
}
const gridWidth = widths => (widths.every(Boolean) ? 'width' : 'min-width') + ': '
  + widths.reduce((sum, col) => sum + (col || 25), 0) + 'px;';
const columnStyle = col => (col ? 'width: ' + col : 'min-width: 25') + 'px;';

export function prepareTableStyles(body, excluded) {
  for (const element of body.querySelectorAll('table[style],tr[style],td[style],th[style]')) {
    if (!element.closest('table')?.matches(styledTableSelector) || excluded && element.closest(excluded)) continue;
    const css = readContainerStyle(element);
    if (!css) continue;
    const residual = body.ownerDocument.createElement('span').style;
    residual.cssText = css;
    let directusGridStyleFirst;
    if (element.localName === 'table') {
      const columns = [...element.querySelectorAll(':scope > colgroup > col')];
      if (columns.length && columns.every(col => gridWidthStyle.test(col.getAttribute('style')))) {
        const sizes = columns.map(col => parseFloat(col.style.width) || 0);
        const property = sizes.every(Boolean) ? 'width' : 'min-width';
        const value = sizes.reduce((width, col) => width + (col || 25), 0) + 'px';
        if (residual.getPropertyValue(property) === value && !residual.getPropertyPriority(property)) {
          directusGridStyleFirst = residual.item(0) === property;
          residual.removeProperty(property);
        }
      }
    }
    tablePresentation.set(element, { directusInlineStyle: residual.cssText || undefined,
      ...(residual.length && directusGridStyleFirst && { directusGridStyleFirst }) });
    // Table presentation belongs to the table/row/cell, including inherited
    // declarations. Capturing it before import avoids styles on both owners.
    element.removeAttribute('style');
  }
}

function tableStyle(node, widths) {
  const grid = gridWidth(widths);
  const authored = node.attrs.directusInlineStyle;
  if (!authored || !node.type.spec.attrs.directusInlineStyle?.validate(authored)) return grid;
  const widthProperty = widths.every(Boolean) ? /(?:^|;)\s*width\s*:/i : /(?:^|;)\s*min-width\s*:/i;
  if (widthProperty.test(authored)) return authored;
  return node.attrs.directusGridStyleFirst ? grid + ' ' + authored : authored + ' ' + grid;
}

// Keep the existing resize handle and editable content DOM mounted on update.
function fieldCell(spec, selector, keepLegacy, keepStyles) {
  return { ...spec, attrs: { ...spec.attrs, directusBlockAttrs: blockMetadata,
    ...(keepStyles && { directusInlineStyle: inlineStyle }),
    ...(keepLegacy && { directusLegacyAttrs: legacyAttribute(cellLegacyNames),
      directusCellAlign: { default: undefined, validate: value => value === undefined || textAlignments.includes(value) } }) },
    parseDOM: [{ tag: selector, getAttrs: element => readStockCell(element, keepLegacy, keepStyles) }],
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
        this.inlineStyle = keepStyles ? node.attrs.directusInlineStyle : undefined;
        this.applyPresentation();
      }
      applyPresentation() {
        if (this.metadata?.scope !== undefined) this.dom.setAttribute('scope', this.metadata.scope);
        if (this.cellAlign) this.dom.style.textAlign = this.cellAlign;
        if (this.inlineStyle) {
          this.dom.style.cssText = addInlineStyle({ style: this.dom.style.cssText }, this.inlineStyle).style;
        }
      }
    },
  };
}

export function createTableNodes(keepLegacy = false, keepStyles = false) {
  const tableSelector = keepStyles ? styledTableSelector
    : keepLegacy ? ':is(' + gridSelector + ',table:not([style]):has(> tbody:only-child))' : gridSelector;
  const rowSelector = tableSelector + ' > tbody > tr';
  return {
    table: {
      ...nodes.table,
      attrs: { ...nodes.table.attrs, directusGrid: { default: false }, directusBlockAttrs: blockMetadata,
        ...(keepStyles && { directusInlineStyle: inlineStyle,
          directusGridStyleFirst: { default: undefined, validate: value => value === undefined || value === true } }),
        ...(keepLegacy && { directusLegacyAttrs: legacyAttribute(tableLegacyNames) }) },
      toDOM(node) {
        if (!node.attrs.directusGrid || hasOtherAttributes(node, ['directusGrid', 'directusBlockAttrs', 'directusLegacyAttrs', 'directusInlineStyle', 'directusGridStyleFirst']))
          return nodes.table.toDOM(node);
        const widths = firstRowWidths(node);
        return ['table', { ...outputAttributes(node), 'data-directus-grid': 'true', style: tableStyle(node, widths) },
          ['colgroup', ...widths.map(width => ['col', { style: columnStyle(width) }])], ['tbody', 0]];
      },
      parseDOM: [{ tag: tableSelector, contentElement: ':scope > tbody', getAttrs: element => stockTableAttributes(element, keepLegacy, keepStyles) }],
    },
    table_row: {
      ...nodes.table_row,
      attrs: { ...nodes.table_row.attrs, directusBlockAttrs: blockMetadata,
        ...(keepStyles && { directusInlineStyle: inlineStyle }),
        ...(keepLegacy && { directusLegacyAttrs: legacyAttribute(rowLegacyNames) }) },
      toDOM(node) {
        const spec = nodes.table_row.toDOM(node);
        return ['tr', addInlineStyle({ ...spec[1], ...outputAttributes(node) }, keepStyles && node.attrs.directusInlineStyle), 0];
      },
      parseDOM: [{ tag: rowSelector, getAttrs: element => ({
        ...additionalAttributes(element, keepLegacy && rowLegacyNames), ...(keepStyles && tablePresentation.get(element)),
      }) }],
    },
    table_cell: fieldCell(nodes.table_cell, rowSelector + ' > td', keepLegacy, keepStyles),
    table_header: fieldCell(nodes.table_header, rowSelector + ' > th', keepLegacy, keepStyles),
  };
}

export const tableNodes = createTableNodes();

function hasOtherAttributes(node, allowed) {
  return Object.entries(node.attrs).some(([key, value]) =>
    !allowed.includes(key) && value !== node.type.spec.attrs?.[key]?.default);
}

export function renderDirectusTable(table, renderBlock) {
  const tableAttributes = ['directusGrid', 'directusBlockAttrs', 'directusLegacyAttrs', 'directusInlineStyle', 'directusGridStyleFirst'];
  if (!table.attrs.directusGrid || hasOtherAttributes(table, tableAttributes)) return;
  const map = TableMap.create(table);
  if (!map.valid || table.content.some(row => hasOtherAttributes(row, ['directusBlockAttrs', 'directusLegacyAttrs', 'directusInlineStyle']) || row.content.some(cell =>
    hasOtherAttributes(cell, ['colspan', 'rowspan', 'colwidth', 'scope', 'directusBlockAttrs', 'directusLegacyAttrs', 'directusCellAlign', 'directusInlineStyle'])))) return;
  const widths = firstRowWidths(table);
  const columns = widths.map(col => '<col style="' + columnStyle(col) + '">').join('');
  const rows = table.content.map(row => renderDOMOutputSpec(['tr', addInlineStyle(outputAttributes(row), row.attrs.directusInlineStyle), 0], row.content.map(cell => {
    const tag = cell.type.name === 'table_header' ? 'th' : 'td';
    const { colspan, rowspan, colwidth } = cell.attrs;
    const align = cell.attrs.directusCellAlign;
    const attrs = { ...outputAttributes(cell), colspan, rowspan, colwidth: colwidth?.join(','),
      ...(cell.type.spec.attrs.directusCellAlign && textAlignments.includes(align) && { style: 'text-align: ' + align + ';' }) };
    return renderDOMOutputSpec([tag, addInlineStyle(attrs, cell.attrs.directusInlineStyle), 0],
      cell.content.map((block, index) => renderBlock(block, index, cell)).join(''));
  }).join(''))).join('');
  return renderDOMOutputSpec(['table', { ...outputAttributes(table), style: tableStyle(table, widths) }, 0],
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
