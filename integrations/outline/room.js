import * as Y from 'yjs';
import { AddMarkRangeStep, AddMarkStep, NodeSelection, RemoveMarkRangeStep, RemoveMarkStep,
  ReplaceNodeStep, ReplaceRangeStep, ReplaceStep, ReplaceTextRangeStep, ReplaceTextStep, Selection, SetNodeAttrsStep, resolveDocumentPoint,
  textPointToPosition } from '../../src/core';
import { SplitNodeStep } from '../../src/core/transaction/split-node-step';
import { JoinTextBlocksStep } from '../../src/core/transaction/text-block-boundary';
import { ReplaceDocumentStep } from '../../src/core/transaction/replace-document-step';
import { SetBlockTypeStep } from '../../src/core/transaction/set-block-type-step';
import { RestructureChildrenStep } from '../../src/core/transaction/restructure-children-step';
import { getTextRangeSegments } from '../../src/core/transaction/path';
import { blockLineage, hasSharedBlockLineage } from '../../src/core/schema/block-lineage';
import { mathSourceChange } from '../../src/extensions/math-source-change';
import { readOutlineDocument, writeOutlineDocument, writeOutlineNode } from './document';
import { isOutlineMath } from './math';

const commentKey = attrs => JSON.stringify([attrs.id, attrs.userId, attrs.resolved ?? false, attrs.draft ?? false]);

function readChild(child, path, commentKeys) {
  if (child instanceof Y.XmlElement) {
    // Stock stores optional attribute defaults in Yjs, even when they are
    // absent from its JSON. Defined values still go through the strict reader.
    const attrs = Object.fromEntries(Object.entries(child.getAttributes()).filter(([, value]) => value !== undefined));
    const content = child.toArray().flatMap((part, index) => readChild(part, path + '[' + index + ']', commentKeys));
    return [{ type: child.nodeName, ...(Object.keys(attrs).length && { attrs }), ...(content.length && { content }) }];
  }
  if (child instanceof Y.XmlText) {
    return child.toDelta().map(({ insert, attributes }, index) => {
      if (typeof insert !== 'string' || !insert.length)
        throw new TypeError(path + '[' + index + '] is not a text run in an Outline room');
      const marks = Object.entries(attributes ?? {}).map(([type, attrs]) => {
        if (!/^comment(?:--[a-zA-Z0-9+/=]{8})?$/.test(type)) return { type, attrs };
        if (commentKeys && attrs && typeof attrs === 'object') {
          const key = commentKey(attrs);
          const existing = commentKeys.get(key);
          if (existing && existing.type !== type) throw new TypeError('Ambiguous Outline room comment mark');
          if (!existing) commentKeys.set(key, { type, attrs });
        }
        return { type: 'comment', attrs };
      });
      return { type: 'text', text: insert, ...(marks.length && { marks }) };
    });
  }
  throw new TypeError(path + ' is not an Outline XML element or text run');
}

export function readOutlineRoom(room, commentKeys) {
  const content = room.getXmlFragment('default').toArray()
    .flatMap((child, index) => readChild(child, 'default[' + index + ']', commentKeys));
  return readOutlineDocument({ type: 'doc', content });
}

export function createOutlineUndoManager(room, origin) {
  return new Y.UndoManager(room.getXmlFragment('default'), {
    trackedOrigins: new Set([origin]),
    deleteFilter(item) {
      if (!(item.content instanceof Y.ContentType)) return true;
      const child = item.content.type;
      // Yjs filters parent deletions after deleting the local children. Any
      // surviving content may have been added by someone else to this block.
      return !(child instanceof Y.XmlElement || child instanceof Y.XmlText) || child.length === 0;
    },
  });
}

const modelAt = (document, path) => path.reduce((node, index) => node.child(index), document);
const roomAt = (fragment, path) => path.reduce((parent, index) => parent?.get(index), fragment);
const same = (left, right) => JSON.stringify(left) === JSON.stringify(right);
const proseBlock = node => node.type.name === 'paragraph' || node.type.name === 'heading';
const textBlock = node => proseBlock(node) || node.type.name === 'code_block';
const listItem = node => node.type.name === 'list_item' || node.type.name === 'task_item';
export const OUTLINE_PASTE = 'outline:paste';
export const OUTLINE_REVISION = 'outline:revision';

function inlineOffset(block, index, offset) {
  return block.content.slice(0, index).reduce((position, child) => position + (child.isText ? child.text.length : 1), offset);
}

// A single native XmlText can contain several Fountain leaves, and adjacent
// equally marked Fountain leaves can share one native run after a join.
function locateInline(block, offset) {
  const children = block.toArray();
  for (const [index, child] of children.entries()) {
    if (child instanceof Y.XmlText) {
      if (offset <= child.length) return { index, text: child, offset };
      offset -= child.length;
    } else {
      if (offset === 0) return { index, offset };
      offset--;
    }
  }
  if (offset !== 0) throw new Error('The Outline inline position is missing');
  return { index: children.length, offset };
}

