import { NodeSelection, RangeSelection, Selection, StarterKit, isSafeLinkHref } from '../../src/index';
import { comparePaths, getNodeAtPath } from '../../src/core/transaction/path';
import { textPointToPosition } from '../../src/core/transaction/mapping';
import { selectedImageLink } from './images';

const link = StarterKit.schema.marks.link;
const attributeNames = ['target', 'rel', 'href', 'title'];
const output = mark => {
  const { href, title, target, rel, order } = mark.attrs;
  const attrs = { href, title: title || null, target, rel };
  return ['a', Object.fromEntries((order ?? attributeNames).map(key => [key, attrs[key]])), 0];
};
export function fieldLinkProtocols(raw) {
  if (!Array.isArray(raw)) return [];
  const schemes = raw.filter(entry => typeof entry === 'string')
    .map(entry => entry.trim().toLowerCase().replace(/:\/*$/, ''))
    .filter(entry => /^[a-z][a-z0-9+.-]*$/.test(entry));
  return Object.freeze([...new Set(schemes)].sort());
}

export const createDirectusLink = linkProtocols => ({
  ...link,
  linkProtocols,
  attrs: {
    ...link.attrs,
    href: { validate: value => typeof value === 'string' && value.length <= 2048 && isSafeLinkHref(value, linkProtocols, true) },
    target: { default: null, validate: value => value === null || value === '_self' || value === '_blank' },
    rel: { default: null, validate: value => value === null || typeof value === 'string' },
    order: { default: null, validate: value => value === null || Array.isArray(value) && value.every(key => attributeNames.includes(key)) },
  },
  parseDOM: [{ tag: 'a[href]', getAttrs(element) {
    const href = element.getAttribute('href');
    if (!isSafeLinkHref(href, linkProtocols)) return false;
    const keys = element.getAttributeNames().filter(key => attributeNames.includes(key));
    const canonical = attributeNames.filter(key => keys.includes(key));
    return { href, title: element.title, target: element.getAttribute('target'), rel: element.getAttribute('rel'),
      order: keys.every((key, index) => canonical[index] === key) ? null : keys };
  } }],
  toDOM: output,
  toHTML: output,
});
export const directusLink = createDirectusLink([]);

export function fieldAllowsLink(editor, href) {
  return isSafeLinkHref(href, editor?.state.schema.marks.link?.spec.linkProtocols);
}

const linkOf = node => node.marks.find(mark => mark.type.name === 'link');

// A link is stored as one mark on each inline child, including images.
function wholeInlineLink(doc, selection, path, active) {
  const parentPath = path.slice(0, -1);
  const parent = getNodeAtPath(doc, parentPath);
  let first = path.at(-1), last = first;
  if (active) {
    while (first > 0 && linkOf(parent.child(first - 1))?.eq(active)) first--;
    while (last + 1 < parent.childCount && linkOf(parent.child(last + 1))?.eq(active)) last++;
  }
  const segments = parent.content.slice(first, last + 1).map((node, i) => ({
    node, path: [...parentPath, first + i], from: 0, to: node.nodeSize,
  }));
  const hasInlineObject = segments.some(segment => !segment.node.isText);
  return { doc, selection, active, segments, hasInlineObject,
    text: segments.map(segment => segment.node.text ?? '').join('') };
}

function textSegments(doc, selection) {
  const { path, endPath, from, to } = selection;
  const segments = [];
  function visit(node, at, starts, ends) {
    if (node.isText) {
      segments.push({ node, path: at, from: starts ? from : 0, to: ends ? to : node.text.length });
      return true;
    }
    if (node.type.name === 'directus_inline_asset') {
      segments.push({ node, path: at, from: 0, to: node.nodeSize });
      return true;
    }
    if (node.type.spec.atom || node.type.spec.code || !node.type.spec.content) return false;
    const first = starts ? path[at.length] : 0;
    const last = ends ? endPath[at.length] : node.childCount - 1;
    for (let i = first; i <= last; i++) {
      if (!visit(node.child(i), [...at, i], starts && i === first, ends && i === last)) return false;
    }
    return true;
  }
  return visit(doc, [], true, true) && segments.length ? segments : null;
}

export function linkSelection(editor) {
  if (!editor?.editable) return null;
  const { doc, selection } = editor.state;
  if (selection.kind === 'node') {
    const image = selectedImageLink(doc, selection);
    return image?.inline ? wholeInlineLink(doc, selection, image.path, image.active) : image;
  }
  if (!['text', 'range'].includes(selection.kind)) return null;
  const projected = selection.kind === 'range' ? selection.textSelection : selection;
  if (!projected) return null;
  const { path, endPath } = projected;
  if (!path.length || !endPath.length) return null;
  if (selection.kind === 'range' && (textPointToPosition(doc, path, projected.from) !== selection.structuralFrom
    || textPointToPosition(doc, endPath, projected.to) !== selection.structuralTo)) return null;
  let segments = textSegments(doc, projected);
  if (!segments) return null;
  const parentPath = path.slice(0, -1);
  const sameParent = comparePaths(parentPath, endPath.slice(0, -1)) === 0;
  if (sameParent && segments.length > 1) {
    // A native range can end at offset zero of the text just outside a link.
    const selected = segments.filter(segment => segment.from < segment.to);
    if (selected.length) segments = selected;
  }
  const mark = linkOf(segments[0].node);
  const active = mark && segments.every(({node}) => linkOf(node)?.eq(mark)) ? mark : null;
  if (active && sameParent) return wholeInlineLink(doc, selection, segments[0].path, active);
  if (segments.some(segment => !segment.node.isText)) return null;
  return { doc, segments, selection, active, text: segments.map(({node,from,to}) => node.text.slice(from,to)).join('') };
}

export function writeLink(editor, range, attrs, label) {
  if (!range || !editor?.editable || editor.state.doc !== range.doc) return false;
  if (attrs && !fieldAllowsLink(editor, attrs.href)) return false;
  if (range.image) {
    const updated = range.image.withAttrs({ ...range.image.attrs,
      href: attrs?.href ?? null, target: attrs?.target ?? null, rel: attrs?.rel ?? null, title: attrs?.title || null });
    const transaction = editor.createTransaction().replaceNode(range.path, [updated]);
    return editor.dispatch(transaction.setSelection(new NodeSelection(transaction.doc, range.path)));
  }
  const { segments, text } = range;
  const start = segments[0], end = segments.at(-1);
  const mark = attrs && editor.state.schema.mark('link', attrs);
  const tr = editor.createTransaction();
  if (range.hasInlineObject) {
    // Only update the destination. Replacing these children with a text label would lose artwork.
    if (label !== undefined && label !== text) return false;
    for (const { node, path } of segments) {
      const marks = [...node.marks];
      const index = marks.indexOf(linkOf(node));
      if (index >= 0) marks.splice(index, 1);
      if (mark) marks.splice(Math.max(0, index), 0, mark);
      tr.replaceNode(path, [node.withMarks(marks)]);
    }
    return editor.dispatch(tr.setSelection(range.selection));
  }
  if (mark && label !== text) {
    tr.replaceTextRange(start.path, start.from, end.path, end.to, label);
    const inserted = getNodeAtPath(tr.doc, start.path);
    const parts = [];
    if (start.from) parts.push(inserted.withText(inserted.text.slice(0, start.from)));
    const cursorPath = [...start.path.slice(0,-1), start.path.at(-1) + parts.length];
    parts.push(editor.state.schema.text(label, [mark]));
    const suffix = inserted.text.slice(start.from + label.length);
    if (suffix) parts.push(inserted.withText(suffix));
    tr.replaceNode(start.path, parts).setSelection(Selection.cursor(cursorPath, label.length));
  } else {
    // Replace right to left so splitting a text run never shifts a pending path.
    for (const {node,path,from,to} of [...segments].reverse()) {
      if (from === to) continue;
      const marks = node.marks.filter(m => m.type.name !== 'link');
      const parts = [];
      if (from) parts.push(node.withText(node.text.slice(0,from)));
      parts.push(node.withText(node.text.slice(from,to)).withMarks(mark ? [mark,...marks] : marks));
      if (to < node.text.length) parts.push(node.withText(node.text.slice(to)));
      tr.replaceNode(path, parts);
    }
    const from = textPointToPosition(range.doc, start.path, start.from);
    const to = textPointToPosition(range.doc, end.path, end.to);
    const backward = range.selection.backward;
    tr.setSelection(new RangeSelection(tr.doc, backward ? to : from, backward ? from : to));
  }
  return editor.dispatch(tr);
}
