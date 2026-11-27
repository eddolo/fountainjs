import { addTableColumn, addTableRow, deleteTable, deleteTableColumn, deleteTableRow, getActiveTableCell,
  insertTable, mergeTableCells, splitTableCell, toggleTableHeaderRow } from '../../src/core';
import { OUTLINE_PASTE } from './room';

export function createOutlineTableControls(owner, editor, focusEditor) {
  const toggle = owner.createElement('button');
  toggle.type = 'button';
  toggle.textContent = 'Table';
  toggle.setAttribute('aria-expanded', 'false');

  const panel = owner.createElement('section');
  panel.className = 'fountain-outline-table-panel';
  panel.setAttribute('aria-label', 'Table controls');
  panel.hidden = true;

  const create = owner.createElement('form');
  create.setAttribute('aria-label', 'Insert table');
  function field(name, type) {
    const label = owner.createElement('label');
    const input = owner.createElement('input');
    input.type = type;
    label.append(name, input);
    create.append(label);
    return input;
  }
  const rows = field('Rows', 'number');
  const columns = field('Columns', 'number');
  for (const [input, max] of [[rows, '50'], [columns, '20']]) {
    input.min = '1';
    input.max = max;
    input.step = '1';
    input.value = '3';
    input.required = true;
  }
  const headers = field('Header row', 'checkbox');
  headers.checked = true;
  const insert = owner.createElement('button');
  insert.type = 'submit';
  insert.textContent = 'Insert table';
  create.append(insert);

  const edit = owner.createElement('div');
  edit.setAttribute('role', 'group');
  edit.setAttribute('aria-label', 'Edit table');
  const actions = [
    ['Add row above', () => addTableRow(editor, 'before')],
    ['Add row below', () => addTableRow(editor, 'after')],
    ['Add column before', () => addTableColumn(editor, 'before')],
    ['Add column after', () => addTableColumn(editor, 'after')],
    ['Toggle header row', () => toggleTableHeaderRow(editor)],
    ['Merge selected cells', () => mergeTableCells(editor), (_, selection) => selection.kind === 'cell' && selection.cellPaths.length > 1],
    ['Split cell', () => splitTableCell(editor), ({ cell }) => cell.colspan > 1 || cell.rowspan > 1],
    ['Delete row', () => deleteTableRow(editor)],
    ['Delete column', () => deleteTableColumn(editor)],
    ['Delete table', () => deleteTable(editor)],
  ].map(([label, run, enabled]) => {
    const button = owner.createElement('button');
    button.type = 'button';
    button.textContent = label;
    if (label.startsWith('Delete')) button.dataset.destructive = 'true';
    edit.append(button);
    button.addEventListener('click', () => {
      if (getActiveTableCell(editor) && run()) focusEditor();
    });
    return { button, enabled };
  });

  const close = owner.createElement('button');
  close.type = 'button';
  close.textContent = 'Close table controls';
  panel.append(create, edit, close);
  function setOpen(open) {
    panel.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
    refresh();
  }
  function refresh() {
    if (!editor.editable) {
      panel.hidden = true;
      toggle.setAttribute('aria-expanded', 'false');
    }
    if (panel.hidden) return;
    const active = getActiveTableCell(editor);
    create.hidden = Boolean(active);
    edit.hidden = !active;
    if (active) for (const { button, enabled } of actions) {
      button.disabled = enabled ? !enabled(active, editor.state.selection) : false;
    }
  }
  toggle.addEventListener('mousedown', event => { if (event.button === 0) event.preventDefault(); });
  toggle.addEventListener('click', () => {
    setOpen(panel.hidden);
    if (!panel.hidden && !create.hidden) rows.focus();
  });
  edit.addEventListener('mousedown', event => {
    if (event.button === 0 && event.target.tagName === 'BUTTON') event.preventDefault();
  });
  create.addEventListener('submit', event => {
    event.preventDefault();
    if (getActiveTableCell(editor)) return;
    const inserted = editor.runCommandBatch(() => {
      if (!insertTable(editor, { rows: rows.valueAsNumber, columns: columns.valueAsNumber, headerRow: headers.checked })) return false;
      const { doc, schema } = editor.state;
      const transaction = editor.createTransaction().setMeta(OUTLINE_PASTE, true).setMeta('force', true);
      if (doc.content.at(-1)?.type.name === 'table') {
        // Match Outline’s trailing paragraph and leave authors a way to type below the table.
        transaction.replace(doc.childCount, doc.childCount, [schema.node('paragraph', {}, [schema.text('')])]);
      }
      return editor.dispatch(transaction);
    });
    if (inserted) focusEditor();
  });
  close.addEventListener('click', () => {
    setOpen(false);
    focusEditor();
  });
  panel.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.isComposing) return;
    event.preventDefault();
    event.stopPropagation();
    setOpen(false);
    focusEditor();
  });
  return { toggle, panel, refresh };
}