export function captureOutlineCaret(fragment, document, selection) {
  const caret = selection.kind === 'range' ? selection.textSelection : selection;
  if (caret?.kind !== 'text' || !caret.isCollapsed || caret.path.length < 2) return;
  const blockPath = caret.path.slice(0, -1);
  const block = roomAt(fragment, blockPath);
  if (!(block instanceof Y.XmlElement)) return;
  const model = modelAt(document, blockPath);
  if (!textBlock(model)) return;
  const offset = inlineOffset(model, caret.path.at(-1), caret.from);
  try {
    const at = locateInline(block, offset);
    return at.text ? Y.createRelativePositionFromTypeIndex(at.text, at.offset, -1)
      : Y.createRelativePositionFromTypeIndex(block, at.index, -1);
  } catch { return undefined; }
}

export function resolveOutlineCaret(fragment, document, relative) {
  if (!relative) return;
  const absolute = Y.createAbsolutePositionFromRelativePosition(relative, fragment.doc);
  if (!absolute) return;
  const { type, index } = absolute;
  const insideText = type instanceof Y.XmlText;
  const block = insideText ? type.parent : type;
  if (!(block instanceof Y.XmlElement)) return;
  const children = block.toArray();
  const boundary = insideText ? children.indexOf(type) : index;
  if (boundary < 0) return;
  let offset = insideText ? index : 0;
  for (const child of children.slice(0, boundary)) offset += child instanceof Y.XmlText ? child.length : 1;

  const blockPath = nativePath(fragment, block);
  if (!blockPath) return;
  const model = blockPath.reduce((node, child) => node?.content[child], document);
  if (!model || !textBlock(model)) return;
  for (const [leaf, child] of model.content.entries()) {
    if (child.isText && offset <= child.text.length) return Selection.cursor([...blockPath, leaf], offset);
    offset = Math.max(0, offset - (child.isText ? child.text.length : 1));
  }
}

function nativePath(fragment, element) {
  const path = [];
  for (let node = element; node !== fragment; node = node.parent) {
    const parent = node.parent;
    if (!(parent instanceof Y.XmlFragment)) return;
    const position = parent.toArray().indexOf(node);
    if (position < 0) return;
    path.unshift(position);
  }
  return path;
}

function nativeNode(fragment, document, path, model) {
  if (!model.type.isInline) return roomAt(fragment, path);
  const parentPath = path.slice(0, -1);
  const offset = inlineOffset(modelAt(document, parentPath), path.at(-1), 0);
  return inlineSegments(roomAt(fragment, parentPath), offset, offset + 1)[0]?.child;
}

export function captureOutlineMathSelection(fragment, document, selection) {
  if (selection.kind !== 'node') return;
  const model = modelAt(document, selection.nodePath);
  if (!isOutlineMath(model)) return;
  try {
    const native = nativeNode(fragment, document, selection.nodePath, model);
    if (native instanceof Y.XmlElement && native.nodeName === writeOutlineNode(model).type) return native;
  } catch { /* An incompatible native snapshot has no usable bookmark. */ }
}

export function resolveOutlineMathSelection(fragment, document, element) {
  const path = nativePath(fragment, element);
  if (!path?.length) return;
  if (element.nodeName === 'math_block') return new NodeSelection(document, path);
  const index = path.pop();
  const model = modelAt(document, path);
  let offset = element.parent.toArray().slice(0, index).reduce((size, child) =>
    size + (child instanceof Y.XmlText ? child.length : 1), 0);
  for (const [leaf, child] of model.content.entries()) {
    if (!offset && child.type.name === 'inline_math') return new NodeSelection(document, [...path, leaf]);
    offset -= child.isText ? child.text.length : 1;
    if (offset < 0) return;
  }
}

function markAttributes(value, commentKeys) {
  return Object.fromEntries((value.marks ?? []).map(mark => {
    if (mark.type !== 'comment') return [mark.type, mark.attrs ?? {}];
    const native = commentKeys.get(commentKey(mark.attrs));
    if (!native) throw new TypeError('The Outline room does not contain this comment mark');
    return [native.type, native.attrs];
  }));
}

function encodeInline(value, commentKeys) {
  return (value.content ?? []).map(child => child.type === 'text' ? { ...child, attributes: markAttributes(child, commentKeys) } : child);
}

