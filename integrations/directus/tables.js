import { StarterKit, TableMap } from '../../src/index';
import { isTableColumnWidth } from '../../src/core/table-column-width';
import { insertStandaloneBlock } from './horizontal-rule';
import { renderDOMOutputSpec } from '../../src/core/exporters/html-exporter';
import { blockMetadata, isBlockMetadata, readBlockMetadata } from './block-formats';

// TableKit stores an explicit colgroup and cell spans even for an unsized table.
// Limit the custom import rules to that dialect. Ordinary Fountain HTML keeps
// its original projection, and the field's exact-source comparison still applies.
const tableSelector = 'table[style]:has(> colgroup + tbody)';
function stockTableAttributes(table) {
  const [cols, body] = table.children;
  if (table.getAttributeNames().some(name => name !== 'style' && !isBlockMetadata(name)) || !/^(min-width|width): \d+(?:\.\d+)?px;$/.test(table.getAttribute('style'))
    || table.children.length !== 2 || cols.tagName !== 'COLGROUP' || body.tagName !== 'TBODY'
    || cols.attributes.length || body.attributes.length
    || Array.from(cols.children).some(col => col.tagName !== 'COL' || col.attributes.length !== 1 ||
      !/^(min-width|width): \d+(?:\.\d+)?px;$/.test(col.getAttribute('style')))
    || Array.from(body.children).some(row => row.tagName !== 'TR' || row.getAttributeNames().some(name => !isBlockMetadata(name)) ||
      Array.from(row.children).some(cell => !['TH','TD'].includes(cell.tagName) ||
        cell.getAttributeNames().some(name => !cellAttribute(name))))) return false;
  return { directusGrid: true, ...readBlockMetadata(table) };
}
const cellAttribute = name => ['rowspan', 'colspan', 'colwidth'].includes(name) || isBlockMetadata(name);
const cellRule = tag => ({
  tag: tableSelector + ' > tbody > tr > ' + tag,
  getAttrs(element) {
    const colspan = element.colSpan, rowspan = element.rowSpan;
    const raw = element.getAttribute('colwidth');
    const colwidth = raw === null ? null : raw.split(',').map(Number);
    if (colwidth && (colwidth.length !== colspan || !colwidth.every(isTableColumnWidth))) return false;
    if (element.getAttributeNames().some(name => !cellAttribute(name))) return false;
    return { colspan, rowspan, colwidth, ...readBlockMetadata(element) };
  },
});
const nodes = StarterKit.schema.nodes;
function firstRowWidths(table) {
  return table.child(0).content.flatMap(cell =>
    Array.from({ length: cell.attrs.colspan }, (_, col) => cell.attrs.colwidth?.[col] || 0));
}
const gridWidth = widths => (widths.every(Boolean) ? 'width' : 'min-width') + ': '
  + widths.reduce((sum, col) => sum + (col || 25), 0) + 'px;';
const columnStyle = col => (col ? 'width: ' + col : 'min-width: 25') + 'px;';

// Keep the existing resize handle and editable content DOM mounted on update.
function fieldCell(spec, tag) {
  return { ...spec, attrs: { ...spec.attrs, directusBlockAttrs: blockMetadata }, parseDOM: [cellRule(tag)],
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
      syncMetadata(node) {
        const next = node.attrs.directusBlockAttrs;
        if (next === this.metadata) return;
        for (const key of Object.keys(this.metadata ?? {})) {
          if (!next || !Object.hasOwn(next, key)) this.dom.removeAttribute(key);
        }
        for (const [key, value] of Object.entries(next ?? {})) this.dom.setAttribute(key, value);
        this.metadata = next;
      }
    },
  };
}

export const tableNodes = {
  table: { ...nodes.table, attrs: { ...nodes.table.attrs, directusGrid: { default: false }, directusBlockAttrs: blockMetadata },
    toDOM: node => {
      const spec = nodes.table.toDOM(node);
      if (!node.attrs.directusGrid || hasOtherAttributes(node, ['directusGrid', 'directusBlockAttrs'])) return spec;
      const widths = firstRowWidths(node);
      return ['table', { ...node.attrs.directusBlockAttrs, 'data-directus-grid': 'true', style: gridWidth(widths) },
        ['colgroup', ...widths.map(width => ['col', { style: columnStyle(width) }])], ['tbody', 0]];
    },
    parseDOM: [{ tag: tableSelector, contentElement: ':scope > tbody', getAttrs: stockTableAttributes }] },
  table_row: { ...nodes.table_row, attrs: { ...nodes.table_row.attrs, directusBlockAttrs: blockMetadata },
    toDOM: node => {
      const spec = nodes.table_row.toDOM(node);
      return node.attrs.directusBlockAttrs ? ['tr', { ...spec[1], ...node.attrs.directusBlockAttrs }, 0] : spec;
    },
    parseDOM: [{ tag: tableSelector + ' > tbody > tr', getAttrs: readBlockMetadata }] },
  table_cell: fieldCell(nodes.table_cell, 'td'),
  table_header: fieldCell(nodes.table_header, 'th'),
};

function hasOtherAttributes(node, allowed) {
  return Object.entries(node.attrs).some(([key, value]) =>
    !allowed.includes(key) && value !== node.type.spec.attrs?.[key]?.default);
}

export function renderDirectusTable(table, renderBlock) {
  if (!table.attrs.directusGrid || hasOtherAttributes(table, ['directusGrid', 'directusBlockAttrs'])) return;
  const map = TableMap.create(table);
  if (!map.valid || table.content.some(row => hasOtherAttributes(row, ['directusBlockAttrs']) || row.content.some(cell =>
    hasOtherAttributes(cell, ['colspan', 'rowspan', 'colwidth', 'scope', 'directusBlockAttrs'])))) return;
  const widths = firstRowWidths(table);
  const columns = widths.map(col => '<col style="' + columnStyle(col) + '">').join('');
  const rows = table.content.map(row => renderDOMOutputSpec(['tr', row.attrs.directusBlockAttrs ?? {}, 0], row.content.map(cell => {
    const tag = cell.type.name === 'table_header' ? 'th' : 'td';
    const { colspan, rowspan, colwidth } = cell.attrs;
    const attrs = { ...cell.attrs.directusBlockAttrs, colspan, rowspan, colwidth: colwidth?.join(',') };
    return renderDOMOutputSpec([tag, attrs, 0], cell.content.map((block, index) => renderBlock(block, index, cell)).join(''));
  }).join(''))).join('');
  return renderDOMOutputSpec(['table', { ...table.attrs.directusBlockAttrs, style: gridWidth(widths) }, 0],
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
