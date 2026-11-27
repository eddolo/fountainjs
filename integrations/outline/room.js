import * as Y from 'yjs';
import { ReplaceTextStep } from '../../src/core';
import { readOutlineDocument, writeOutlineDocument } from './document';

function readChild(child, path) {
  if (child instanceof Y.XmlElement) {
    // Stock stores optional attribute defaults in Yjs, even when they are
    // absent from its JSON. Defined values still go through the strict reader.
    const attrs = Object.fromEntries(Object.entries(child.getAttributes()).filter(([, value]) => value !== undefined));
    const content = child.toArray().flatMap((part, index) => readChild(part, path + '[' + index + ']'));
    return [{ type: child.nodeName, ...(Object.keys(attrs).length && { attrs }), ...(content.length && { content }) }];
  }
  if (child instanceof Y.XmlText) {
    return child.toDelta().map(({ insert, attributes }, index) => {
      if (typeof insert !== 'string' || !insert.length)
        throw new TypeError(path + '[' + index + '] is not a text run in an Outline room');
      const marks = Object.entries(attributes ?? {}).map(([type, attrs]) => ({ type, attrs }));
      return { type: 'text', text: insert, ...(marks.length && { marks }) };
    });
  }
  throw new TypeError(path + ' is not an Outline XML element or text run');
}

export function readOutlineRoom(room) {
  const content = room.getXmlFragment('default').toArray().flatMap((child, index) => readChild(child, 'default[' + index + ']'));
  return readOutlineDocument({ type: 'doc', content });
}

function locateRun(block, leafIndex) {
  let i = 0;
  for (const child of block.toArray()) {
    if (!(child instanceof Y.XmlText)) {
      i++;
      continue;
    }
    let offset = 0;
    for (const { insert, attributes } of child.toDelta()) {
      if (i++ === leafIndex) return { text: child, offset, marks: attributes ?? {} };
      offset += insert.length;
    }
  }
}

export function prepareOutlineTextTransaction(room, transaction) {
  if (!transaction.docChanged) return;
  const [step] = transaction.steps;
  if (transaction.steps.length !== 1 || !(step instanceof ReplaceTextStep))
    throw new TypeError('This Outline room writer requires a single text replacement');
  if (!readOutlineRoom(room).eq(transaction.originalDoc))
    throw new Error('The Outline room changed before the text edit');
  writeOutlineDocument(transaction.doc);

  const fragment = room.getXmlFragment('default');
  const block = step.path.slice(0, -1).reduce((parent, index) => parent?.get(index), fragment);
  if (!(block instanceof Y.XmlElement)) throw new Error('The Outline text block is missing');
  const leafIndex = step.path.at(-1);
  const run = locateRun(block, leafIndex);
  if (!run && (leafIndex !== 0 || step.from !== 0 || step.to !== 0 || block.toArray().some(child =>
    !(child instanceof Y.XmlText) || child.length !== 0))) throw new Error('The Outline text run is missing');

  return origin => room.transact(() => {
    if (!run) {
      const text = block.get(0) ?? new Y.XmlText();
      if (!text.doc) block.insert(0, [text]);
      text.insert(0, step.text);
      return;
    }
    const index = run.offset + step.from;
    if (step.to > step.from) run.text.delete(index, step.to - step.from);
    if (step.text) run.text.insert(index, step.text, run.marks);
  }, origin);
}

export function applyOutlineTextTransaction(room, transaction, origin) {
  const apply = prepareOutlineTextTransaction(room, transaction);
  if (!apply) return false;
  apply(origin);
  return true;
}
