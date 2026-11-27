import * as Y from 'yjs';
import { ReplaceNodeStep, ReplaceRangeStep, ReplaceTextRangeStep, ReplaceTextStep, resolveDocumentPoint } from '../../src/core';
import { SplitNodeStep } from '../../src/core/transaction/split-node-step';
import { hasSharedBlockLineage } from '../../src/core/schema/block-lineage';
import { readOutlineDocument, writeOutlineDocument, writeOutlineNode } from './document';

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
const textBlock = node => node.type.name === 'paragraph' || node.type.name === 'heading';
export const OUTLINE_BLOCK_PASTE = 'outline:blockPaste';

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

function appendInline(block, content) {
  let text = block.get(block.length - 1);
  for (const child of content) {
    if (child.type === 'text') {
      if (!(text instanceof Y.XmlText)) {
        text = new Y.XmlText();
        block.push([text]);
      }
      text.insert(text.length, child.text, child.attributes);
    } else {
      block.push([new Y.XmlElement(child.type)]);
      text = undefined;
    }
  }
}

function prepareInlineReplacement(block, from, to, text, attributes) {
  const at = locateInline(block, from);
  const deletions = [];
  let position = 0;
  for (const [index, child] of block.toArray().entries()) {
    const length = child instanceof Y.XmlText ? child.length : 1;
    const start = Math.max(from - position, 0);
    const end = Math.min(to - position, length);
    if (end > start) {
      deletions.push(child instanceof Y.XmlText
        ? () => child.delete(start, end - start)
        : () => block.delete(index, 1));
    }
    position += length;
    if (position >= to) break;
  }
  if (position < to) throw new RangeError('The Outline inline range is missing');
  deletions.reverse();
  return () => {
    for (const remove of deletions) remove();
    if (!text) return;
    const target = at.text ?? new Y.XmlText();
    if (!at.text) block.insert(at.index, [target]);
    target.insert(at.offset, text, attributes);
  };
}

function prepareTextRange(fragment, before, step, commentKeys) {
  const firstPath = step.startPath.slice(0, -1);
  const lastPath = step.endPath.slice(0, -1);
  const left = modelAt(before, firstPath);
  const right = modelAt(before, lastPath);
  if (!textBlock(left) || !textBlock(right)) throw new TypeError('An Outline text range requires text blocks');
  const target = roomAt(fragment, firstPath);
  const firstLeaf = step.startPath.at(-1), lastLeaf = step.endPath.at(-1);
  const from = inlineOffset(left, firstLeaf, step.from);
  const attributes = step.text ? markAttributes(writeOutlineNode(left.child(firstLeaf)), commentKeys) : undefined;
  if (same(firstPath, lastPath)) {
    return prepareInlineReplacement(target, from, inlineOffset(left, lastLeaf, step.to), step.text, attributes);
  }

  const parentPath = firstPath.slice(0, -1);
  if (!same(parentPath, lastPath.slice(0, -1))) throw new TypeError('An Outline text range cannot cross different block parents yet');
  const first = firstPath.at(-1), last = lastPath.at(-1);
  const finalLeaf = right.child(lastLeaf);
  const suffix = writeOutlineNode(right.copy([
    finalLeaf.withText(finalLeaf.text.slice(step.to)), ...right.content.slice(lastLeaf + 1),
  ]));
  assertInlineTransfer(suffix);
  const content = encodeInline(suffix, commentKeys);
  const replace = prepareInlineReplacement(target, from, inlineOffset(left, left.childCount, 0), step.text, attributes);
  const parent = roomAt(fragment, parentPath);
  return () => {
    replace();
    appendInline(target, content);
    parent.delete(first + 1, last - first);
  };
}

function asTextRange(step, document) {
  if (step instanceof ReplaceTextRangeStep) return step;
  if (step instanceof ReplaceTextStep)
    return new ReplaceTextRangeStep(step.path, step.from, step.path, step.to, step.text);
  if (step instanceof ReplaceRangeStep) {
    const start = resolveDocumentPoint(document, step.from, 1);
    const end = step.from === step.to ? start : resolveDocumentPoint(document, step.to, -1);
    if (start.kind === 'text' && end.kind === 'text')
      return new ReplaceTextRangeStep(start.path, start.offset, end.path, end.offset, step.text);
  }
}

