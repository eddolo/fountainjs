import { StarterKit, TableMap } from '../../src/index';
import { isTableColumnWidth } from '../../src/core/table-column-width';
import { insertStandaloneBlock } from './horizontal-rule';

// TableKit stores an explicit colgroup and cell spans even for an unsized table.
// Limit the custom import rules to that dialect. Ordinary Fountain HTML keeps
// its original projection, and the field's exact-source comparison still applies.
const tableSelector = 'table[style]:has(> colgroup + tbody)';
function stockTableAttributes(table) {
  const [cols, body] = table.children;
  if (table.attributes.length !== 1 || !/^(min-width|width): \d+(?:\.\d+)?px;$/.test(table.getAttribute('style'))
    || table.children.length !== 2 || cols.tagName !== 'COLGROUP' || body.tagName !== 'TBODY'
    || cols.attributes.length || body.attributes.length
    || Array.from(cols.children).some(col => col.tagName !== 'COL' || col.attributes.length !== 1 ||
      !/^(min-width|width): \d+(?:\.\d+)?px;$/.test(col.getAttribute('style')))
    || Array.from(body.children).some(row => row.tagName !== 'TR' || row.attributes.length ||
      Array.from(row.children).some(cell => !['TH','TD'].includes(cell.tagName) ||
        Array.from(cell.attributes).some(a => !['rowspan', 'colspan', 'colwidth'].includes(a.name))))) return false;
  return { directusGrid: true };
}
const cellRule = tag => ({
  tag: tableSelector + ' > tbody > tr > ' + tag,
  getAttrs(element) {
    const colspan = element.colSpan, rowspan = element.rowSpan;
    const raw = element.getAttribute('colwidth');
    const colwidth = raw === null ? null : raw.split(',').map(Number);
    if (colwidth && (colwidth.length !== colspan || !colwidth.every(isTableColumnWidth))) return false;
    if (Array.from(element.attributes).some(a => !['rowspan', 'colspan', 'colwidth'].includes(a.name))) return false;
    return { colspan, rowspan, colwidth };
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

export const tableNodes = {
  table: { ...nodes.table, attrs: { ...nodes.table.attrs, directusGrid: { default: false } },
    toDOM: node => {
      const spec = nodes.table.toDOM(node);
      if (!node.attrs.directusGrid || hasOtherAttributes(node, ['directusGrid'])) return spec;
      const widths = firstRowWidths(node);
      return ['table', { 'data-directus-grid': 'true', style: gridWidth(widths) },
        ['colgroup', ...widths.map(width => ['col', { style: columnStyle(width) }])], ['tbody', 0]];
    },
    parseDOM: [{ tag: tableSelector, contentElement: ':scope > tbody', getAttrs: stockTableAttributes }] },
  table_row: { ...nodes.table_row, parseDOM: [{ tag: tableSelector + ' > tbody > tr' }] },
  table_cell: { ...nodes.table_cell, parseDOM: [cellRule('td')] },
  table_header: { ...nodes.table_header, parseDOM: [cellRule('th')] },
};

function hasOtherAttributes(node, allowed) {
  return Object.entries(node.attrs).some(([key, value]) =>
    !allowed.includes(key) && value !== node.type.spec.attrs?.[key]?.default);
}

export function renderDirectusTable(table, renderBlock) {
  if (!table.attrs.directusGrid || hasOtherAttributes(table, ['directusGrid'])) return;
  const map = TableMap.create(table);
  if (!map.valid || table.content.some(row => hasOtherAttributes(row, []) || row.content.some(cell =>
    hasOtherAttributes(cell, ['colspan', 'rowspan', 'colwidth', 'scope'])))) return;
  const widths = firstRowWidths(table);
  const columns = widths.map(col => '<col style="' + columnStyle(col) + '">').join('');
  const rows = table.content.map(row => '<tr>' + row.content.map(cell => {
    const tag = cell.type.name === 'table_header' ? 'th' : 'td';
    const { colspan, rowspan, colwidth } = cell.attrs;
    const sizes = colwidth ? ' colwidth="' + colwidth.join(',') + '"' : '';
    return '<' + tag + ' colspan="' + colspan + '" rowspan="' + rowspan + '"' + sizes + '>'
      + cell.content.map(renderBlock).join('') + '</' + tag + '>';
  }).join('') + '</tr>').join('');
  return '<table style="' + gridWidth(widths) + '"><colgroup>' + columns + '</colgroup><tbody>' + rows + '</tbody></table>';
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
