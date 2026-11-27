import { RangeSelection, Selection } from '../../src/core';

export function outlineCommentSelection(selection) {
  const text = selection instanceof RangeSelection ? selection.textSelection : selection;
  return text instanceof Selection && !text.isCollapsed ? text : undefined;
}

/** Project an ordered Fountain selection into Outline's server-side text anchor. */
export function createOutlineCommentAnchor(document, selection) {
  const range = outlineCommentSelection(selection);
  if (!range) return;
  const start = range.path.join('.'), end = range.endPath.join('.');
  let length = 0, seenBlock = false, from, to;
  const parts = [];
  function append(value) {
    length += value.length;
    parts.push(value);
  }
  document.descendants((node, path) => {
    if (node.type.name === 'paragraph' || node.type.name === 'heading') {
      if (seenBlock) append('\n');
      seenBlock = true;
    } else if (node.type.name === 'hard_break') append('\n');
    else if (node.isText) {
      const key = path.join('.');
      if (key === start) from = length + range.from;
      if (key === end) to = length + range.to;
      append(node.text);
    }
  });
  if (from === undefined || to === undefined || from >= to) return;
  const plain = parts.join('');
  const anchorText = plain.slice(from, to);
  if (!anchorText.trim()) return;

  // Outline chooses the first match that satisfies both surrounding strings.
  // Extend the context when a short window would also match another occurrence.
  for (let size = 15; ; size *= 2) {
    const first = Math.max(0, from - size);
    const last = Math.min(plain.length, to + size);
    const context = plain.slice(first, last);
    const match = plain.indexOf(context);
    if (match === first && plain.indexOf(context, match + 1) === -1)
      return { anchorText, anchorPrefix: plain.slice(first, from), anchorSuffix: plain.slice(to, last) };
  }
}
