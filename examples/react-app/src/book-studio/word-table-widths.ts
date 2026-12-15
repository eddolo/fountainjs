import { Editor, EditorState, EditorView, type NodeJSON } from 'fountainjs-editor';
import editorStyles from 'fountainjs-editor/styles.css?inline';
import { schema } from './project';

// Measure only automatic manuscript tables with local text. Keep every
// authored grid, and never load media just to decide column proportions.
function measurable(table: NodeJSON) {
  if (table.type !== 'table' || table.attrs?.layout === 'fixed' || table.attrs?.preferredWidth ||
      table.attrs?.indentTwips || table.attrs?.placement) return false;
  const count = table.content?.[0]?.content?.length ?? 0;
  return count > 1 && table.content?.every(row => row.content?.length === count &&
    row.content.every(cell => !cell.attrs?.colwidth && Number(cell.attrs?.colspan ?? 1) === 1 &&
      Number(cell.attrs?.rowspan ?? 1) === 1 && cell.content?.every(block =>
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
      const row = table.rows[0];
      if (!row || row.cells.length !== node.content?.[0]?.content?.length) return;
      const widths = Array.from(row.cells, cell => cell.getBoundingClientRect().width);
      const total = widths.reduce((sum, value) => sum + value, 0);
      if (!total || total > width + 1) return;
      // Round cumulative edges to avoid accumulating errors on wide grids.
      let edge = 0, previous = 0;
      const columns = widths.map(value => {
        edge += value;
        const next = Math.round(edge / total * width);
        const pixels = next - previous;
        previous = next;
        return pixels;
      });
      if (columns.some(value => value < 40 || value > 2000)) return;
      content[index] = { ...node, content: node.content?.map(item => ({
        ...item, content: item.content?.map((cell, j) => ({
          ...cell, attrs: { ...cell.attrs, colwidth: [columns[j]] },
        })),
      })) };
    });
  } finally {
    view?.destroy();
    editor.destroy();
    host.remove();
  }
}
