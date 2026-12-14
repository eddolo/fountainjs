import { Plugin, Selection, splitBlock, type Editor } from 'fountainjs-editor';
import { insertPageBreak } from 'fountainjs-editor/pages';

export function canBreakAtCursor(editor: Editor, bodyTitle: boolean) {
  const { selection, doc } = editor.state;
  return editor.editable && selection.kind === 'text' && selection.isCollapsed && selection.path.length >= 2
    && !(bodyTitle && selection.from === 0 && selection.path.every(part => part === 0))
    && ['paragraph', 'heading'].includes(doc.child(selection.path[0]).type.name);
}

export function breakAtCursor(editor: Editor, bodyTitle: boolean): boolean {
  if (!canBreakAtCursor(editor, bodyTitle)) return false;
  const { selection, doc, schema } = editor.state;
  const index = selection.path[0], path = selection.path.slice(1);
  let node = doc.child(index);
  let start = selection.from === 0, end = true;
  for (const part of path) {
    start &&= part === 0;
    end &&= part === node.childCount - 1;
    node = node.child(part);
  }
  if (!node.isText) return false;
  if (start) {
    return editor.dispatch(editor.createTransaction().replace(index, index, [schema.node('page_break')])
      .setSelection(Selection.cursor([index + 1, ...path], 0)));
  }
  if (end && selection.from === node.text?.length) return insertPageBreak(editor);
  // Use the normal Enter operation for marks, direction and split attributes.
  // Both steps must land in one undo entry, with the caret in the suffix.
  return editor.runCommandBatch(() => {
    if (!splitBlock(editor)) return false;
    const right = editor.state.selection.path;
    if (right[0] !== index + 1 || editor.state.doc.childCount !== doc.childCount + 1) return false;
    return editor.dispatch(editor.createTransaction().replace(index + 1, index + 1, [schema.node('page_break')])
      .setSelection(Selection.cursor([index + 2, ...right.slice(1)], 0)));
  });
}

export function pageBreakShortcut(hasBodyTitle: (editor: Editor) => boolean) {
  return new Plugin({ props: { handleKeyDown(editor, event) {
    if (event.key !== 'Enter' || !(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey
      || event.isComposing || !(event.target instanceof HTMLElement) || !event.target.isContentEditable) return false;
    // A modifier shortcut must never fall through to Enter and delete a range.
    if (!editor.state.selection.isCollapsed) return true;
    const { doc, selection } = editor.state;
    if (selection.kind !== 'text' || doc.content[selection.path[0]]?.type.name === 'code_block') return false;
    breakAtCursor(editor, selection.path[0] === 0 && hasBodyTitle(editor));
    return true;
  } } });
}
