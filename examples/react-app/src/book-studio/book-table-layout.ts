import { getActiveTableCell, type Editor } from 'fountainjs-editor';

type Table = NonNullable<ReturnType<typeof getActiveTableCell>>;

export function compactRows(editor: Editor, target: Table) {
  const tr = editor.createTransaction();
  target.table.content.forEach((row, index) => {
    if (row.attrs.rowHeight) tr.setNodeAttrs([...target.tablePath, index], { ...row.attrs, rowHeight: undefined });
  });
  for (const { path, node } of target.map.cells) {
    const appearance = node.attrs.appearance as { padding?: object } | undefined;
    tr.setNodeAttrs(path, { ...node.attrs, appearance: { unit: 'pt', ...appearance,
      padding: { ...(!appearance && !target.table.attrs.appearance ? { left: 9, right: 9 } : {}), ...appearance?.padding, top: 1, bottom: 1 } } });
  }
  editor.dispatch(tr);
}

// Work in displayed pixels. Word's preferred width and the sum of its
// original grid widths can differ substantially after fitting to a sheet.
export function resizeBookTable(editor: Editor, event: PointerEvent | KeyboardEvent) {
  if (!(event.target instanceof Element)) return;
  const handle = event.target.closest<HTMLElement>('.fountain-table-cell__resize-handle');
  const table = handle?.closest('table');
  const path = handle?.parentElement?.dataset.fountainPath;
  if (!handle || !table || !path || !editor.editable) return;
  const active = getActiveTableCell(editor, path.split('.').map(Number));
  if (!active || !active.map.valid) return;
  const { map, cell, tablePath } = active;
  const index = cell.column + cell.colspan - 1;
  const outside = index === map.width - 1;
  const direction = getComputedStyle(table).direction === 'rtl' ? -1 : 1;
  const parent = table.parentElement!;
  const style = getComputedStyle(parent);
  const available = parent.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  const width = table.getBoundingClientRect().width;
  const columns = Array.from(table.querySelectorAll<HTMLTableColElement>(':scope > colgroup > col'));
  const original = Array.from({ length: map.width }, (_, i) => {
    const measured = columns[i]?.getBoundingClientRect().width;
    if (measured) return measured;
    const single = map.cells.find(item => item.column === i && item.colspan === 1);
    return single && table.querySelector<HTMLElement>('[data-fountain-path="' + single.path.join('.') + '"]')
      ?.getBoundingClientRect().width || map.columnWidth(i) || width / map.width;
  });
  const total = original.reduce((a, b) => a + b, 0);
  if (!width || !total || available < 40) return;
  const doc = editor.state.doc;
  const savedWidth = table.style.width;
  const savedColumns = columns.map(col => col.style.width);
  const pair = original[index] + (original[index + 1] ?? 0);
  const minimum = Math.min(40, pair / 2);
  const adjust = (delta: number, commit: boolean) => {
    const widths = original.slice();
    let next = width;
    if (outside) {
      const factor = active.table.attrs.placement === 'center' ? 2 : 1;
      next = Math.min(available, Math.max(Math.min(width, 40 * map.width), width + factor * delta));
    } else {
      widths[index] = Math.max(minimum, Math.min(pair - minimum, original[index] + delta));
      widths[index + 1] = pair - widths[index];
    }
    if (!commit) {
      table.style.width = next + 'px';
      columns.forEach((col, i) => { col.style.width = widths[i] / total * 100 + '%'; });
      return;
    }
    if (doc !== editor.state.doc || !editor.editable || !delta) return;
    if (outside ? Math.abs(next - width) < .5 : widths[index] === original[index]) return;
    const tr = editor.createTransaction();
    const preferredWidth = { unit: 'percent', value: Math.min(100, Math.round(next / available * 10000) / 100) };
    tr.setNodeAttrs(tablePath, { ...active.table.attrs, layout: 'fixed', preferredWidth });
    // Grid values are ratios under a percentage preference. Re-scaling them
    // to the new sheet pixels would round narrow columns back up to 40.
    const scale = Math.max(1, 40 / Math.min(...widths));
    const grid = widths.map(w => Math.max(40, Math.min(2000, Math.round(w * scale))));
    for (const item of map.cells) {
      tr.setNodeAttrs(item.path, { ...item.node.attrs, colwidth: grid.slice(item.column, item.column + item.colspan) });
    }
    editor.dispatch(tr.setMeta('table$resize', true));
  };
  event.preventDefault();
  event.stopPropagation();
  if ('key' in event) {
    adjust((event.key === 'ArrowLeft' ? -1 : 1) * direction * (event.shiftKey ? 25 : 5), true);
    return;
  }
  // Firefox can report the screen origin while the captured pointer is
  // outside the window. Keep the last real preview until it returns.
  let lastDelta = 0;
  const delta = (e: PointerEvent) => {
    if (e.clientX === 0 && e.clientY < 0) return lastDelta;
    lastDelta = direction * (e.clientX - event.clientX);
    return lastDelta;
  };
  const move = (e: PointerEvent) => {
    if (e.pointerId === event.pointerId && editor.state.doc === doc) adjust(delta(e), false);
  };
  const end = (e: PointerEvent) => {
    if (e.pointerId !== event.pointerId) return;
    handle.removeEventListener('pointermove', move);
    handle.removeEventListener('pointerup', end);
    handle.removeEventListener('lostpointercapture', end);
    table.style.width = savedWidth;
    columns.forEach((col, i) => { col.style.width = savedColumns[i]; });
    if (e.type === 'pointerup') adjust(delta(e), true);
  };
  handle.setPointerCapture(event.pointerId);
  handle.addEventListener('pointermove', move);
  handle.addEventListener('pointerup', end);
  handle.addEventListener('lostpointercapture', end);
}
