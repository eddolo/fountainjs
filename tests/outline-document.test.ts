import { expect, it } from 'vitest';
import * as Y from 'yjs';
import { EditorState, Selection, Transaction, createEditor } from '../src';
// @ts-expect-error Standalone Outline adapter code is JavaScript.
import { outlineSchema, readOutlineDocument, writeOutlineDocument } from '../integrations/outline/document.js';
// @ts-expect-error Standalone Outline adapter code is JavaScript.
import { applyOutlineTextTransaction, readOutlineRoom } from '../integrations/outline/room.js';
import baseline from '../artifacts/outline-stock/83d0e808-51fd-469a-832b-3d284f0cd22b/report.json';

it('opens the captured stock document, applies a Fountain transaction, and writes the stock structure', () => {
  const saved = baseline.workflow.content;
  const document = readOutlineDocument(saved);
  expect(writeOutlineDocument(document)).toEqual(saved);
  const text = saved.content[1].content[0].text;
  const editor = createEditor({ schema: outlineSchema.spec, state: EditorState.create({
    schema: outlineSchema, doc: document, selection: Selection.cursor([1, 0], text.length),
  }) });
  try {
    const expected = structuredClone(saved);
    expected.content[1].content[0].text += ' Ready to publish.';
    expect(editor.dispatch(editor.createTransaction().replaceText([1, 0], text.length, text.length, ' Ready to publish.'))).toBe(true);
    expect(writeOutlineDocument(editor.state.doc)).toEqual(expected);
  } finally { editor.destroy(); }
});

it('reads an actual Outline Yjs room saved and reopened by stock', () => {
  const room = new Y.Doc();
  try {
    Y.applyUpdate(room, Buffer.from(baseline.nativeRoom.updateBase64, 'base64'));
    const document = readOutlineRoom(room);
    expect(writeOutlineDocument(document)).toEqual(baseline.savedAfterRestart);
  } finally { room.destroy(); }
});

it('writes a Fountain text transaction into the native room without replacing unchanged blocks', () => {
  const update = Buffer.from(baseline.nativeRoom.updateBase64, 'base64');
  const room = new Y.Doc();
  const peer = new Y.Doc();
  try {
    Y.applyUpdate(room, update);
    Y.applyUpdate(peer, update);
    const heading = room.getXmlFragment('default').get(0);
    const before = readOutlineRoom(room);
    const textLength = before.child(1).child(0).text!.length;
    const transaction = new Transaction(before, Selection.cursor([1, 0], textLength))
      .insertText([1, 0], textLength, ' Ready to publish.');
    expect(applyOutlineTextTransaction(room, transaction, 'fountain')).toBe(true);
    expect(room.getXmlFragment('default').get(0)).toBe(heading);
    Y.applyUpdate(peer, Y.encodeStateAsUpdate(room, Y.encodeStateVector(peer)));
    const actual = writeOutlineDocument(readOutlineRoom(peer));
    expect(actual).toEqual(writeOutlineDocument(transaction.doc));
    expect(() => applyOutlineTextTransaction(room, transaction, 'fountain')).toThrow(/changed before/);
    expect(writeOutlineDocument(readOutlineRoom(room))).toEqual(actual);
  } finally {
    room.destroy();
    peer.destroy();
  }
});

it('keeps numbered lists, supported marks, and empty paragraph caret positions through a round trip', () => {
  const source = { type: 'doc', content: [
    { type: 'ordered_list', attrs: { order: 4, listStyle: 'number' }, content: [
      { type: 'list_item', content: [{ type: 'paragraph', content: [
        { type: 'text', text: 'Handoff', marks: [{ type: 'strong' }] },
        { type: 'br' },
        { type: 'text', text: 'Details', marks: [{ type: 'link', attrs: { href: '/doc/details', title: null } }] },
        { type: 'text', text: ' command', marks: [{ type: 'code_inline' }] },
      ] }] },
    ] },
    { type: 'hr', attrs: { markup: '---' } },
    { type: 'paragraph' },
  ] };
  const document = readOutlineDocument(source);
  expect(document.child(2).child(0).text).toBe('');
  expect(writeOutlineDocument(document)).toEqual(source);
});

it('refuses to convert structures and metadata it cannot preserve', () => {
  expect(() => readOutlineDocument({ type: 'doc', content: [
    { type: 'heading', attrs: { level: 2, collapsed: true } },
  ] })).toThrow(/doc\.content\[0\]\.attrs.*collapsed/);
  expect(() => readOutlineDocument({ type: 'doc', content: [
    { type: 'paragraph', content: [{ type: 'text', text: 'Reviewed', marks: [{ type: 'comment', attrs: { id: '1' } }] }] },
  ] })).toThrow(/doc\.content\[0\]\.content\[0\]\.marks\[0\].*comment/);
  const aligned = outlineSchema.node('doc', {}, [outlineSchema.node('paragraph', { align: 'right' })]);
  expect(() => writeOutlineDocument(aligned)).toThrow(/doc\.content\[0\].*align/);
});
