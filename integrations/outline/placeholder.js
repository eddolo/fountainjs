import { Selection, deleteSelection, insertDocument } from '../../src/core';
import { comparePaths, getNodeAtPath } from '../../src/core/transaction/path';
import { OUTLINE_PASTE } from './room';

const placeholder = node => node?.isText && node.marks.some(mark => mark.type.name === 'outline_placeholder');

function fieldAt(doc, path) {
  if (path.length < 2) return;
  const parentPath = path.slice(0, -1);
  const parent = getNodeAtPath(doc, parentPath);
  let start = path.at(-1), end = start;
  if (!placeholder(parent.content[start])) return;
  while (placeholder(parent.content[start - 1])) start--;
  while (placeholder(parent.content[end + 1])) end++;
  return Selection.range([...parentPath, start], 0, [...parentPath, end], parent.child(end).text.length);
}

function fieldForSelection(editor, backward = false) {
  const { doc, selection } = editor.state;
  if (!editor.editable || selection.kind !== 'text') return;
  const node = getNodeAtPath(doc, selection.path);
  let field = fieldAt(doc, selection.path);
  if (selection.isCollapsed) {
    if (backward && !selection.from) {
      if (!selection.path.at(-1)) return;
      field = fieldAt(doc, [...selection.path.slice(0, -1), selection.path.at(-1) - 1]);
    } else if (!backward && selection.from === node.text?.length) return;
  } else {
    const end = field && comparePaths(selection.endPath, field.endPath);
    if (!field || end > 0 || (end === 0 && selection.to > field.to)) return;
  }
  return field;
}

export function selectOutlinePlaceholder(editor, event) {
  if (!editor.editable || event.button !== 0 || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return false;
  const marker = event.target.closest?.('[data-outline-placeholder]');
  const leaf = marker?.closest('[data-fountain-text-path]') ?? marker?.querySelector('[data-fountain-text-path]');
  if (!leaf) return false;
  const path = leaf.dataset.fountainTextPath.split('.').map(Number);
  const field = fieldAt(editor.state.doc, path);
  if (!field) return false;
  return editor.dispatch(editor.createTransaction().setSelection(field));
}

export function expandOutlinePlaceholderSelection(editor) {
  const field = fieldForSelection(editor);
  return Boolean(field && editor.dispatch(editor.createTransaction().setSelection(field)));
}

export function fillOutlinePlaceholder(editor, text, backward = false) {
  const field = fieldForSelection(editor, backward);
  if (!field) return false;
  const { doc, schema } = editor.state;
  if (!editor.dispatch(editor.createTransaction().setSelection(field))) return false;
  if (!text) return deleteSelection(editor);
  const marks = getNodeAtPath(doc, field.path).marks.filter(mark => mark.type.name !== 'outline_placeholder');
  const content = text.replace(/\r\n?/g, '\n').split('\n')
    .map(line => schema.node('paragraph', {}, line ? [schema.text(line, marks)] : []));
  return editor.runCommandBatch(() => insertDocument(editor, schema.node('doc', {}, content))
    && editor.dispatch(editor.createTransaction().setMeta(OUTLINE_PASTE, true).setMeta('force', true)));
}