function insertInline(block, at, content) {
  let text = at.text, offset = at.offset;
  let index = at.index + (text ? 1 : 0);
  for (const child of content) {
    if (child.type === 'text') {
      if (!text) {
        text = new Y.XmlText();
        block.insert(index++, [text]);
        offset = 0;
      }
      text.insert(offset, child.text, child.attributes);
      offset += child.text.length;
    } else {
      const inline = new Y.XmlElement(child.type);
      for (const [name, value] of Object.entries(child.attrs ?? {})) inline.setAttribute(name, value);
      block.insert(index++, [inline]);
      if (child.content?.length) appendInline(inline, child.content.map(leaf => ({ ...leaf, attributes: {} })));
      text = undefined;
    }
  }
}

function appendInline(block, content) {
  const last = block.get(block.length - 1);
  const at = last instanceof Y.XmlText
    ? { index: block.length - 1, text: last, offset: last.length }
    : { index: block.length, offset: 0 };
  insertInline(block, at, content);
}

function inlineSegments(block, from, to) {
  const segments = [];
  let position = 0;
  for (const [index, child] of block.toArray().entries()) {
    const length = child instanceof Y.XmlText ? child.length : 1;
    const start = Math.max(from - position, 0);
    const end = Math.min(to - position, length);
    if (end > start) segments.push({ child, index, start, length: end - start });
    position += length;
    if (position >= to) break;
  }
  if (position < to) throw new RangeError('The Outline inline range is missing');
  return segments;
}

function prepareInlineReplacement(block, from, to, content = []) {
  const at = locateInline(block, from);
  const deletions = inlineSegments(block, from, to).reverse();
  // Inline elements interrupt a native XmlText. Keep its leading run and
  // move the surviving tail into a text node after the element.
  const tailStart = at.offset + to - from;
  const tail = at.text && tailStart < at.text.length && content.some(child => child.type !== 'text')
    ? sliceInline(at.text.toDelta().map(({ insert, attributes }) => ({
      type: 'text', text: insert, attributes: attributes ?? {},
    })), tailStart)
    : [];
  return () => {
    for (const { child, index, start, length } of deletions) {
      if (child instanceof Y.XmlText) child.delete(start, length);
      else block.delete(index, 1);
    }
    if (tail.length) at.text.delete(at.offset, at.text.length - at.offset);
    insertInline(block, at, [...content, ...tail]);
  };
}

const isMarkAddition = step => step instanceof AddMarkRangeStep || step instanceof AddMarkStep;
const isMarkChange = step => isMarkAddition(step) || step instanceof RemoveMarkRangeStep || step instanceof RemoveMarkStep;

function prepareMarkChanges(fragment, before, steps, commentKeys) {
  const edits = [];
  let document = before;
  for (const step of steps) {
    const adding = isMarkAddition(step);
    const type = adding ? step.mark.type : step.markType;
    if (type.name === 'outline_comment') throw new TypeError('Outline comment marks are managed by Outline');
    const startPath = step.startPath ?? step.path, endPath = step.endPath ?? step.path;
    for (const segment of getTextRangeSegments(document, startPath, step.from, endPath, step.to)) {
      if (segment.from === segment.to) continue;
      const marks = adding ? [step.mark] : segment.node.marks.filter(mark => mark.type === type);
      if (!marks.length) continue;
      const attributes = markAttributes(writeOutlineNode(segment.node.withMarks(marks)), commentKeys);
      if (!adding) for (const key of Object.keys(attributes)) attributes[key] = null;
      const path = segment.path.slice(0, -1), leaf = segment.path.at(-1);
      const model = modelAt(document, path), block = roomAt(fragment, path);
      const from = inlineOffset(model, leaf, segment.from);
      for (const { child, start, length } of inlineSegments(block, from, from + segment.to - segment.from)) {
        if (!(child instanceof Y.XmlText)) throw new TypeError('Outline formatting must refer to native text');
        edits.push(() => child.format(start, length, attributes));
      }
    }
    document = step.apply(document);
  }
  return () => { for (const edit of edits) edit(); };
}

