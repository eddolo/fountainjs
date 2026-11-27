import { Selection, deleteSelection, insertDocument } from '../../src/index';
import { getNodeAtPath, getTextLeaves } from '../../src/core/transaction/path';

export function insertHorizontalRule(editor) {
  return insertStandaloneBlock(editor, editor.state.schema.node('horizontal_rule'));
}

export function insertStandaloneBlock(editor, node, caretInside) {
  if (!editor.editable) return false;
  const { schema, selection } = editor.state;
  if (selection.kind !== 'text') return insertDocument(editor, schema.topNodeType.create({}, [node]));
  if (!selection.isCollapsed) return editor.runCommandBatch(() => deleteSelection(editor) && insertStandaloneBlock(editor, node, caretInside));

  const { doc } = editor.state;
  const blockPath = selection.path.slice(0, -1);
  const block = getNodeAtPath(doc, blockPath);
  const textIndex = selection.path.at(-1);
  const text = block.child(textIndex);
  if (!text.isText) return false;
  const left = block.content.slice(0, textIndex);
  const right = block.content.slice(textIndex + 1);
  if (selection.from) left.push(text.withText(text.text.slice(0, selection.from)));
  if (selection.from < text.text.length) right.unshift(text.withText(text.text.slice(selection.from)));

  const replacement = [];
  if (left.some(node => !node.isText || node.text.length)) replacement.push(block.copy(left));
  replacement.push(node);
  const containerPath = blockPath.slice(0, -1);
  const index = blockPath.at(-1);
  const followingIndex = index + replacement.length;
  let following = getNodeAtPath(doc, containerPath).content[index + 1];
  if (right.some(node => !node.isText || node.text.length)) {
    following = replacement.length === 1 ? block.copy(right) : block.type.create(block.attrs, right);
    replacement.push(following);
  } else if (!following || !getTextLeaves(following).length) {
    following = schema.node('paragraph', {}, [schema.text('')]);
    replacement.push(following);
  }
  const transaction = editor.createTransaction().replaceNode(blockPath, replacement);
  try { schema.validate(transaction.doc); } catch { return false; }
  if (caretInside) {
    transaction.setSelection(Selection.cursor([...containerPath, followingIndex - 1, ...caretInside], 0));
    return editor.dispatch(transaction);
  }
  const first = getTextLeaves(following)[0];
  if (!first) return false;
  transaction.setSelection(Selection.cursor([...containerPath, followingIndex, ...first.path], 0));
  return editor.dispatch(transaction);
}
