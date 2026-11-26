import { unsetAllMarks } from '../../src/index';
import { selectedBlockPaths } from '../../src/core/block-range';
import { getNodeAtPath } from '../../src/core/transaction/path';
import { SetBlockTypeStep } from '../../src/core/transaction/set-block-type-step';
import { RestructureChildrenStep } from '../../src/core/transaction/restructure-children-step';

const textBlocks = new Set(['paragraph', 'heading', 'code_block']);
const wrappers = new Set(['blockquote', 'bullet_list', 'ordered_list', 'list_item']);
const presentation = new Set(['align', 'alignExplicit', 'dir', 'directionGroup', 'emphasis', 'layout', 'directusImplicitAlignment', 'directusAlignment', 'directusDirectionFirst']);

// Lift formatted paragraphs through list/quote wrappers. Keep tables and custom
// containers in place, including when the selection spans their children.
function liftSelected(node, selected, ancestors) {
  if (selected.has(node)) return [{ node, lift: true }];
  if (!ancestors.has(node)) return [{ node, lift: false }];
  const groups = node.content.map(child => liftSelected(child, selected, ancestors));
  if (!wrappers.has(node.type.name)) return [{ node: node.copy(groups.flat().map(part => part.node)), lift: false }];
  const parts = [];
  let kept = [];
  let start = 0;
  function flush() {
    if (!kept.length) return;
    // A partial wrapper has a new closing boundary. Reusing its old lineage
    // maps the lifted text behind that boundary and collapses the selection.
    const attrs = start && node.type.name === 'ordered_list' ? { ...node.attrs, start: node.attrs.start + start } : node.attrs;
    const fragment = node.type.create(attrs, kept, undefined, node.marks);
    parts.push({ node: fragment, lift: false });
    kept = [];
  }
  groups.forEach((group, index) => {
    for (const part of group) {
      if (part.lift) {
        flush();
        parts.push(part);
      } else {
        if (!kept.length) start = index;
        kept.push(part.node);
      }
    }
  });
  flush();
  return parts;
}

export function clearFormatting(editor) {
  if (!editor.editable) return false;
  return editor.runCommandBatch(() => {
    const marksChanged = unsetAllMarks(editor);
    const { doc, schema, selection } = editor.state;
    const transaction = editor.createTransaction();
    const paragraph = schema.nodes.paragraph;
    const paths = selectedBlockPaths(doc, selection).flatMap(path => {
      const block = getNodeAtPath(doc, path);
      if (textBlocks.has(block.type.name)) return [path];
      const nested = [];
      block.descendants((child, relative) => {
        if (textBlocks.has(child.type.name)) nested.push([...path, ...relative]);
        return !child.isText && !child.type.spec.atom;
      });
      return nested;
    });
    for (const path of paths) {
      const block = getNodeAtPath(transaction.doc, path);
      const metadata = Object.fromEntries(Object.entries(block.attrs).filter(([key]) =>
        !presentation.has(key) && !Object.hasOwn(block.type.spec.attrs ?? {}, key)));
      const plain = paragraph.create(metadata, block.content);
      if (!block.eq(plain)) transaction.step(new SetBlockTypeStep(path, plain));
    }
    const selected = new Set();
    const ancestors = new Set();
    const roots = new Set();
    for (const path of paths) {
      if (path.length === 1) continue;
      selected.add(getNodeAtPath(transaction.doc, path));
      for (let length = 1; length < path.length; length++) ancestors.add(getNodeAtPath(transaction.doc, path.slice(0, length)));
      roots.add(path[0]);
    }
    for (const index of [...roots].sort((a, b) => b - a)) {
      const root = transaction.doc.child(index);
      const lifted = liftSelected(root, selected, ancestors).map(part => part.node);
      if (lifted.length !== 1 || !root.eq(lifted[0])) transaction.step(new RestructureChildrenStep([], index, [root], lifted));
    }
    if (!transaction.docChanged) return marksChanged;
    try { schema.validate(transaction.doc); } catch { return false; }
    return editor.dispatch(transaction);
  });
}