function prepareTextRange(fragment, before, after, step, commentKeys) {
  const firstPath = step.startPath.slice(0, -1);
  const lastPath = step.endPath.slice(0, -1);
  const left = modelAt(before, firstPath);
  const right = modelAt(before, lastPath);
  if (!textBlock(left) || !textBlock(right)) throw new TypeError('An Outline text range requires text blocks');
  const target = roomAt(fragment, firstPath);
  const firstLeaf = step.startPath.at(-1), lastLeaf = step.endPath.at(-1);
  const from = inlineOffset(left, firstLeaf, step.from);
  const inserted = step.text ? [{
    type: 'text', text: step.text, attributes: markAttributes(writeOutlineNode(left.child(firstLeaf)), commentKeys),
  }] : [];
  if (same(firstPath, lastPath)) {
    return prepareInlineReplacement(target, from, inlineOffset(left, lastLeaf, step.to), inserted);
  }
  if (!proseBlock(left) || !proseBlock(right))
    return prepareRangeProjection(fragment, before, after, commentKeys,
      { block: left, offset: from }, { block: right, offset: inlineOffset(right, lastLeaf, step.to) });

  const parentPath = firstPath.slice(0, -1);
  if (!same(parentPath, lastPath.slice(0, -1))) {
    return prepareRangeProjection(fragment, before, after, commentKeys,
      { block: left, offset: from }, { block: right, offset: inlineOffset(right, lastLeaf, step.to) });
  }
  const first = firstPath.at(-1), last = lastPath.at(-1);
  const finalLeaf = right.child(lastLeaf);
  const suffix = writeOutlineNode(right.copy([
    finalLeaf.withText(finalLeaf.text.slice(step.to)), ...right.content.slice(lastLeaf + 1),
  ]));
  assertInlineTransfer(suffix);
  const content = encodeInline(suffix, commentKeys);
  const replace = prepareInlineReplacement(target, from, inlineOffset(left, left.childCount, 0), inserted);
  const parent = roomAt(fragment, parentPath);
  return () => {
    replace();
    appendInline(target, content);
    parent.delete(first + 1, last - first);
  };
}

function asTextRange(step, start, end) {
  if (step instanceof ReplaceTextRangeStep) return step;
  if (step instanceof ReplaceTextStep)
    return new ReplaceTextRangeStep(step.path, step.from, step.path, step.to, step.text);
  if (step instanceof ReplaceRangeStep && start.kind === 'text' && end.kind === 'text')
    return new ReplaceTextRangeStep(start.path, start.offset, end.path, end.offset, step.text);
}

function prepareTextReplacements(fragment, before, steps, commentKeys) {
  let upperBound = Infinity;
  const edits = steps.map(step => {
    const blockPath = step.startPath.slice(0, -1);
    const from = textPointToPosition(before, step.startPath, step.from);
    const to = textPointToPosition(before, step.endPath, step.to);
    if (!same(blockPath, step.endPath.slice(0, -1)) || to <= from || to > upperBound)
      throw new TypeError('Outline replacements must be disjoint and ordered from end to start');
    upperBound = from;
    // Edits to the right cannot invalidate an earlier range in the same native text.
    return prepareTextRange(fragment, before, before, step, commentKeys);
  });
  return () => { for (const edit of edits) edit(); };
}

function assertInlineTransfer(value) {
  if (value.marks || value.content?.some(child => child.type !== 'text'
    && (child.marks || !['image', 'math_inline', 'mention', 'emoji'].includes(child.type) && (child.type !== 'br' || child.attrs || child.content))))
    throw new TypeError('The Outline block contains inline content this structural edit cannot preserve');
}

function prepareSplit(fragment, before, after, step, commentKeys) {
  const parentPath = step.path.slice(0, -1);
  const index = step.path.at(-1);
  const source = modelAt(before, step.path);
  const next = modelAt(after, [...parentPath, index + 1]);
  const inList = listItem(source) && next.type === source.type && step.splitPath.length === 2;
  const [blockIndex, textIndex] = inList ? step.splitPath : [undefined, step.splitPath[0]];
  const block = inList ? source.child(blockIndex) : source;
  if ((!inList && step.splitPath.length !== 1) || !proseBlock(block) || !proseBlock(inList ? next.child(0) : next))
    throw new TypeError('Only Outline text blocks and their list items can be split');
  const parent = roomAt(fragment, parentPath);
  const item = parent.get(index);
  const left = inList ? item.get(blockIndex) : item;
  const at = locateInline(left, inlineOffset(block, textIndex, step.offset));
  const insert = prepareBlockInsertion(writeOutlineNode(next), commentKeys);
  return () => {
    insert(parent, index + 1);
    if (at.text && at.offset < at.text.length) at.text.delete(at.offset, at.text.length - at.offset);
    const firstRemoved = at.index + (at.text ? 1 : 0);
    if (firstRemoved < left.length) left.delete(firstRemoved, left.length - firstRemoved);
    if (inList && blockIndex + 1 < item.length) item.delete(blockIndex + 1, item.length - blockIndex - 1);
  };
}

