// @vitest-environment node
import { expect, test } from 'vitest';
import * as Y from 'yjs';
import { CoreExtension, EditorState, Schema, Selection, composeExtensions, createEditor, getCollaborationState, redoCollaboration,
  splitBlock, toggleMark, undoCollaboration, type NodeJSON }
  from '../src';
import { createTemplateSlotProtection, createTemplateSlotValidator, TemplateFieldExtension } from '../src/template-fields';
import { createYjsCollaborationExtension } from '../src/yjs';

const slot = (key: string): NodeJSON => ({ type: 'template_slot', attrs: { key, binding: 'notes' }, content: [
  { type: 'paragraph', attrs: { nodeId: key + '-body' }, content: [{ type: 'text', text: 'Base' }] },
] });
const content: NodeJSON = { type: 'doc', content: [slot('first'), slot('second')] };

function peers(reverse: boolean, initial = content) {
  const documents = [new Y.Doc(), new Y.Doc()];
  const editors = documents.map((document, index) => {
    if (index) Y.applyUpdate(document, Y.encodeStateAsUpdate(documents[0]), 'seed');
    const kit = composeExtensions([CoreExtension, TemplateFieldExtension, createYjsCollaborationExtension({
      document, captureTimeout: 0, user: { id: String(index), name: String(index), color: '#7048e8' },
    })]);
    const schema = new Schema(kit.schema);
    const issued = schema.nodeFromJSON(initial);
    return createEditor({ schema: kit.schema, state: EditorState.create({ schema, doc: issued,
      plugins: [...kit.plugins, createTemplateSlotProtection(issued)],
    }) });
  });
  return {
    editors,
    exchange() {
      const [first, second] = documents.map((document) => Y.encodeStateAsUpdate(document));
      if (reverse) {
        Y.applyUpdate(documents[1], first, 'peer');
        Y.applyUpdate(documents[0], second, 'peer');
      } else {
        Y.applyUpdate(documents[0], second, 'peer');
        Y.applyUpdate(documents[1], first, 'peer');
      }
    },
    destroy() {
      editors.forEach((editor) => editor.destroy());
      documents.forEach((document) => document.destroy());
    },
  };
}

test.each([false, true])('keeps both concurrent same-position insertions across repeated slots and each author’s undo (reverse %s)', (reverse) => {
  const room = peers(reverse);
  try {
    const [first, second] = room.editors;
    expect(first.dispatch(first.createTransaction().insertText([0, 0, 0], 4, ' A'))).toBe(true);
    expect(second.dispatch(second.createTransaction().insertText([1, 0, 0], 4, ' B'))).toBe(true);
    room.exchange();
    for (const editor of room.editors) {
      expect(getCollaborationState(editor)?.status, getCollaborationState(editor)?.error?.message).toBe('connected');
      const [left, right] = editor.state.doc.content;
      expect(left.textContent).toBe(right.textContent);
      expect(left.textContent).toContain(' A');
      expect(left.textContent).toContain(' B');
      expect(createTemplateSlotValidator(editor.state.schema.nodeFromJSON(content))(editor.state.doc)).toBe(true);
    }
    expect(first.getJSON()).toEqual(second.getJSON());
    expect(undoCollaboration(first)).toBe(true);
    room.exchange();
    expect(first.getJSON()).toEqual(second.getJSON());
    expect(first.state.doc.content.map((node) => node.textContent)).toEqual(['Base B', 'Base B']);
    expect(redoCollaboration(first)).toBe(true);
    room.exchange();
    expect(first.getJSON()).toEqual(second.getJSON());
    expect(first.state.doc.content.every((node) => node.textContent.includes(' A') && node.textContent.includes(' B'))).toBe(true);
  } finally { room.destroy(); }
});

test.each([false, true])('keeps a concurrent split and typing in both repeated slot bodies (reverse %s)', (reverse) => {
  const room = peers(reverse);
  try {
    const [first, second] = room.editors;
    first.dispatch(first.createTransaction().setSelection(Selection.cursor([0, 0, 0], 2)));
    expect(splitBlock(first)).toBe(true);
    expect(second.dispatch(second.createTransaction().insertText([1, 0, 0], 4, ' B'))).toBe(true);
    room.exchange();
    for (const editor of room.editors) {
      expect(getCollaborationState(editor)?.status, getCollaborationState(editor)?.error?.message).toBe('connected');
      expect(editor.state.doc.content.map((node) => node.content.map((block) => block.textContent)))
        .toEqual([['Ba', 'se B'], ['Ba', 'se B']]);
    }
    expect(first.getJSON()).toEqual(second.getJSON());
    expect(undoCollaboration(first)).toBe(true);
    room.exchange();
    expect(first.getJSON()).toEqual(second.getJSON());
    expect(first.state.doc.content.map((node) => node.textContent)).toEqual(['Base B', 'Base B']);
  } finally { room.destroy(); }
});

