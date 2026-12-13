// Run against a local library build. This diagnostic never connects to a provider.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as Y from 'yjs';
import { sparseExperiment } from './sparse-paragraph-experiment.mjs';
const core = await import(pathToFileURL(resolve(process.argv[2] ?? 'dist', 'index.js')).href);
const experiment = sparseExperiment(core, Y);
const block = (text) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const open = (document, seed) => {
  const kit = core.composeExtensions([
    ...core.StarterKit.extensions.filter((e) => e.name !== 'history'),
    experiment.createYjsCollaborationExtension({ document }),
  ]);
  const editor = core.createEditor({
    schema: kit.schema,
    plugins: kit.plugins,
    ...(seed ? { content: { type: 'doc', content: ['A', 'B', 'C'].map(block) } } : {}),
  });
  assert.equal(core.getCollaborationState(editor).status, 'connected');
  return editor;
};
const send = (a, b) => Y.applyUpdate(b, Y.encodeStateAsUpdate(a, Y.encodeStateVector(b)));
const insert = (editor, i, ...strings) =>
  editor.dispatch(
    editor.createTransaction().replace(
      i,
      i,
      strings.map((text) => editor.state.schema.nodeFromJSON(block(text)))
    )
  );
const remove = (editor, i) => editor.dispatch(editor.createTransaction().replace(i, i + 1, []));
const type = (editor, i) => editor.dispatch(editor.createTransaction().insertText([i, 0], 1, '!'));
const undo = (editor) => assert.ok(core.undoCollaboration(editor));
const redo = (editor) => assert.ok(core.redoCollaboration(editor));
const content = (editor) => editor.state.doc.content.map((n) => n.textContent);
function pair(reverse, run) {
  const a = new Y.Doc(),
    b = new Y.Doc();
  a.clientID = 101;
  b.clientID = 202;
  const left = open(a, true);
  send(a, b);
  const right = open(b, false);
  const sync = (expected) => {
    if (reverse) {
      send(b, a);
      send(a, b);
    } else {
      send(a, b);
      send(b, a);
    }
    assert.deepEqual(left.getJSON(), right.getJSON());
    for (const editor of [left, right]) assert.equal(core.getCollaborationState(editor).status, 'connected');
    if (expected) assert.deepEqual(content(left), expected);
    const copy = new Y.Doc();
    try {
      send(a, copy);
      const reopened = open(copy, false);
      try {
        assert.deepEqual(reopened.getJSON(), left.getJSON());
      } finally {
        reopened.destroy();
      }
    } finally {
      copy.destroy();
    }
    return content(left);
  };
  try {
    run(left, right, sync);
  } finally {
    left.destroy();
    right.destroy();
    a.destroy();
    b.destroy();
  }
}
for (const reverse of [false, true]) {
  pair(reverse, (left, right, sync) => {
    remove(left, 0);
    remove(left, 0);
    remove(right, 2);
    sync(['']);
    left.dispatch(left.createTransaction().insertText([0, 0], 0, 'New'));
    sync(['New']);
    undo(right);
    sync(['C', 'New']);
    undo(left);
    sync(['C']);
    redo(left);
    sync(['C', 'New']);
  });
  pair(reverse, (left, right, sync) => {
    assert.ok(core.moveBlock(left, 0, 2));
    sync(['B', 'C', 'A']);
    insert(left, 3, 'D');
    sync(['B', 'C', 'A', 'D']);
    undo(left);
    sync(['B', 'C', 'A']);
    redo(left);
    sync(['B', 'C', 'A', 'D']);
  });

  pair(reverse, (left, right, sync) => {
    remove(left, 1);
    type(right, 1);
    sync(['A', 'C']);
    undo(left);
    sync(['A', 'B!', 'C']);
    redo(left);
    sync(['A', 'C']);
    undo(left);
    sync(['A', 'B!', 'C']);
    undo(right);
    sync(['A', 'B', 'C']);
  });
  pair(reverse, (left, right, sync) => {
    insert(left, 1, 'D', 'E');
    sync(['A', 'D', 'E', 'B', 'C']);
    type(right, 1);
    undo(left);
    sync(['A', 'B', 'C']);
    redo(left);
    sync(['A', 'D!', 'E', 'B', 'C']);
    undo(left);
    sync(['A', 'B', 'C']);
    redo(left);
    sync(['A', 'D!', 'E', 'B', 'C']);
    undo(right);
    sync(['A', 'D', 'E', 'B', 'C']);
  });
  pair(reverse, (left, right, sync) => {
    remove(left, 1);
    remove(right, 1);
    sync(['A', 'C']);
    undo(left);
    sync(['A', 'C']);
    undo(right);
    sync(['A', 'B', 'C']);
  });
  pair(reverse, (left, right, sync) => {
    insert(left, 1, 'D');
    insert(right, 1, 'E');
    const both = sync();
    assert.deepEqual(both.slice(1, 3).sort(), ['D', 'E']);
    undo(right);
    sync(['A', 'D', 'B', 'C']);
    redo(right);
    sync(both);
  });
  pair(reverse, (left, right, sync) => {
    remove(left, 1);
    assert.ok(core.moveBlock(right, 2, 1));
    sync(['A', 'C']);
    undo(left);
    sync(['A', 'C', 'B']);
  });
}
console.log(
  'Passed concurrent insertion, deletion, typing, move, undo, redo and reopen checks in both sync orders.'
);