function prepareJoin(fragment, before, path, result, commentKeys) {
  const parentPath = path.slice(0, -1);
  const index = path.at(-1);
  const source = modelAt(before, path);
  const removed = modelAt(before, [...parentPath, index + 1]);
  const inList = listItem(source) && removed.type === source.type;
  const blockIndex = inList ? source.content.findLastIndex(textBlock) : 0;
  const left = inList ? source.content[blockIndex] : source;
  const right = inList ? removed.content[0] : removed;
  if (!left || !right || !proseBlock(left) || !proseBlock(right))
    throw new TypeError('Only adjacent Outline text blocks and their list items can be joined');
  const merged = left.copy([...left.content, ...right.content]);
  const expected = inList ? source.copy([...source.content.slice(0, blockIndex), merged,
    ...source.content.slice(blockIndex + 1), ...removed.content.slice(1)]) : merged;
  if (!same(writeOutlineNode(result), writeOutlineNode(expected)))
    throw new TypeError('The Outline join must preserve both blocks’ inline content');
  const added = writeOutlineNode(right);
  assertInlineTransfer(added);
  const content = encodeInline(added, commentKeys);
  const parent = roomAt(fragment, parentPath);
  const leading = parent.get(index);
  const target = inList ? leading.get(blockIndex) : leading;
  const tail = inList ? removed.content.slice(1).map(node => prepareBlockInsertion(writeOutlineNode(node), commentKeys)) : [];
  return () => {
    appendInline(target, content);
    const end = leading.length;
    tail.forEach((insert, offset) => insert(leading, end + offset));
    parent.delete(index + 1, 1);
  };
}

function changedSiblings(before, after, path = []) {
  let start = 0;
  while (start < before.childCount && before.content[start] === after.content[start]) start++;
  let end = before.childCount, newEnd = after.childCount;
  while (end > start && newEnd > start && before.content[end - 1] === after.content[newEnd - 1]) {
    end--;
    newEnd--;
  }
  if (end === start + 1 && newEnd === start + 1) {
    const old = before.child(start), next = after.child(start);
    if (!textBlock(old) && hasSharedBlockLineage(old, next)) return changedSiblings(old, next, [...path, start]);
  }
  return { path, start, end, old: before.content.slice(start, end), next: after.content.slice(start, newEnd) };
}

function sliceInline(content = [], from = 0, to = Infinity) {
  const result = [];
  let position = 0;
  for (const node of content) {
    const length = node.type === 'text' ? node.text.length : 1;
    const start = Math.max(0, from - position), end = Math.min(length, to - position);
    if (start < end) result.push(node.type === 'text' ? { ...node, text: node.text.slice(start, end) } : node);
    position += length;
    if (position >= to) break;
  }
  return result;
}

function inlineEdge(document, point) {
  const isText = point.kind === 'text';
  const block = modelAt(document, isText ? point.path.slice(0, -1) : point.parentPath);
  if (textBlock(block)) return { block,
    offset: inlineOffset(block, isText ? point.path.at(-1) : point.index, isText ? point.offset : 0),
  };
}

function prepareRangeProjection(fragment, before, after, commentKeys, startEdge, endEdge) {
  const { path, start, old, next } = changedSiblings(before, after);
  return prepareBlockChildren(roomAt(fragment, path), start, old, next, commentKeys, (target, previous, node) => {
    const original = writeOutlineNode(previous, 'doc', true);
    const replacement = writeOutlineNode(node, 'doc', true);
    assertInlineTransfer(replacement);
    if (!same(original.attrs, replacement.attrs)) throw new TypeError('An Outline range changed a retained block’s attributes');
    const oldLength = inlineOffset(previous, previous.childCount, 0);
    const newLength = inlineOffset(node, node.childCount, 0);
    const startsHere = previous === startEdge?.block, endsHere = previous === endEdge?.block;
    const from = startsHere ? startEdge.offset : 0;
    const to = endsHere ? endEdge.offset : oldLength;
    const replacementEnd = newLength - (oldLength - to);
    if ((!startsHere && !endsHere) || replacementEnd < from
      || !same(sliceInline(original.content, 0, from), sliceInline(replacement.content, 0, from))
      || !same(sliceInline(original.content, to), sliceInline(replacement.content, replacementEnd)))
      throw new TypeError('An Outline range changed text outside its cut boundaries');
    const content = encodeInline({ content: sliceInline(replacement.content, from, replacementEnd) }, commentKeys);
    return prepareInlineReplacement(target, from, to, content);
  });
}

function prepareBlockInsertion(value, commentKeys) {
  if (value.type === 'text' || value.type === 'br')
    throw new TypeError('Outline block insertion reached inline content outside a text block');
  const contents = ['paragraph', 'heading', 'code_block', 'code_fence', 'math_block', 'embed'].includes(value.type)
    ? encodeInline(value, commentKeys) : null;
  if (contents) assertInlineTransfer(value);
  const children = contents ? [] : (value.content ?? []).map(child => prepareBlockInsertion(child, commentKeys));
  return (parent, index) => {
    const node = new Y.XmlElement(value.type);
    for (const [key, attribute] of Object.entries(value.attrs ?? {})) node.setAttribute(key, attribute);
    parent.insert(index, [node]);
    if (contents) appendInline(node, contents);
    else children.forEach((insert, offset) => insert(node, offset));
  };
}

