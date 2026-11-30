import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as Y from 'yjs';

const [previousDist, currentDist] = process.argv.slice(2);
assert.ok(previousDist && currentDist, 'Supply the previous and current package build directories.');
async function build(name) {
  const load = file => import(pathToFileURL(resolve(name, file)).href);
  return { core: await load('index.js'), yjs: await load('yjs.js'), room: await load('yjs-retained.js') };
}
const previous = await build(previousDist);
const current = await build(currentDist);
const content = { type: 'doc', content: ['First', 'Second', 'Third'].map(text => ({
  type: 'paragraph', content: [{ type: 'text', text }],
})) };
function open(api, document, name, content) {
  const { schema, plugins } = api.core.composeExtensions([
    ...api.core.StarterKit.extensions.filter(extension => extension.name !== 'history'),
    api.yjs.createYjsCollaborationExtension({ document, captureTimeout: 0, user: { id: name, name, color: '#5566aa' } }),
  ]);
  const editor = api.core.createEditor({ schema, plugins, ...(content ? { content } : {}) });
  assert.equal(api.core.getCollaborationState(editor).status, 'connected');
  return editor;
}
function assertPair(left, right, expected) {
  assert.deepEqual(left.getJSON(), right.getJSON());
  assert.deepEqual(left.state.doc.content.map(node => node.textContent), expected);
}
for (const [label, sender, receiver] of [['old-to-new', previous, current], ['new-to-old', current, previous]]) {
  const leftDoc = new Y.Doc(), rightDoc = new Y.Doc();
  let left, right, restored, reopened;
  const exchange = () => {
    const leftDelta = Y.encodeStateAsUpdate(leftDoc, Y.encodeStateVector(rightDoc));
    const rightDelta = Y.encodeStateAsUpdate(rightDoc, Y.encodeStateVector(leftDoc));
    Y.applyUpdate(rightDoc, leftDelta);
    Y.applyUpdate(leftDoc, rightDelta);
    assert.deepEqual(Y.encodeStateVector(leftDoc), Y.encodeStateVector(rightDoc));
  };
  try {
    left = open(sender, leftDoc, 'Writer', content);
    Y.applyUpdate(rightDoc, Y.encodeStateAsUpdate(leftDoc));
    right = open(receiver, rightDoc, 'Peer');
    assertPair(left, right, ['First', 'Second', 'Third']);
    assert.equal(sender.core.moveNode(left, { fromPath: [1], toParentPath: [], toIndex: 0 }), true);
    assert.equal(right.dispatch(right.createTransaction().insertText([1, 0], 6, ' remote')), true);
    exchange();
    assertPair(left, right, ['Second remote', 'First', 'Third']);
    assert.equal(sender.core.undoCollaboration(left), true);
    exchange();
    assertPair(left, right, ['First', 'Second remote', 'Third']);
    assert.equal(sender.core.redoCollaboration(left), true);
    exchange();
    assertPair(left, right, ['Second remote', 'First', 'Third']);

    left.dispatch(left.createTransaction().setSelection(sender.core.Selection.cursor([0, 0], 6)));
    assert.equal(sender.core.splitBlock(left), true);
    exchange();
    assertPair(left, right, ['Second', ' remote', 'First', 'Third']);

    const checkpoint = await sender.room.captureRetainedCheckpoint(leftDoc, left.state.schema, 'mixed-placement-replay-1');
    restored = await receiver.room.restoreRetainedCheckpoint(checkpoint, right.state.schema, 'mixed-placement-replay-1');
    assert.deepEqual(Y.encodeStateVector(restored.document), Y.encodeStateVector(leftDoc));
    assert.deepEqual(restored.baseDocument.toJSON(), left.getJSON());
    reopened = open(receiver, restored.document, 'Reopened');
    assert.equal(reopened.dispatch(reopened.createTransaction().insertText([3, 0], 5, ' reopened')), true);
    assert.deepEqual(reopened.state.doc.content.map(node => node.textContent), ['Second', ' remote', 'First', 'Third reopened']);
    console.log(label, 'concurrent move and edit, author undo and redo, split, exact cross-build checkpoint reopening and continued editing passed');
  } finally {
    reopened?.destroy();
    restored?.document.destroy();
    right?.destroy();
    left?.destroy();
    rightDoc.destroy();
    leftDoc.destroy();
  }
}
