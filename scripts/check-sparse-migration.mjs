// Offline synthetic model transfer only. No provider, user files or live room.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as Y from 'yjs';
import { sparseExperiment } from './sparse-paragraph-experiment.mjs';
const load = (name) => import(pathToFileURL(resolve(process.argv[2] ?? 'dist', name + '.js')).href);
const core = await load('index');
const retained = await load('yjs');
const sparse = sparseExperiment(core, Y);
const resources = [];
function connected(editor) {
  const state = core.getCollaborationState(editor);
  assert.equal(state.status, 'connected', state.error?.message);
  return editor.getJSON();
}
function open(adapter, { content, bytes, expectedIdentity } = {}) {
  const document = new Y.Doc();
  resources.push(document);
  if (bytes) Y.applyUpdate(document, bytes);
  const id = 'author-' + resources.length;
  const kit = core.composeExtensions([
    ...core.StarterKit.extensions.filter((e) => e.name !== 'history'),
    adapter.createYjsCollaborationExtension({
      document, expectedIdentity,
      user: { id, name: id, color: '#345678' },
      captureTimeout: 0,
    }),
  ]);
  const editor = core.createEditor({ schema: kit.schema, plugins: kit.plugins, ...(content && { content }) });
  resources.push(editor);
  connected(editor);
  return { editor, document };
}
const save = (room) => Y.encodeStateAsUpdate(room.document);
function transfer(adapter, content) {
  const seeded = open(adapter, { content });
  assert.deepEqual(connected(seeded.editor), content);
  const bytes = save(seeded);
  const copy = open(adapter, { bytes });
  assert.deepEqual(connected(copy.editor), content);
  return copy;
}
function type(room, index, value) {
  const e = room.editor;
  e.dispatch(e.createTransaction().insertText([index, 0], 1, value));
  const result = connected(e);
  assert.equal(e.state.doc.child(index).textContent[1], value);
  return result;
}
const para = (nodeId, text) => ({ type: 'paragraph', attrs: { nodeId }, content: [{ type: 'text', text }] });
const source = {
  type: 'doc',
  attrs: { audit: { revision: 7, authors: ['A', 'B'] } },
  content: [
    para('intro', 'Opening'),
    {
      type: 'heading',
      attrs: { nodeId: 'title', level: 2, align: 'center' },
      content: [{ type: 'text', text: 'Results', marks: [{ type: 'strong' }] }],
    },
    {
      type: 'blockquote',
      attrs: { nodeId: 'quote' },
      content: [
        {
          ...para('citation', 'Reference'),
          content: [
            {
              type: 'text',
              text: 'Reference',
              marks: [{ type: 'link', attrs: { href: 'https://example.org/' } }],
            },
            {
              type: 'inline_image',
              attrs: { src: '/icon.png', alt: 'Dataset', nodeId: 'icon', width: '1em' },
              marks: [{ type: 'link', attrs: { href: 'https://example.org/data' } }],
            },
            { type: 'text', text: ' appendix' },
          ],
        },
      ],
    },
    { type: 'bullet_list', content: [{ type: 'list_item', content: [para('item', 'Task')] }] },
    {
      type: 'table',
      content: [{ type: 'table_row', content: [{ type: 'table_cell', content: [para('cell', 'Value')] }] }],
    },
    {
      type: 'image_super',
      attrs: { nodeId: 'fig', src: '/figure.png', alt: 'Figure', caption: 'Chart', align: 'center', width: '50%' },
    },
    {
      type: 'image_super',
      attrs: { src: '/plot.png', alt: 'Plot' },
      content: [{ type: 'text', text: 'Results', marks: [{ type: 'strong' }] }],
    },
    para('end', 'Closing'),
  ],
};
// Synthetic single-writer relay. Validate on an expendable copy before
// allowing an update into the destination. A delta can omit the seed,
// so compare the sender's bound room as well as the merged snapshot.
function sync(from, to) {
  const identity = to.document.getArray('experiment:gate').get(0);
  const sender = from.document.getArray('experiment:gate');
  if (!identity || sender.length !== 1 || sender.get(0) !== identity)
    throw Error('Refusing update from another room');
  const delta = Y.encodeStateAsUpdate(from.document, Y.encodeStateVector(to.document));
  const candidate = new Y.Doc();
  const resourceStart = resources.length;
  try {
    Y.applyUpdate(candidate, save(to));
    Y.applyUpdate(candidate, delta);
    if (candidate.store.pendingStructs || candidate.store.pendingDs) throw Error('Incomplete update');
    const staged = open(sparse, { bytes: Y.encodeStateAsUpdate(candidate), expectedIdentity: identity });
    connected(staged.editor);
  } finally {
    for (const resource of resources.splice(resourceStart).reverse()) resource.destroy();
    candidate.destroy();
  }
  Y.applyUpdate(to.document, delta);
}
function verifyIsolation() {
  const content = { type: 'doc', content: [para('same', 'Draft')] };
  const a = open(sparse, { content }), b = open(sparse, { content });
  const old = open(sparse, { bytes: save(a) });
  const draft = type(a, 0, 'A');
  type(b, 0, 'B');
  assert.ok(core.canUndoCollaboration(a.editor));
  const originalBytes = save(a);
  const expectedIdentity = a.document.getArray('experiment:gate').get(0);
  assert.throws(() => open(sparse, { bytes: save(b), expectedIdentity }), /room identity/);
  assert.throws(() => sync(b, a), /another room/);
  const malformed = open(sparse, { bytes: originalBytes, expectedIdentity });
  malformed.document.getMap('experiment:blocks').set('/root', '{');
  assert.equal(core.getCollaborationState(malformed.editor).status, 'error');
  assert.throws(() => sync(malformed, a), /JSON/i);
  assert.deepEqual(save(a), originalBytes);
  assert.deepEqual(connected(a.editor), draft);
  // Deliberately bypass the relay to exercise the editor's last line of defence.
  assert.doesNotThrow(() => Y.applyUpdate(a.document, save(b)));
  const status = () => core.getCollaborationState(a.editor);
  assert.equal(status().status, 'error');
  assert.match(status().error.message, /room identity/);
  assert.deepEqual(a.editor.getJSON(), draft);
  assert.throws(() => open(sparse, { bytes: save(a) }), /room identity/);
  // A repair to the shared document cannot establish which history won.
  const gate = a.document.getArray('experiment:gate');
  const original = old.document.getArray('experiment:gate').get(0);
  gate.delete(gate.toArray().findIndex(value => value !== original), 1);
  type(old, 0, 'C');
  Y.applyUpdate(a.document, save(old));
  assert.deepEqual(a.editor.getJSON(), draft);
  const frozen = save(a);
  assert.equal(core.canUndoCollaboration(a.editor), false);
  assert.equal(core.undoCollaboration(a.editor), false);
  assert.equal(core.redoCollaboration(a.editor), false);
  a.editor.dispatch(a.editor.createTransaction().insertText([0, 0], 0, 'Local '));
  assert.equal(a.editor.state.doc.child(0).textContent, 'Local DAraft');
  assert.equal(status().status, 'error');
  assert.deepEqual(save(a), frozen);
  assert.deepEqual(connected(b.editor).content[0].content[0].text, 'DBraft');
}
function verifyRecovery() {
  const content = { type: 'doc', content: [para('intro', 'Opening')] };
  const clean = open(sparse, { content });
  const snapshot = save(clean);
  for (const token of [undefined, 'unknown-version', 'compact-v1:' + crypto.randomUUID()]) {
    const copy = open(sparse, { bytes: snapshot });
    const draft = type(copy, 0, 'X');
    const gate = copy.document.getArray('experiment:gate');
    copy.document.transact(() => {
      gate.delete(0, 1);
      if (token) gate.push([token]);
    });
    assert.equal(core.getCollaborationState(copy.editor).status, 'error');
    assert.deepEqual(copy.editor.getJSON(), draft);
    if (!token || token === 'unknown-version') assert.throws(() => open(sparse, { bytes: save(copy) }), /room identity/);
  }
  const copy = open(sparse, { bytes: snapshot });
  const authored = type(copy, 0, 'X');
  assert.ok(core.disconnectCollaboration(copy.editor));
  assert.equal(core.canUndoCollaboration(copy.editor), false);
  assert.ok(core.reconnectCollaboration(copy.editor));
  assert.deepEqual(connected(copy.editor), authored);
  assert.ok(core.undoCollaboration(copy.editor));
  assert.deepEqual(connected(copy.editor), connected(clean.editor));
  assert.ok(core.disconnectCollaboration(copy.editor));
  copy.editor.dispatch(copy.editor.createTransaction().insertText([0, 0], 0, 'Local '));
  const draft = copy.editor.getJSON();
  type(clean, 0, '!');
  Y.applyUpdate(copy.document, save(clean));
  const remote = save(copy);
  core.reconnectCollaboration(copy.editor);
  assert.equal(core.getCollaborationState(copy.editor).status, 'error');
  assert.deepEqual(copy.editor.getJSON(), draft);
  assert.deepEqual(save(copy), remote);
}
try {
  verifyIsolation();
  verifyRecovery();
  const original = open(retained, { content: source });
  const before = type(original, 0, '!');
  assert.deepEqual(before.attrs, source.attrs);
  assert.equal(before.content[0].attrs.nodeId, 'intro');
  const snapshot = save(original);
  const restored = open(retained, { bytes: snapshot });
  assert.deepEqual(connected(restored.editor), before);
  const a = transfer(sparse, connected(restored.editor));
  const b = open(sparse, { bytes: save(a) });
  type(a, 0, 'A');
  const onlyB = type(b, 7, 'B');
  sync(a, b);
  sync(b, a);
  const merged = structuredClone(onlyB);
  merged.content[0].content[0].text = 'OA!pening';
  assert.deepEqual(connected(a.editor), merged);
  assert.deepEqual(connected(b.editor), merged);
  assert.ok(core.undoCollaboration(a.editor));
  sync(a, b);
  assert.deepEqual(connected(b.editor), onlyB);
  assert.ok(core.redoCollaboration(a.editor));
  sync(a, b);
  assert.deepEqual(connected(b.editor), merged);
  function edit(room, attrs) {
    room.editor.dispatch(room.editor.createTransaction().setNodeAttrs([5], attrs));
    connected(room.editor);
  }
  edit(a, { alt: 'Revised description' });
  edit(b, { width: '75%', caption: 'New chart' });
  b.editor.dispatch(b.editor.createTransaction().insertText([6, 0], 7, '!'));
  const peer = connected(b.editor);
  assert.equal(peer.content[6].content[0].text, 'Results!');
  assert.equal(peer.content[5].attrs.width, '75%');
  assert.equal(peer.content[5].attrs.caption, 'New chart');
  sync(b, a);
  sync(a, b);
  const expected = structuredClone(peer);
  expected.content[5].attrs.alt = 'Revised description';
  assert.deepEqual(connected(a.editor), expected);
  assert.deepEqual(connected(b.editor), expected);
  assert.ok(core.undoCollaboration(a.editor));
  sync(a, b);
  assert.deepEqual(connected(b.editor), peer);
  assert.ok(core.redoCollaboration(a.editor));
  sync(a, b);
  assert.deepEqual(connected(b.editor), expected);
  // Hiding an image must not discard a disconnected peer's late edit.
  a.editor.dispatch(a.editor.createTransaction().replace(5, 6, []));
  assert.equal(connected(a.editor).content.length, expected.content.length - 1);
  edit(b, { caption: 'Final chart' });
  sync(b, a);
  sync(a, b);
  assert.deepEqual(connected(a.editor), connected(b.editor));
  assert.ok(core.undoCollaboration(a.editor));
  sync(a, b);
  expected.content[5].attrs.caption = 'Final chart';
  assert.deepEqual(connected(a.editor), expected);
  assert.deepEqual(connected(b.editor), expected);
  const returned = transfer(retained, connected(b.editor));
  const after = type(returned, 0, '+');
  assert.ok(core.undoCollaboration(returned.editor));
  assert.deepEqual(connected(returned.editor), expected);
  assert.ok(core.redoCollaboration(returned.editor));
  assert.deepEqual(connected(open(retained, { bytes: save(returned) }).editor), after);
  assert.throws(
    () =>
      transfer(sparse, {
        ...before,
        content: [...before.content, { type: 'horizontal_rule' }, para('tail', 'Tail')],
      }),
    /Expected a fresh synthetic document/
  );
  assert.deepEqual(save(original), snapshot);
  assert.deepEqual(connected(open(retained, { bytes: snapshot }).editor), before);
  console.log(
    'Room isolation, offline draft protection, staged retained / sparse / retained model transfer, concurrent edits, undo, redo, image metadata and caption edits, unsupported divider rejection and original snapshot passed.'
  );
} finally {
  for (const resource of resources.reverse()) resource.destroy();
}
