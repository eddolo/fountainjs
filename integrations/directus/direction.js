import { selectedBlockPaths } from '../../src/core/block-range';
import { getNodeAtPath } from '../../src/core/transaction/path';
import { alignmentKey } from './alignment';

const supported = new Set(['paragraph', 'heading', 'blockquote', 'bullet_list', 'ordered_list', 'list_item']);

export function applyDirection(editor, dir) {
  if (!editor.editable || !['ltr', 'rtl'].includes(dir)) return false;
  const { doc, selection } = editor.state;
  const paths = selection.kind === 'cell' ? selection.cellPaths
    : selection.kind === 'text' && selection.isCollapsed ? [selection.path.slice(0, -1)]
    : selectedBlockPaths(doc, selection);
  const owners = new Map();
  for (const path of paths) {
    // At a caret inside a nested list the stock command addresses the nearest
    // list and item of each type. An outer list can have its own direction.
    const seen = new Set();
    for (let length = path.length; length > 0; length--) {
      const ancestor = path.slice(0, length);
      const type = getNodeAtPath(doc, ancestor).type.name;
      if (!supported.has(type) || seen.has(type)) continue;
      seen.add(type);
      owners.set(ancestor.join('.'), ancestor);
    }
    if (selection.kind === 'all' || selection.kind === 'node' || selection.kind === 'cell') {
      getNodeAtPath(doc, path).descendants((node, relative) => {
        if (supported.has(node.type.name)) {
          const child = [...path, ...relative];
          owners.set(child.join('.'), child);
        }
        return !node.type.spec.atom && !node.isText;
      });
    }
  }
  const transaction = editor.createTransaction();
  for (const path of owners.values()) {
    const node = getNodeAtPath(doc, path);
    if (node.attrs.dir === dir && !node.attrs.directionGroup) continue;
    const attrs = { ...node.attrs, dir, directionGroup: undefined };
    if (attrs.directusAlignment) attrs.directusDirectionFirst = true;
    if (['paragraph', 'heading'].includes(node.type.name) && alignmentKey(node) === 'alignnone') {
      attrs.align = 'start';
      attrs.directusImplicitAlignment = true;
    }
    transaction.setNodeAttrs(path, attrs);
  }
  return transaction.docChanged && editor.dispatch(transaction);
}