function prepareBlockTypes(fragment, before, after, steps, commentKeys) {
  const paths = new Map(steps.map(step => [step.path.join('.'), step.path]));
  const updates = [...paths.values()].map(path => {
    const source = modelAt(before, path), next = modelAt(after, path);
    if (!proseBlock(source) || !proseBlock(next)) throw new TypeError('Only Outline paragraph and heading types can be changed');
    const parent = roomAt(fragment, path.slice(0, -1));
    const index = path.at(-1);
    if (source.type === next.type) {
      const block = parent.get(index);
      return source.attrs.level !== next.attrs.level ? () => block.setAttribute('level', next.attrs.level) : undefined;
    }
    // A native XML element cannot change its tag. Keep its parent and siblings.
    const insert = prepareBlockInsertion(writeOutlineNode(next), commentKeys);
    return () => {
      parent.delete(index, 1);
      insert(parent, index);
    };
  });
  return () => updates.forEach(update => update?.());
}

const listNode = node => ['bullet_list', 'ordered_list', 'task_list'].includes(node.type.name) || listItem(node);
const nodeIdentity = node => blockLineage(node) ?? node;

function prepareBlockChildren(parent, start, previous, content, commentKeys, updateRetainedText) {
  const positions = new Map();
  previous.forEach((node, index) => {
    const key = nodeIdentity(node);
    // Keep one native owner when a source list is split into two copies.
    if (!positions.has(key)) positions.set(key, index);
  });
  const retained = new Set(), updates = [], insertions = [];
  let lastRetained = -1;
  for (const [index, node] of content.entries()) {
    const oldIndex = positions.get(nodeIdentity(node));
    const current = previous[oldIndex];
    if (oldIndex === undefined || oldIndex <= lastRetained || current.type !== node.type) {
      insertions.push([index, prepareBlockInsertion(writeOutlineNode(node), commentKeys)]);
      continue;
    }
    lastRetained = oldIndex;
    retained.add(oldIndex);
    if (current === node) continue;
    const target = parent.get(start + oldIndex);
    if (textBlock(node)) {
      if (!same(writeOutlineNode(current, 'doc', true), writeOutlineNode(node, 'doc', true))) {
        if (!updateRetainedText) throw new TypeError('An Outline list restructuring cannot rewrite retained text');
        updates.push(updateRetainedText(target, current, node));
      }
      continue;
    }
    const children = prepareBlockChildren(target, 0, current.content, node.content, commentKeys, updateRetainedText);
    const attributesChanged = !same(current.attrs, node.attrs);
    const attrs = attributesChanged ? writeOutlineNode(node).attrs : undefined;
    const oldAttrs = attributesChanged ? writeOutlineNode(current).attrs : undefined;
    updates.push(() => {
      children();
      for (const key of Object.keys(oldAttrs ?? {})) if (!Object.hasOwn(attrs ?? {}, key)) target.removeAttribute(key);
      for (const [key, value] of Object.entries(attrs ?? {})) if (!same(value, oldAttrs?.[key])) target.setAttribute(key, value);
    });
  }
  return () => {
    updates.forEach(update => update());
    for (let index = previous.length - 1; index >= 0; index--) {
      if (!retained.has(index)) parent.delete(start + index, 1);
    }
    insertions.forEach(([index, insert]) => insert(parent, start + index));
  };
}

function preparePaste(fragment, transaction, commentKeys) {
  const { path, start, end, old, next } = changedSiblings(transaction.originalDoc, transaction.doc);
  if (!next.length) throw new TypeError('The Outline paste did not insert content');
  const parent = roomAt(fragment, path);
  const first = old[0], replacement = next[0], selection = transaction.originalSelection;
  const retainsBlock = first && hasSharedBlockLineage(first, replacement);
  let updateLeadingBlock;
  if (retainsBlock) {
    if (!textBlock(first) || !textBlock(replacement) || !same(selection.path.slice(0, -1), [...path, start]))
      throw new TypeError('The Outline paste crosses a block structure that cannot retain its original content');
    const oldValue = writeOutlineNode(first, 'doc', true), newValue = writeOutlineNode(replacement, 'doc', true);
    const offset = inlineOffset(first, selection.path.at(-1), selection.from);
    if (oldValue.type !== newValue.type || !same(oldValue.attrs, newValue.attrs)
      || !same(sliceInline(oldValue.content, 0, offset), sliceInline(newValue.content, 0, offset)))
      throw new TypeError('The Outline paste would change text before the selection');
    assertInlineTransfer(newValue);
    const target = parent.get(start);
    const previousLength = inlineOffset(first, first.childCount, 0);
    if (old.length === 1 && next.length === 1 && same(selection.endPath.slice(0, -1), [...path, start])) {
      const endOffset = inlineOffset(first, selection.endPath.at(-1), selection.to);
      const newEnd = inlineOffset(replacement, replacement.childCount, 0) - (previousLength - endOffset);
      if (newEnd < offset || !same(sliceInline(oldValue.content, endOffset), sliceInline(newValue.content, newEnd)))
        throw new TypeError('The Outline paste would change text after the selection');
      const content = encodeInline({ content: sliceInline(newValue.content, offset, newEnd) }, commentKeys);
      return prepareInlineReplacement(target, offset, endOffset, content);
    }
    const content = encodeInline({ content: sliceInline(newValue.content, offset) }, commentKeys);
    const trim = prepareInlineReplacement(target, offset, previousLength);
    updateLeadingBlock = () => {
      trim();
      appendInline(target, content);
    };
  }

  const firstNew = start + (retainsBlock ? 1 : 0);
  const inserts = next.slice(firstNew - start).map(node => prepareBlockInsertion(writeOutlineNode(node), commentKeys));
  return () => {
    updateLeadingBlock?.();
    if (end > firstNew) parent.delete(firstNew, end - firstNew);
    inserts.forEach((insert, index) => insert(parent, firstNew + index));
  };
}

