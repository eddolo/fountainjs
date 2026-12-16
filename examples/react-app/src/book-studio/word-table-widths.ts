import { Editor, EditorState, EditorView, TableMap, type NodeJSON } from 'fountainjs-editor';
import editorStyles from 'fountainjs-editor/styles.css?inline';
import { createPageGeometry } from 'fountainjs-editor/pages';
import { type bookPrintSetup, schema } from './project';
import { printTableStyles } from './print-tables';

// Never fetch an external resource to calculate Word dimensions.
function embedded(node: NodeJSON) {
  return !node.attrs?.srcset && typeof node.attrs?.src === 'string' &&
    /^data:image\/(?:png|jpeg|gif|webp);base64,/i.test(node.attrs.src);
}

function measurementPlan(table: NodeJSON) {
  if (table.type !== 'table') return;
  const grid = automatic(table);
  let pictures = 0;
  for (const row of table.content ?? []) for (const cell of row.content ?? []) {
    for (const block of cell.content ?? []) {
      if (block.type === 'image_super' && embedded(block)) pictures++;
      else if (block.type !== 'paragraph') return;
      for (const child of block.content ?? []) {
        if (child.type === 'inline_image' && embedded(child)) pictures++;
        else if (child.type !== 'text' && child.type !== 'hard_break') return;
      }
    }
  }
  if (grid || pictures) return { grid, pictures };
}

function automatic(table: NodeJSON) {
  return table.attrs?.layout !== 'fixed' && !table.attrs?.preferredWidth &&
    !table.attrs?.indentTwips && !table.attrs?.placement &&
    table.content?.some(row => (row.content?.length ?? 0) > 1) &&
    table.content.every(row => row.content?.every(cell => !cell.attrs?.colwidth));
}

// Word drawings need absolute sizes. Resolve percentages and em units inside
// the rendered cell, without changing the manuscript or its original pixels.
function fitImages(table: NodeJSON, dom: HTMLTableElement): NodeJSON | undefined {
  const images = dom.querySelectorAll('img');
  if (!images.length) return;
  let ordinal = 0;
  let valid = true;
  function fit(node: NodeJSON): NodeJSON {
    let attrs = node.attrs;
    if (node.type === 'image_super' || node.type === 'inline_image') {
      const image = images[ordinal++];
      if (!image?.naturalWidth || image.getAttribute('src') !== attrs?.src) {
        valid = false;
        return node;
      }
      const { width, height } = image.getBoundingClientRect();
      if (!width || !height) valid = false;
      attrs = { ...attrs, width: width + 'px', height: height + 'px' };
    }
    return { ...node, attrs, content: node.content?.map(fit) };
  }
  const result = fit(table);
  return valid && ordinal === images.length ? result : undefined;
}

function eagerImages(node: NodeJSON): NodeJSON {
  const image = node.type === 'image_super' || node.type === 'inline_image';
  if (!image && !node.content?.length) return node;
  return { ...node, ...(image && { attrs: { ...node.attrs, loading: 'eager' } }),
    content: node.content?.map(eagerImages) };
}

// A fixed grid can exceed the paper even though max-width keeps it on screen.
// Fit the export copy only. Never infer missing columns from merged cells.
function fitFixedGrid(node: NodeJSON, width: number, warnings: string[]) {
  if (node.type !== 'table' || node.attrs?.layout !== 'fixed' || node.attrs.indentTwips) return node;
  const preference = node.attrs.preferredWidth as { unit: string; value: number } | undefined;
  if (preference && (preference.unit !== 'pt' || preference.value * 4 / 3 <= width)) return node;
  const grid = TableMap.create(schema.nodeFromJSON(node));
  if (grid.problems.length) return node;
  const columns = Array.from({ length: grid.width }, (_, i) => grid.columnWidth(i) ?? 0);
  const total = columns.reduce((a, b) => a + b, 0);
  if (total <= width || columns.includes(0)) return node;
  let position = 0, edge = 0;
  const fitted = columns.map(column => {
    position += column;
    const previous = edge;
    edge = Math.round(position / total * width * 15);
    return (edge - previous) / 15;
  });
  if (fitted.some(column => column < 40)) {
    warnings.push('A wide table needs columns narrower than 40 pixels to fit. Check the table in Word.');
    return node;
  }
  warnings.push('A wide table was scaled to the text margins in Word. The project keeps its original column widths.');
  let ordinal = 0;
  return { ...node, attrs: { ...node.attrs, preferredWidth: { unit: 'percent', value: 100 } },
    content: node.content?.map(row => ({ ...row, content: row.content?.map(cell => {
      const { column, colspan } = grid.cells[ordinal++];
      return { ...cell, attrs: { ...cell.attrs, colwidth: fitted.slice(column, column + colspan) } };
    }) })) };
}

