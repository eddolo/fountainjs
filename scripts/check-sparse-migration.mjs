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
function open(adapter, { content, bytes } = {}) {
  const document = new Y.Doc();
  resources.push(document);
  if (bytes) Y.applyUpdate(document, bytes);
  const id = 'author-' + resources.length;
  const kit = core.composeExtensions([
    ...core.StarterKit.extensions.filter((e) => e.name !== 'history'),
    adapter.createYjsCollaborationExtension({
      document,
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
try {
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
  const sync = (from, to) =>
    Y.applyUpdate(to.document, Y.encodeStateAsUpdate(from.document, Y.encodeStateVector(to.document)));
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
    'Retained / sparse / retained model transfer, concurrent edits, undo, redo, image metadata and caption edits, unsupported divider rejection and original snapshot passed.'
  );
} finally {
  for (const resource of resources.reverse()) resource.destroy();
}
