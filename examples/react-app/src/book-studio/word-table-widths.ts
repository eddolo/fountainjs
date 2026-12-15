import { Editor, EditorState, EditorView, TableMap, type NodeJSON } from 'fountainjs-editor';
import editorStyles from 'fountainjs-editor/styles.css?inline';
import { schema } from './project';

// Measure only automatic manuscript tables with local text. Keep every
// authored grid, and never load media just to decide column proportions.
function measurable(table: NodeJSON) {
  if (table.type !== 'table' || table.attrs?.layout === 'fixed' || table.attrs?.preferredWidth ||
      table.attrs?.indentTwips || table.attrs?.placement) return false;
  return table.content?.some(row => (row.content?.length ?? 0) > 1) &&
    table.content.every(row => row.content?.every(cell => !cell.attrs?.colwidth &&
      cell.content?.every(block =>
        block.type === 'paragraph' && block.content?.every(child => child.type === 'text' || child.type === 'hard_break') !== false)));
}

export function measureWordTables(content: NodeJSON[], width: number) {
  const tables = content.flatMap((node, index) => measurable(node) ? [{ node, index }] : []);
  if (!tables.length || !document.body) return;
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;top:0;left:0;visibility:hidden;pointer-events:none;contain:strict';
  host.style.width = width + 'px';
  host.inert = true;
  const root = host.attachShadow({ mode: 'closed' });
  const style = document.createElement('style');
  style.textContent = editorStyles + '\n.fountain-editor {padding:0;font:17px/1.65 Georgia,serif}';
  const mount = document.createElement('div');
  root.append(style, mount);
  const doc = schema.nodeFromJSON({ type: 'doc', content: tables.map(item => item.node) });
  const editor = new Editor(EditorState.create({ schema, doc }), undefined, false);
  let view: EditorView | undefined;
  try {
    document.body.append(host);
    view = new EditorView(mount, editor, { dropCursor: false });
    const rendered = view.dom.querySelectorAll('table');
    if (rendered.length !== tables.length) return;
    tables.forEach(({ node, index }, i) => {
      const table = rendered[i];
      const grid = TableMap.create(doc.child(i));
      if (grid.problems.length || grid.height !== table.rows.length) return;
      // A rowspan can shift every subsequent DOM cell index. Bind edges to
      // logical columns, even when no single row exposes the whole grid.
      const rtl = getComputedStyle(table).direction === 'rtl';
      const edges = new Map<number, number>();
      const centered = new Set<number>();
      for (const [index, cell] of grid.cells.entries()) {
        const dom = table.rows[cell.row].cells[cell.path[1]];
        if (!dom || dom.colSpan !== cell.colspan || dom.rowSpan !== cell.rowspan) return;
        if (cell.rowspan > 1 && getComputedStyle(dom).verticalAlign === 'middle') centered.add(index);
        const rect = dom.getBoundingClientRect();
        edges.set(cell.column, rtl ? -rect.right : rect.left);
        edges.set(cell.column + cell.colspan, rtl ? -rect.left : rect.right);
      }
      if (edges.size !== grid.width + 1) return;
      const start = edges.get(0)!;
      const total = edges.get(grid.width)! - start;
      if (total <= 0 || total > width + 1) return;
      // Round cumulative edges to avoid accumulating errors on wide grids.
      const boundary = (i: number) => Math.round((edges.get(i)! - start) / total * width);
      const columns = Array.from({ length: grid.width }, (_, j) => boundary(j + 1) - boundary(j));
      if (columns.some(value => value < 40 || value > 2000)) return;
      let ordinal = 0;
      content[index] = { ...node, content: node.content?.map(item => ({
        ...item, content: item.content?.map(cell => {
          const index = ordinal++;
          const { column, colspan } = grid.cells[index];
          const appearance = cell.attrs?.appearance as object | undefined;
          return { ...cell, attrs: {
            ...cell.attrs, colwidth: columns.slice(column, column + colspan),
            // Word defaults to top alignment even for vertically merged cells.
            ...(centered.has(index) && { appearance: { unit: 'pt', verticalAlign: 'center', ...appearance } }),
          } };
        }),
      })) };
    });
  } finally {
    view?.destroy();
    editor.destroy();
    host.remove();
  }
}
