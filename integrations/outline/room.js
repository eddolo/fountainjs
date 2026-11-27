import * as Y from 'yjs';
import { ReplaceNodeStep, ReplaceTextStep } from '../../src/core';
import { SplitNodeStep } from '../../src/core/transaction/split-node-step';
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

function inlineOffset(block, index, offset) {
  return block.content.slice(0, index).reduce((position, child) => position + (child.isText ? child.text.length : 1), offset);
}

// A single native XmlText can contain several Fountain leaves, and adjacent
// equally marked Fountain leaves can share one native run after a join.
function locateInline(block, offset, preferFollowingText = false) {
  const children = block.toArray();
  for (const [index, child] of children.entries()) {
    if (child instanceof Y.XmlText) {
      if (offset < child.length || (offset === child.length && !preferFollowingText))
        return { index, text: child, offset };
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

function prepareText(fragment, before, step, commentKeys) {
  const path = step.path.slice(0, -1);
  const block = roomAt(fragment, path);
  if (!(block instanceof Y.XmlElement)) throw new Error('The Outline text block is missing');
  const model = modelAt(before, path);
  const leafIndex = step.path.at(-1);
  const removed = step.to - step.from;
  const at = locateInline(block, inlineOffset(model, leafIndex, step.from), removed > 0);
  const attributes = step.text ? markAttributes(writeOutlineNode(model.child(leafIndex)), commentKeys) : undefined;
  if (removed && (!at.text || at.offset + removed > at.text.length))
    throw new Error('The Outline text replacement crosses native text nodes');
  return () => {
    if (removed) at.text.delete(at.offset, removed);
    if (!step.text) return;
    const text = at.text ?? new Y.XmlText();
    if (!at.text) block.insert(at.index, [text]);
    text.insert(at.offset, step.text, attributes);
  };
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
  const right = writeOutlineNode(next);
  assertInlineTransfer(right);
  const content = encodeInline(right, commentKeys);
  return () => {
    const node = new Y.XmlElement(right.type);
    for (const [key, value] of Object.entries(right.attrs ?? {})) node.setAttribute(key, value);
    parent.insert(index + 1, [node]);
    appendInline(node, content);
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
  let apply;
  if (transaction.steps.length === 1 && first instanceof ReplaceTextStep)
    apply = prepareText(fragment, before, first, commentKeys);
  else if (transaction.steps.length === 1 && first instanceof SplitNodeStep)
    apply = prepareSplit(fragment, before, transaction.doc, first, commentKeys);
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