export function isOutlineInlineTyping(transaction) {
  const [step] = transaction.steps;
  const selection = transaction.originalSelection;
  return transaction.steps.length === 1 && step instanceof ReplaceNodeStep && step.content.length > 0
    && !transaction.getMeta(OUTLINE_PASTE) && selection.kind === 'text' && selection.isCollapsed
    && same(selection.path, step.path) && step.content.every(node => node.isText);
}

export function outlineMathEditPath(transaction) {
  const [step] = transaction.steps;
  if (transaction.steps.length !== 1 || !(step instanceof ReplaceNodeStep) || step.content.length !== 1) return;
  const before = modelAt(transaction.originalDoc, step.path);
  if (isOutlineMath(before) && step.content[0].type === before.type) return step.path;
}

function prepareMathSource(fragment, document, path, before, after) {
  const native = nativeNode(fragment, document, path, before);
  if (!(native instanceof Y.XmlElement) || native.nodeName !== writeOutlineNode(before).type)
    throw new TypeError('The native Outline equation could not be found');
  const { from, to, text } = mathSourceChange(before.attrs.latex, after.attrs.latex);
  return prepareInlineReplacement(native, from, to, text ? [{ type: 'text', text, attributes: {} }] : []);
}

export function prepareOutlineTransaction(room, transaction) {
  if (!transaction.docChanged) return;
  const before = transaction.originalDoc;
  const commentKeys = new Map();
  // Yjs can order active format keys differently after copying overlapping
  // runs. Outline treats the marks as a set at each text position.
  const options = { canonicalMarks: true };
  if (!same(writeOutlineDocument(readOutlineRoom(room, commentKeys), options), writeOutlineDocument(before, options)))
    throw new Error('The Outline room changed before the edit');
  writeOutlineDocument(transaction.doc);

  const fragment = room.getXmlFragment('default');
  const [first, second] = transaction.steps;
  const structural = transaction.steps.length === 1 && first instanceof ReplaceRangeStep;
  const start = structural ? resolveDocumentPoint(before, first.from, 1) : undefined;
  const end = structural && first.from !== first.to ? resolveDocumentPoint(before, first.to, -1) : start;
  const range = transaction.steps.length === 1 && asTextRange(first, start, end);
  const resize = transaction.steps.length === 1 && transaction.getMeta('table$resize') === true;
  const tableDeletionCaret = transaction.steps.length === 2 && first instanceof ReplaceNodeStep && !first.content.length
    && second instanceof ReplaceStep && second.from === transaction.doc.childCount - 1 && second.to === second.from
    && second.content.length === 1 && second.content[0].type.name === 'paragraph' && !second.content[0].textContent
    && modelAt(before, first.path).type.name === 'table';
  const selected = (transaction.steps.length === 1 && (first instanceof ReplaceNodeStep || resize) || tableDeletionCaret)
    ? modelAt(before, first.path) : undefined;
  const mathEdit = outlineMathEditPath(transaction);
  let apply;
  if (range)
    apply = prepareTextRange(fragment, before, transaction.doc, range, commentKeys);
  else if (transaction.steps.every(step => step instanceof ReplaceTextRangeStep))
    apply = prepareTextReplacements(fragment, before, transaction.steps, commentKeys);
  else if (structural)
    apply = prepareRangeProjection(fragment, before, transaction.doc, commentKeys, inlineEdge(before, start), inlineEdge(before, end));
  else if (selected?.type.name === 'table') {
    const next = resize ? modelAt(transaction.doc, first.path) : first.content[0];
    if (next?.type === selected.type && hasSharedBlockLineage(selected, next) && (resize || first.content.length === 1))
      apply = prepareBlockChildren(roomAt(fragment, first.path), 0, selected.content, next.content, commentKeys);
    else if (resize) throw new TypeError('Outline could not retain the resized table');
    else apply = prepareRangeProjection(fragment, before, transaction.doc, commentKeys);
  } else if (mathEdit) {
    apply = prepareMathSource(fragment, before, mathEdit, selected, first.content[0]);
  } else if (['horizontal_rule', 'code_block', 'outline_attachment', 'outline_video', 'outline_embed', 'math_block'].includes(selected?.type.name))
    apply = prepareRangeProjection(fragment, before, transaction.doc, commentKeys);
  else if (['hard_break', 'outline_image', 'inline_math', 'outline_mention', 'outline_emoji'].includes(selected?.type.name)) {
    const block = modelAt(before, first.path.slice(0, -1));
    const offset = inlineOffset(block, first.path.at(-1), 0);
    apply = prepareRangeProjection(fragment, before, transaction.doc, commentKeys, { block, offset }, { block, offset: offset + 1 });
  } else if (transaction.steps.length === 1 && first instanceof ReplaceDocumentStep && transaction.getMeta(OUTLINE_REVISION) === true) {
    const { path, start, old, next } = changedSiblings(before, transaction.doc);
    apply = prepareBlockChildren(roomAt(fragment, path), start, old, next, commentKeys);
  } else if (transaction.steps.every(isMarkChange))
    apply = prepareMarkChanges(fragment, before, transaction.steps, commentKeys);
  else if (transaction.steps.every(step => step instanceof SetBlockTypeStep))
    apply = prepareBlockTypes(fragment, before, transaction.doc, transaction.steps, commentKeys);
  else if (transaction.steps.length === 1 && first instanceof SetNodeAttrsStep
    && ['code_block', 'outline_image', 'outline_attachment', 'outline_video', 'outline_embed', 'outline_notice', 'task_item'].includes(modelAt(before, first.path).type.name)) {
    const original = modelAt(before, first.path);
    const target = nativeNode(fragment, before, first.path, original);
    const previous = writeOutlineNode(original).attrs;
    if (!(target instanceof Y.XmlElement) || target.nodeName !== writeOutlineNode(original).type)
      throw new TypeError('The native Outline node could not be found');
    const next = writeOutlineNode(modelAt(transaction.doc, first.path)).attrs;
    apply = () => {
      for (const [key, value] of Object.entries(next)) if (!same(previous[key], value)) target.setAttribute(key, value);
    };
  }
  else if (transaction.steps.length === 1 && first instanceof SplitNodeStep)
    apply = prepareSplit(fragment, before, transaction.doc, first, commentKeys);
  else if (transaction.steps.length === 1 && first instanceof JoinTextBlocksStep)
    apply = prepareJoin(fragment, before, first.path, modelAt(transaction.doc, first.path), commentKeys);
  else if (first instanceof RestructureChildrenStep
    && [...first.before, ...first.content].some(node => listNode(node) || ['outline_notice', 'outline_toggle'].includes(node.type.name))
    && transaction.steps.slice(1).every(step => {
      if (!(step instanceof SetNodeAttrsStep) || Object.keys(step.attrs).length !== 1) return false;
      const type = modelAt(transaction.doc, step.path).type.name;
      return type === 'task_list' && Object.hasOwn(step.attrs, 'outlineChecklistId')
        || type === 'outline_toggle' && Object.hasOwn(step.attrs, 'id');
    })) {
    if (transaction.steps.length === 1)
      apply = prepareBlockChildren(roomAt(fragment, first.parentPath), first.from, first.before, first.content, commentKeys);
    else {
      const { path, start, old, next } = changedSiblings(before, transaction.doc);
      apply = prepareBlockChildren(roomAt(fragment, path), start, old, next, commentKeys);
    }
  } else if (transaction.getMeta(OUTLINE_PASTE) === true || isOutlineInlineTyping(transaction)
    || (transaction.steps.some(step => step instanceof SplitNodeStep)
      && transaction.steps.every(step => step instanceof SplitNodeStep || step instanceof ReplaceTextStep
        || step instanceof ReplaceTextRangeStep || step instanceof ReplaceRangeStep)))
    apply = preparePaste(fragment, transaction, commentKeys);
  else if (transaction.steps.length === 2 && first instanceof ReplaceNodeStep && second instanceof ReplaceNodeStep
    && first.content.length === 1 && second.content.length === 0
    && same(second.path, [...first.path.slice(0, -1), first.path.at(-1) + 1]))
    apply = prepareJoin(fragment, before, first.path, first.content[0], commentKeys);
  else throw new TypeError('The Outline room writer cannot preserve this transaction');
  return origin => room.transact(apply, origin);
}

export function applyOutlineTransaction(room, transaction, origin) {
  const apply = prepareOutlineTransaction(room, transaction);
  if (!apply) return false;
  apply(origin);
  return true;
}