function assertInlineTransfer(value) {
  if (value.marks || value.content?.some(child => child.type !== 'text'
    && (child.type !== 'br' || child.marks || child.attrs || child.content)))
    throw new TypeError('The Outline block contains inline content this structural edit cannot preserve');
}

function prepareSplit(fragment, before, after, step, commentKeys) {
  const parentPath = step.path.slice(0, -1);
  const index = step.path.at(-1);
  const block = modelAt(before, step.path);
  const next = modelAt(after, [...parentPath, index + 1]);
  if (step.splitPath.length !== 1 || !textBlock(block) || !textBlock(next))
    throw new TypeError('Only Outline text blocks can be split');
  const parent = roomAt(fragment, parentPath);
  const left = parent.get(index);
  const at = locateInline(left, inlineOffset(block, step.splitPath[0], step.offset));
  const insert = prepareBlockInsertion(writeOutlineNode(next), commentKeys);
  return () => {
    insert(parent, index + 1);
    if (at.text && at.offset < at.text.length) at.text.delete(at.offset, at.text.length - at.offset);
    const firstRemoved = at.index + (at.text ? 1 : 0);
    if (firstRemoved < left.length) left.delete(firstRemoved, left.length - firstRemoved);
  };
}

function prepareJoin(fragment, before, first, second, commentKeys) {
  const parentPath = first.path.slice(0, -1);
  const index = first.path.at(-1);
  if (!same(second.path, [...parentPath, index + 1]) || first.content.length !== 1 || second.content.length !== 0)
    throw new TypeError('Only adjacent Outline text blocks can be joined');
  const left = modelAt(before, first.path);
  const right = modelAt(before, second.path);
  if (!textBlock(left) || !textBlock(right)
    || !same(writeOutlineNode(first.content[0]), writeOutlineNode(left.copy([...left.content, ...right.content]))))
    throw new TypeError('The Outline join must preserve both blocks’ inline content');
  const added = writeOutlineNode(right);
  assertInlineTransfer(added);
  const content = encodeInline(added, commentKeys);
  const parent = roomAt(fragment, parentPath);
  const target = parent.get(index);
  return () => {
    appendInline(target, content);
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

function prepareBlockInsertion(value, commentKeys) {
  if (value.type === 'text' || value.type === 'br')
    throw new TypeError('Outline block insertion reached inline content outside a text block');
  const contents = value.type === 'paragraph' || value.type === 'heading' ? encodeInline(value, commentKeys) : null;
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

function prepareBlockPaste(fragment, transaction, commentKeys) {
  const { path, start, end, old, next } = changedSiblings(transaction.originalDoc, transaction.doc);
  if (next.length < 2) throw new TypeError('The Outline paste does not insert multiple blocks');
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
    const content = encodeInline({ content: sliceInline(newValue.content, offset) }, commentKeys);
    const target = parent.get(start);
    const trim = prepareInlineReplacement(target, offset, inlineOffset(first, first.childCount, 0), '', undefined);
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
  const range = transaction.steps.length === 1 && asTextRange(first, before);
  let apply;
  if (range)
    apply = prepareTextRange(fragment, before, range, commentKeys);
  else if (transaction.steps.length === 1 && first instanceof SplitNodeStep)
    apply = prepareSplit(fragment, before, transaction.doc, first, commentKeys);
  else if (transaction.getMeta(OUTLINE_BLOCK_PASTE) === true
    || (transaction.steps.some(step => step instanceof SplitNodeStep)
      && transaction.steps.every(step => step instanceof SplitNodeStep || step instanceof ReplaceTextStep
        || step instanceof ReplaceTextRangeStep || step instanceof ReplaceRangeStep)))
    apply = prepareBlockPaste(fragment, transaction, commentKeys);
  else if (transaction.steps.length === 2 && first instanceof ReplaceNodeStep && second instanceof ReplaceNodeStep)
    apply = prepareJoin(fragment, before, first, second, commentKeys);
  else throw new TypeError('The Outline room writer cannot preserve this transaction');
  return origin => room.transact(apply, origin);
}

export function applyOutlineTransaction(room, transaction, origin) {
  const apply = prepareOutlineTransaction(room, transaction);
  if (!apply) return false;
  apply(origin);
  return true;
}