test.each([false, true])('keeps independent concurrent split boundaries in both slot copies (reverse %s)', (reverse) => {
  const room = peers(reverse);
  try {
    const [first, second] = room.editors;
    first.dispatch(first.createTransaction().setSelection(Selection.cursor([0, 0, 0], 1)));
    second.dispatch(second.createTransaction().setSelection(Selection.cursor([1, 0, 0], 3)));
    expect(splitBlock(first)).toBe(true);
    expect(splitBlock(second)).toBe(true);
    room.exchange();
    expect(first.getJSON()).toEqual(second.getJSON());
    expect(first.state.doc.content.map((node) => node.content.map((block) => block.textContent)))
      .toEqual([['B', 'as', 'e'], ['B', 'as', 'e']]);
    expect(undoCollaboration(first)).toBe(true);
    room.exchange();
    expect(first.getJSON()).toEqual(second.getJSON());
    expect(first.state.doc.content.map((node) => node.content.map((block) => block.textContent)))
      .toEqual([['Bas', 'e'], ['Bas', 'e']]);
  } finally { room.destroy(); }
});

test('preserves the actual offset of an insertion within identical characters', () => {
  const initial: NodeJSON = { type: 'doc', content: content.content!.map((entry) => ({
    ...entry, content: [{ ...entry.content![0], content: [{ type: 'text', text: 'aaaa' }] }],
  })) };
  const room = peers(false, initial);
  try {
    const [first, second] = room.editors;
    expect(first.dispatch(first.createTransaction().insertText([0, 0, 0], 1, 'a'))).toBe(true);
    expect(second.dispatch(second.createTransaction().insertText([1, 0, 0], 3, '!'))).toBe(true);
    room.exchange();
    expect(first.getJSON()).toEqual(second.getJSON());
    expect(first.state.doc.content.map((node) => node.textContent)).toEqual(['aaaa!a', 'aaaa!a']);
    expect(undoCollaboration(first)).toBe(true);
    room.exchange();
    expect(first.getJSON()).toEqual(second.getJSON());
    expect(first.state.doc.content.map((node) => node.textContent)).toEqual(['aaa!a', 'aaa!a']);
  } finally { room.destroy(); }
});

test.each([false, true])('preserves scoped formatting while a peer types in a different occurrence (reverse %s)', (reverse) => {
  const room = peers(reverse);
  try {
    const [first, second] = room.editors;
    first.dispatch(first.createTransaction().setSelection(new Selection([0, 0, 0], 0, 2)));
    expect(toggleMark(first, 'strong')).toBe(true);
    expect(second.dispatch(second.createTransaction().insertText([1, 0, 0], 4, ' B'))).toBe(true);
    room.exchange();
    expect(first.getJSON()).toEqual(second.getJSON());
    for (const body of first.state.doc.content) {
      expect(body.textContent).toBe('Base B');
      expect(body.child(0).child(0).marks[0]?.type.name).toBe('strong');
      expect(body.child(0).child(0).text).toBe('Ba');
    }
    expect(undoCollaboration(first)).toBe(true);
    room.exchange();
    expect(first.getJSON()).toEqual(second.getJSON());
    for (const body of first.state.doc.content) {
      expect(body.textContent).toBe('Base B');
      expect(body.child(0).content.every((node) => !node.marks.length)).toBe(true);
    }
  } finally { room.destroy(); }
});

test('preserves the marked empty run created when splitting at the end of a formatted run', () => {
  const room = peers(false);
  try {
    const [first, second] = room.editors;
    first.dispatch(first.createTransaction().setSelection(new Selection([0, 0, 0], 0, 2)));
    expect(toggleMark(first, 'strong')).toBe(true);
    first.dispatch(first.createTransaction().setSelection(Selection.cursor([0, 0, 0], 2)));
    expect(splitBlock(first)).toBe(true);
    expect(getCollaborationState(first)?.status, getCollaborationState(first)?.error?.message).toBe('connected');
    room.exchange();
    expect(first.getJSON()).toEqual(second.getJSON());
    for (const body of first.state.doc.content) {
      expect(body.child(1).child(0).toJSON()).toEqual({ type: 'text', text: '', marks: [{ type: 'strong' }] });
      expect(body.child(1).child(1).text).toBe('se');
    }
  } finally { room.destroy(); }
});