export async function measureWordTables(content: NodeJSON[], setup: ReturnType<typeof bookPrintSetup>, warnings: string[]) {
  // Measure before Word rounds the page size and margins to whole twips.
  const paper = createPageGeometry({ size: setup.size, margins: setup.margins, unitsPerMillimetre: 96 / 25.4 });
  const width = paper.size.width - paper.margins.left - paper.margins.right;
  const wordWidth = (setup.word.width - setup.word.marginLeft - setup.word.marginRight) * 96 / 72;
  for (const [index, node] of content.entries()) content[index] = fitFixedGrid(node, wordWidth, warnings);
  const tables = content.flatMap((node, index) => {
    const plan = measurementPlan(node);
    return plan ? [{ node, index, ...plan }] : [];
  });
  if (!tables.length || !document.body) return;
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;top:0;left:0;visibility:hidden;pointer-events:none;contain:strict';
  host.style.width = width + 'px';
  host.inert = true;
  const root = host.attachShadow({ mode: 'closed' });
  const style = document.createElement('style');
  style.textContent = editorStyles + `
    #book-page-measure > .fountain-editor {
      padding: 0; font: 17px/1.65 Georgia, serif; overflow-wrap: anywhere;
      display: flex; flex-direction: column; align-items: stretch; min-width: 0;
      --book-image-height: ${paper.bodyHeight - 44}px;
    }
    #book-page-measure > .fountain-editor > * { flex-shrink: 0; }
    ${printTableStyles}`;
  const mount = document.createElement('div');
  mount.id = 'book-page-measure';
  root.append(style, mount);
  const doc = schema.nodeFromJSON({ type: 'doc', content: tables.map(({ node, pictures }) => pictures ? eagerImages(node) : node) });
  const editor = new Editor(EditorState.create({ schema, doc }), undefined, false);
  let view: EditorView | undefined;
  try {
    document.body.append(host);
    view = new EditorView(mount, editor, { dropCursor: false });
    const images = view.dom.querySelectorAll('img');
    if (images.length) await Promise.allSettled(Array.from(images, image => image.decode()));
    const rendered = view.dom.querySelectorAll('table');
    if (rendered.length !== tables.length) return;
    tables.forEach(({ node: original, index, grid: measureGrid, pictures }, i) => {
      const table = rendered[i];
      const node = pictures ? fitImages(original, table) : original;
      if (!node) return;
      content[index] = node;
      if (!measureGrid) return;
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
        if ((pictures || cell.rowspan > 1) && getComputedStyle(dom).verticalAlign === 'middle') centered.add(index);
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
      // A measured picture depends on the column ratios. Absolute cell widths
      // alone would overflow a narrower editor when the file is reopened.
      const attrs = pictures && !node.attrs?.layout
        ? { ...node.attrs, layout: 'fixed', preferredWidth: { unit: 'percent', value: 100 } } : node.attrs;
      content[index] = { ...node, attrs, content: node.content?.map(item => ({
        ...item, content: item.content?.map(cell => {
          const index = ordinal++;
          const { column, colspan } = grid.cells[index];
          const appearance = cell.attrs?.appearance as object | undefined;
          return { ...cell, attrs: {
            ...cell.attrs, colwidth: columns.slice(column, column + colspan),
            // Word defaults to top alignment beside figures and in merged cells.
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
