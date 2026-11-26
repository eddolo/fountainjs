import { selectedBlockPaths } from '../../src/core/block-range';
import { getNodeAtPath } from '../../src/core/transaction/path';

export const alignmentChoices = {
  alignleft: 'Align left', aligncenter: 'Center', alignright: 'Align right',
  alignjustify: 'Justify', alignnone: 'Clear alignment',
};

export function selectedAlignmentBlocks({ doc, selection }) {
  const roots = selection.kind === 'cell' ? selection.cellPaths
    : selection.kind === 'text' && selection.isCollapsed ? [selection.path.slice(0, -1)]
    : selectedBlockPaths(doc, selection);
  const blocks = [];
  const visit = (node, path) => {
    if (['paragraph', 'heading'].includes(node.type.name)) blocks.push({ node, path });
    else if (!node.type.spec.atom && !node.isText) node.content.forEach((child, i) => visit(child, [...path, i]));
  };
  for (const path of roots) visit(getNodeAtPath(doc, path), path);
  return blocks;
}

export function alignmentKey({ attrs }) {
  if (attrs.directusImplicitAlignment && attrs.align === 'start'
      || attrs.align === 'left' && !attrs.alignExplicit && !attrs.dir) return 'alignnone';
  return 'align' + attrs.align;
}

export function applyAlignment(editor, key) {
  if (!editor.editable || !Object.hasOwn(alignmentChoices, key)) return false;
  const transaction = editor.createTransaction();
  for (const { node, path } of selectedAlignmentBlocks(editor.state)) {
    if (alignmentKey(node) === key) continue;
    const clear = key === 'alignnone';
    const align = clear ? (node.attrs.dir ? 'start' : 'left') : key.slice(5);
    transaction.setNodeAttrs(path, { ...node.attrs, align,
      alignExplicit: !clear && align === 'left' || undefined,
      directusImplicitAlignment: clear && !!node.attrs.dir || undefined,
      directusAlignment: !clear || undefined });
  }
  return transaction.docChanged && editor.dispatch(transaction);
}
