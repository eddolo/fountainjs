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
function open(adapter, { content, bytes, expectedIdentity, extensions = [] } = {}) {
  const document = new Y.Doc();
  resources.push(document);
  if (bytes) {
    Y.applyUpdate(document, bytes);
    // Opening a missing or incomplete snapshot must never seed a new room.
    if (document.store.pendingStructs || document.store.pendingDs) throw Error('Incomplete snapshot');
    if (adapter === retained && document.getXmlFragment('fountain').length !== 1)
      throw Error('Missing retained room identity');
    if (adapter === sparse && document.getArray('experiment:gate').length !== 1)
      throw Error('Invalid compact room identity');
  }
  const editor = attach(adapter, document, content, expectedIdentity, extensions);
  connected(editor);
  return { editor, document, extensions };
}
function attach(adapter, document, content, expectedIdentity, extensions = []) {
  const id = 'author-' + resources.length;
  const kit = core.composeExtensions([
    core.MathExtension,
    ...core.StarterKit.extensions.filter((e) => e.name !== 'history'),
    adapter.createYjsCollaborationExtension({
      document, expectedIdentity,
      user: { id, name: id, color: '#345678' },
      captureTimeout: 0,
    }),
    ...extensions,
  ]);
  const editor = core.createEditor({ schema: kit.schema, plugins: kit.plugins, ...(content && { content }) });
  resources.push(editor);
  return editor;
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
      attrs: { nodeId: 'title', level: 2, align: 'center',
        layout: { unit: 'pt', spacingAfter: 4, keepWithNext: true, pageBreakBefore: true } },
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
    { type: 'horizontal_rule' },
    { type: 'math_block', attrs: { latex: 'x', expression: { type: 'text', value: 'x' }, ariaLabel: 'Variable x' } },
    { type: 'paragraph', content: [
      { type: 'text', text: 'Let ' },
      { type: 'inline_math', attrs: { latex: 'y', expression: { type: 'text', value: 'y' }, ariaLabel: 'Variable y' } },
      { type: 'text', text: ' vary.' },
    ] },
    { type: 'code_block', attrs: { language: 'python', lineNumbers: false, nodeId: 'snippet', dir: 'ltr' },
      content: [{ type: 'text', text: 'def square(x):\n    return x ** 2\n' }] },
    { type: 'code_block', attrs: { language: 'lean' }, content: [{ type: 'text', text: '' }] },
    { type: 'direction_scope', attrs: { dir: 'auto', directionGroup: 'opening', nodeId: 'direction' },
      content: [para('digits', '123'), para('word', 'שלום')] },
    { ...para('next', 'Next'), attrs: { nodeId: 'next', dir: 'auto', directionGroup: 'opening' } },
    { type: 'paragraph', content: [
      { type: 'text', text: 'See ' },
      { type: 'inline_direction', attrs: { dir: 'rtl' }, content: [
        { type: 'text', text: 'שלום', marks: [{ type: 'strong' }] }, { type: 'text', text: ' 123' },
      ] },
      { type: 'text', text: '.' },
    ] },
    { type: 'paragraph', content: [{ type: 'text', text: 'Line' }, { type: 'hard_break' }, { type: 'text', text: 'Two' }] },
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
    const staged = open(sparse, { bytes: Y.encodeStateAsUpdate(candidate), expectedIdentity: identity, extensions: to.extensions });
    connected(staged.editor);
  } finally {
    for (const resource of resources.splice(resourceStart).reverse()) resource.destroy();
    candidate.destroy();
  }
  Y.applyUpdate(to.document, delta);
}
function verifyEquations(adapter) {
  const deliver = adapter === sparse ? sync : (from, to) => Y.applyUpdate(to.document, save(from));
  const author = open(adapter, { content: source });
  const peer = open(adapter, { bytes: save(author) });
  const draft = type(peer, 0, 'P');
  core.selectAll(author.editor);
  assert.ok(core.insertMathBlock(author.editor, 'a+b'));
  const replacement = connected(author.editor);
  assert.deepEqual(replacement.content.map(node => node.type), ['math_block', 'paragraph']);
  deliver(author, peer);
  deliver(peer, author);
  assert.deepEqual(connected(peer.editor), replacement);
  assert.ok(core.undoCollaboration(author.editor));
  deliver(author, peer);
  assert.deepEqual(connected(peer.editor), draft);
  assert.ok(core.redoCollaboration(author.editor));
  deliver(author, peer);
  assert.deepEqual(connected(peer.editor), replacement);
  for (const path of [[9], [10, 1]]) {
    for (const reverse of [false, true]) {
      const a = open(adapter, { content: source });
      const b = open(adapter, { bytes: save(a) });
      const attrs = room => core.getActiveMath(room.editor, path).node.attrs;
      const original = attrs(a);
      assert.ok(original.expression);
      assert.ok(core.setMathSource(a.editor, 'x^2', 'Square', path));
      assert.equal(attrs(a).expression, undefined);
      connected(a.editor);
      assert.ok(core.undoCollaboration(a.editor));
      assert.deepEqual(attrs(a), original);
      assert.ok(core.redoCollaboration(a.editor));
      assert.ok(core.setMathSource(b.editor, 'x^3', 'Cube', path));
      const [first, second] = reverse ? [b, a] : [a, b];
      deliver(first, second);
      deliver(second, first);
      assert.deepEqual(connected(a.editor), connected(b.editor));
      assert.ok(['x^2', 'x^3'].includes(attrs(a).latex));
      assert.equal(attrs(a).ariaLabel, attrs(a).latex === 'x^2' ? 'Square' : 'Cube');
      assert.equal(attrs(a).expression, undefined);
      assert.deepEqual(connected(open(adapter, { bytes: save(b) }).editor), connected(a.editor));
    }
  }
}
async function verifyWordEmphasis() {
  const { exportDOCX, importDOCX } = await load('docx');
  const schema = new core.Schema(core.StarterKit.schema);
  const source = schema.node('doc', {}, [
    schema.node('heading', { level: 1, emphasis: 'explicit' }, [
      schema.text('Normal '), schema.text('Bold', [schema.mark('strong')]), schema.text(' Italic', [schema.mark('em')]),
    ]),
    schema.node('blockquote', {}, [schema.node('paragraph', { emphasis: 'explicit' }, [schema.text('Upright')])]),
  ]);
  const imported = importDOCX(exportDOCX(source).bytes, schema).document.toJSON();
  const original = open(retained, { content: imported });
  const normalized = connected(original.editor);
  // StarterKit appends an editable paragraph after the quote.
  assert.deepEqual(normalized.content.slice(0, 2), imported.content);
  const a = transfer(sparse, connected(original.editor));
  const b = open(sparse, { bytes: save(a) });
  const heading = a.editor.state.doc.child(0);
  a.editor.dispatch(a.editor.createTransaction().setNodeAttrs([0], { ...heading.attrs, emphasis: undefined }));
  b.editor.dispatch(b.editor.createTransaction().insertText([0, 0], 0, 'Peer '));
  const peer = connected(b.editor);
  sync(a, b);
  sync(b, a);
  assert.equal(b.editor.state.doc.child(0).attrs.emphasis, undefined);
  assert.deepEqual(connected(a.editor), connected(b.editor));
  assert.ok(core.undoCollaboration(a.editor));
  assert.deepEqual(connected(a.editor), peer);
  assert.ok(core.redoCollaboration(a.editor));
  assert.equal(a.editor.state.doc.child(0).attrs.emphasis, undefined);
  assert.ok(core.undoCollaboration(a.editor));
  const reopened = open(sparse, { bytes: save(a) });
  assert.deepEqual(connected(reopened.editor), peer);
  const restored = transfer(retained, connected(reopened.editor));
  const word = importDOCX(exportDOCX(restored.editor.state.doc).bytes, schema).document;
  assert.deepEqual(word.child(0).toJSON(), peer.content[0]);
  assert.deepEqual(word.child(1).toJSON(), peer.content[1]);
  assert.deepEqual(connected(original.editor), normalized);
}

async function verifyManuscript() {
  const { PagesExtension } = await load('pages');
  const extensions = [core.HTMLAnchorExtension, PagesExtension];
  const content = { type: 'doc', content: [
    para('intro', 'Opening'),
    { type: 'horizontal_rule' },
    { type: 'page_break' },
    { type: 'heading', attrs: { level: 2 }, content: [
      { type: 'html_anchor', attrs: { id: 'chapter-two' } },
      { type: 'text', text: 'Chapter' },
    ] },
  ] };
  const original = open(retained, { content, extensions });
  const model = connected(original.editor);
  const a = open(sparse, { content: model, extensions });
  const b = open(sparse, { bytes: save(a), extensions });
  assert.deepEqual(connected(b.editor), model);
  a.editor.dispatch(a.editor.createTransaction().insertText([3, 1], 0, 'Next '));
  const peer = type(b, 0, '!');
  sync(a, b);
  sync(b, a);
  const merged = structuredClone(peer);
  merged.content[3].content[1].text = 'Next Chapter';
  assert.deepEqual(connected(a.editor), merged);
  assert.deepEqual(connected(b.editor), merged);
  assert.ok(core.undoCollaboration(a.editor));
  assert.deepEqual(connected(a.editor), peer);
  assert.ok(core.redoCollaboration(a.editor));
  const reopened = open(sparse, { bytes: save(a), extensions });
  assert.deepEqual(connected(reopened.editor), merged);
  const rollback = open(retained, { content: connected(reopened.editor), extensions });
  assert.deepEqual(connected(open(retained, { bytes: save(rollback), extensions }).editor), merged);
  assert.deepEqual(connected(original.editor), model);
}
function verifyRootEdits() {
  for (const reverse of [false, true]) {
    const a = open(sparse, { content: source });
    const b = open(sparse, { bytes: save(a) });
    const audit = { revision: 8, authors: ['A', 'B', 'C'] };
    const fields = { title: 'A new title', ['__proto__']: 'literal key', subtitle: null };
    a.editor.dispatch(a.editor.createTransaction().setNodeAttrs([], { audit }));
    b.editor.dispatch(b.editor.createTransaction().setNodeAttrs([], fields));
    connected(a.editor);
    connected(b.editor);
    type(b, 0, 'P');
    const [first, second] = reverse ? [b, a] : [a, b];
    sync(first, second);
    sync(second, first);
    const merged = connected(a.editor);
    assert.deepEqual(merged.attrs, { audit, ...fields });
    assert.deepEqual(merged, connected(b.editor));
    assert.equal(merged.content[0].content[0].text, 'OPpening');
    assert.ok(core.undoCollaboration(a.editor));
    sync(a, b);
    assert.deepEqual(connected(b.editor), { ...merged, attrs: { ...source.attrs, ...fields } });
    assert.ok(core.redoCollaboration(a.editor));
    sync(a, b);
    assert.deepEqual(connected(b.editor), merged);
    assert.deepEqual(connected(open(sparse, { bytes: save(a) }).editor), merged);
    assert.deepEqual(connected(transfer(retained, merged).editor), merged);
  }
}
function verifyCompoundRootEdits() {
  for (const insertBlock of [false, true]) {
    const a = open(sparse, { content: { type: 'doc', content: [para('intro', 'Opening')] } });
    const b = open(sparse, { bytes: save(a) });
    const updates = [];
    a.document.on('update', bytes => updates.push(bytes));
    const edit = a.editor.createTransaction();
    if (insertBlock) {
      edit.replace(1, 1, [a.editor.state.schema.nodeFromJSON(para('chapter', 'Chapter'))]);
      edit.setNodeAttrs([], { title: 'Title' });
    } else {
      edit.setNodeAttrs([], { title: 'Title' });
      edit.insertText([0, 0], 0, 'New ');
    }
    edit.setNodeAttrs([], { edition: 2 });
    a.editor.dispatch(edit);
    connected(a.editor);
    assert.equal(updates.length, 1);
    b.editor.dispatch(b.editor.createTransaction().setNodeAttrs([], { author: 'Ada' }));
    type(b, 0, 'P');
    const peerDraft = connected(b.editor);
    sync(a, b);
    sync(b, a);
    const merged = connected(a.editor);
    assert.deepEqual(merged, connected(b.editor));
    assert.deepEqual(merged.attrs, { title: 'Title', edition: 2, author: 'Ada' });
    assert.equal(merged.content[0].content[0].text, insertBlock ? 'OPpening' : 'New OPpening');
    if (insertBlock) assert.equal(merged.content[1].content[0].text, 'Chapter');
    assert.ok(core.undoCollaboration(a.editor));
    sync(a, b);
    assert.deepEqual(connected(b.editor), peerDraft);
    assert.equal(core.canUndoCollaboration(a.editor), false);
    assert.ok(core.redoCollaboration(a.editor));
    sync(a, b);
    assert.deepEqual(connected(b.editor), merged);
    assert.deepEqual(connected(open(sparse, { bytes: save(b) }).editor), merged);
  }
  const invalid = open(sparse, { content: source });
  const original = save(invalid);
  invalid.editor.dispatch(invalid.editor.createTransaction().insertText([0, 0], 0, 'Local ')
    .setNodeAttrs([], { edition: Infinity }));
  assert.equal(core.getCollaborationState(invalid.editor).status, 'error');
  assert.deepEqual(save(invalid), original);
  assert.equal(invalid.editor.state.doc.child(0).textContent, 'Local Opening');
}
function verifyCodeSource() {
  for (const reverse of [false, true]) {
    const a = open(sparse, { content: { type: 'doc', content: [para('title', 'Proof')] } });
    const initial = '-- 😀\nexample : 1 = 1 := by\n  rfl';
    const revised = initial.replace('😀', '🧮');
    assert.ok(core.insertLeanBlock(a.editor, initial));
    const b = open(sparse, { bytes: save(a) });
    const binding = core.getCollaborationAdapter(b.editor);
    const end = core.textPointToPosition(b.editor.state.doc, [1, 0], initial.length);
    const token = binding.captureRelativeRange(b.editor.state.doc, end - 3, end);
    assert.ok(token);
    assert.ok(core.setLeanSource(a.editor, revised, [1]));
    connected(a.editor);
    b.editor.dispatch(b.editor.createTransaction().insertText([1, 0], 0, '-- Peer\n'));
    b.editor.dispatch(b.editor.createTransaction().setNodeAttrs([1], { lineNumbers: false }));
    const [first, second] = reverse ? [b, a] : [a, b];
    sync(first, second);
    sync(second, first);
    const merged = connected(a.editor);
    assert.deepEqual(connected(b.editor), merged);
    assert.equal(merged.content[1].content[0].text, '-- Peer\n' + revised);
    assert.equal(merged.content[1].attrs.lineNumbers, false);
    assert.deepEqual(binding.resolveRelativeRange(b.editor.state.doc, token), { from: end + 5, to: end + 8 });
    assert.ok(core.undoCollaboration(a.editor));
    sync(a, b);
    assert.equal(connected(b.editor).content[1].content[0].text, '-- Peer\n' + initial);
    assert.ok(core.redoCollaboration(a.editor));
    sync(a, b);
    assert.deepEqual(connected(b.editor), merged);
    assert.deepEqual(connected(open(sparse, { bytes: save(b) }).editor), merged);
    assert.deepEqual(connected(transfer(retained, merged).editor), merged);
  }
}
function verifyBreaks() {
  for (const reverse of [false, true]) {
    const content = { type: 'doc', content: [para('line', 'waterfall')] };
    const a = open(sparse, { content }), b = open(sparse, { bytes: save(a) });
    core.selectText(a.editor, [0, 0], 5);
    assert.ok(core.insertHardBreak(a.editor));
    type(b, 0, 'A');
    b.editor.dispatch(b.editor.createTransaction().insertText([0, 0], 8, 'B'));
    const peer = connected(b.editor);
    const [first, second] = reverse ? [b, a] : [a, b];
    sync(first, second);
    sync(second, first);
    const merged = connected(a.editor);
    assert.deepEqual(merged.content[0].content, [
      { type: 'text', text: 'wAater' }, { type: 'hard_break' }, { type: 'text', text: 'faBll' },
    ]);
    assert.deepEqual(connected(b.editor), merged);
    assert.ok(core.undoCollaboration(a.editor));
    sync(a, b);
    assert.deepEqual(connected(b.editor), peer);
    assert.ok(core.redoCollaboration(a.editor));
    sync(a, b);
    assert.deepEqual(connected(b.editor), merged);
    assert.deepEqual(connected(open(sparse, { bytes: save(b) }).editor), merged);
  }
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
  const invalidField = open(sparse, { bytes: originalBytes, expectedIdentity });
  invalidField.document.getMap('experiment:root-fields').set('"title"', '1e999');
  assert.equal(core.getCollaborationState(invalidField.editor).status, 'error');
  assert.throws(() => sync(invalidField, a), /portable JSON/);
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
// Exercise the adapter itself, bypassing the file reader's completeness check.
function verifyIncompleteAdmission() {
  const draft = { type: 'doc', content: [para('local', 'Draft')] };
  for (const operation of ['insert', 'delete']) {
    const source = open(sparse, { content: { type: 'doc', content: [para('main', 'Opening')] } });
    const seed = save(source);
    type(source, 0, 'X');
    const missing = save(source);
    const vector = Y.encodeStateVector(source.document);
    source.editor.dispatch(source.editor.createTransaction().replaceText([0, 0], 1, operation === 'insert' ? 1 : 2, operation === 'insert' ? 'Y' : ''));
    const latest = connected(source.editor);
    const delta = Y.encodeStateAsUpdate(source.document, vector);
    // A clean disconnect must also recheck the incoming state. Once
    // connected, ordinary out-of-order transport can settle in Yjs.
    const paused = open(sparse, { bytes: seed });
    const live = open(sparse, { bytes: seed });
    assert.ok(core.disconnectCollaboration(paused.editor));
    for (const room of [paused, live]) Y.applyUpdate(room.document, delta);
    assert.equal(core.reconnectCollaboration(paused.editor), false);
    assert.match(core.getCollaborationState(paused.editor).error.message, /unresolved update dependencies/i);
    for (const room of [paused, live]) Y.applyUpdate(room.document, missing);
    assert.deepEqual(connected(live.editor), latest);
    assert.equal(paused.editor.state.doc.textContent, 'Opening');
    assert.equal(core.reconnectCollaboration(paused.editor), false);
    for (const seeded of [false, true]) {
      const target = new Y.Doc();
      resources.push(target);
      if (seeded) Y.applyUpdate(target, seed);
      Y.applyUpdate(target, delta);
      assert.ok(operation === 'insert' ? target.store.pendingStructs : target.store.pendingDs);
      const before = Y.encodeStateAsUpdate(target);
      const waiting = attach(sparse, target, draft);
      const state = core.getCollaborationState(waiting);
      assert.equal(state.status, 'error', operation + ' seeded=' + seeded);
      assert.match(state.error.message, /unresolved update dependencies/i);
      assert.equal(waiting.state.doc.textContent, 'Draft');
      assert.deepEqual(Y.encodeStateAsUpdate(target), before);
      waiting.dispatch(waiting.createTransaction().insertText([0, 0], 5, '!'));
      Y.applyUpdate(target, missing);
      assert.equal(target.store.pendingStructs, null);
      assert.equal(target.store.pendingDs, null);
      assert.equal(core.reconnectCollaboration(waiting), false);
      assert.equal(waiting.state.doc.textContent, 'Draft!');
      const recovered = attach(sparse, target);
      assert.deepEqual(connected(recovered), latest);
    }
  }
}
function verifyRecovery() {
  const content = { type: 'doc', content: [para('intro', 'Opening')] };
  const clean = open(sparse, { content });
  const snapshot = save(clean);
  for (const token of [undefined, 'unknown-version', 'compact-v1:' + crypto.randomUUID(), 'compact-v2:' + crypto.randomUUID(), 'compact-v3:' + crypto.randomUUID()]) {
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
async function verifyJournal(snapshot, before, readPath) {
  const comments = await load('comments');
  function review(format, bytes, threads, name) {
    const store = new comments.InMemoryCommentsStore(threads);
    const extension = comments.createCommentsExtension({
      user: { id: name, name }, adapter: () => store.createAdapter(),
    });
    const { editor } = open(adapter(format), { bytes, extensions: [extension] });
    assert.equal(comments.getCommentsState(editor).status, 'connected');
    return editor;
  }
  const { openJournal } = await import('./sparse-room-journal.mjs');
  const { mkdtempSync, rmSync, rmdirSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const adapter = format => format === 'compact' ? sparse : retained;
  const codec = {
    project(format, bytes, anchors, transfer) {
      const start = resources.length;
      try {
        const { document, editor } = open(adapter(format), { bytes });
        if (format === 'retained') {
          for (const key of document.share.keys()) {
            if (!/^fountain(?::(?:document|splits)|-nodes:(?:metadata|nodes|placements|identities|root|root-children)|-text:(?:metadata|texts|owners|styles))?$/.test(key))
              throw Error('Unclaimed retained data');
          }
        }
        const identity = format === 'compact' ? document.getArray('experiment:gate').get(0)
          : document.getXmlFragment('fountain').get(0).getAttribute('room');
        const binding = core.getCollaborationAdapter(editor);
        const doc = editor.state.doc;
        if (transfer) {
          anchors = transfer.map(({ id, range }, index) => {
            if (!range) throw Error('Cannot transfer detached anchor');
            const { thread } = anchors[index];
            if (!thread) return { id, token: binding.captureRelativeRange(doc, range.from, range.to) };
            if (range.from === range.to && thread.anchor.quote) throw Error('Cannot transfer erased discussion');
            const selection = new core.RangeSelection(doc, range.from, range.to).textSelection;
            if (!selection) throw Error('Cannot transfer non-text discussion');
            const anchor = comments.createCommentAnchor(editor, 'inline', selection);
            return { id, token: anchor.relativeRange, thread: { ...thread, anchor } };
          });
        }
        const ids = new Set();
        const positions = anchors.map(({ id, token, thread }) => {
          if (!id || typeof id !== 'string' || ids.has(id) || typeof token !== 'string')
            throw Error('Invalid anchor registration');
          if (thread !== undefined) {
            if (thread.id !== id || thread.anchor.type !== 'inline' || thread.anchor.relativeRange !== token)
              throw Error('Mismatched thread registration');
            assert.deepEqual(new comments.InMemoryCommentsStore([thread]).snapshot[0], thread);
          }
          ids.add(id);
          const range = binding.resolveRelativeRange(doc, token);
          if (range === undefined) throw Error('Foreign anchor');
          return { id, range };
        });
        return { identity, model: connected(editor), anchors, positions };
      } finally {
        for (const resource of resources.splice(start).reverse()) resource.destroy();
      }
    },
    seed(format, content) {
      const start = resources.length;
      try { return save(open(adapter(format), { content })); }
      finally { for (const resource of resources.splice(start).reverse()) resource.destroy(); }
    },
  };
  function readDiscussion(row, name) {
    const threads = row.anchors.flatMap(entry => entry.thread ? [entry.thread] : []);
    const editor = review(row.format, row.wire, threads, name);
    const [thread] = comments.getCommentsState(editor).threads;
    const { from, to } = row.positions.find(entry => entry.id === thread.id).range;
    assert.equal(thread.anchor.status, 'attached');
    assert.equal(thread.anchor.quote, 'pening');
    assert.equal(thread.anchor.from, from);
    assert.equal(thread.anchor.to, to);
    assert.ok(comments.selectCommentThread(editor, thread.id));
    const { selection, doc } = editor.state;
    assert.equal(core.textPointToPosition(doc, selection.path, selection.from), from);
    assert.equal(core.textPointToPosition(doc, selection.endPath, selection.to), to);
    const { anchor, ...discussion } = thread;
    return { editor, discussion };
  }
  if (readPath) {
    const reader = openJournal(readPath, codec, true);
    try {
      if (process.argv[5]) {
        const ticket = process.argv[5];
        const drafts = reader.listConflicts(ticket).map(hash => {
          const { format, model, wire } = reader.recoverConflict(ticket, hash);
          return { format, model, data: Buffer.from(wire).toString('base64') };
        });
        process.stdout.write(JSON.stringify(drafts));
        return;
      }
      const row = reader.read();
      const { generation, identity, model, positions } = row;
      const { discussion } = readDiscussion(row, 'Reader');
      process.stdout.write(JSON.stringify({ generation, identity, model, positions, discussion }));
    } finally { reader.close(); }
    return;
  }
  const { execFileSync } = await import('node:child_process');
  const { DatabaseSync } = await import('node:sqlite');
  const dir = mkdtempSync(resolve(tmpdir(), 'fountain-room-'));
  const path = resolve(dir, 'trial.sqlite');
  function checkRestart({ generation, identity }, model, positions, { anchor, ...discussion }) {
    const result = execFileSync(process.execPath, [process.argv[1], process.argv[2], '--sqlite-reader', path],
      { encoding: 'utf8', windowsHide: true, timeout: 30000 });
    assert.deepEqual(JSON.parse(result), { generation, identity, model, positions, discussion });
  }
  function verifyOffline(anchors, format, expected) {
    const file = resolve(dir, format + '.sqlite');
    let writer, coordinator, duringSeed;
    try {
      writer = openJournal(file, codec);
      coordinator = openJournal(file, {
        ...codec,
        seed(...args) {
          duringSeed?.();
          return codec.seed(...args);
        },
      });
      let lease = writer.initialize(snapshot, anchors);
      if (format === 'compact') lease = writer.transfer(lease);
      const original = writer.read();
      const ticket = 'Ada-1';
      let draft;
      duringSeed = () => {
        draft = open(adapter(format), { bytes: writer.beginOffline(lease, ticket) });
      };
      assert.throws(() => coordinator.transfer(lease), /Pending offline edits/);
      duringSeed = undefined;
      assert.deepEqual(writer.read(), original);
      const peer = open(adapter(format), { bytes: coordinator.beginOffline(lease, 'Grace-1') });
      const local = type(draft, 0, 'L');
      const bytes = save(draft);
      const remote = type(peer, 7, 'R');
      const online = open(adapter(format), { bytes: original.wire });
      online.editor.dispatch(online.editor.createTransaction().setNodeAttrs([], { title: 'Published' }));
      connected(online.editor);
      const latest = coordinator.update(lease, () => save(online));
      // A copied writer state can reuse the same client and clock for
      // different edits. A successful merge must never discard either one.
      const fork = open(adapter(format), { bytes: original.wire });
      fork.document.clientID = online.document.clientID;
      fork.editor.dispatch(fork.editor.createTransaction().setNodeAttrs([], { title: 'Offline title' }));
      assert.equal(connected(fork.editor).attrs.title, 'Offline title');
      const forkBytes = save(fork);
      assert.throws(() => writer.finishOffline(ticket, forkBytes), /Conflicting offline writer/);
      assert.equal(coordinator.read().model.attrs.title, 'Published');
      assert.equal(coordinator.read().revision, latest.revision);
      const [firstHash] = coordinator.listConflicts(ticket);
      assert.ok(firstHash);
      assert.throws(() => coordinator.finishOffline(ticket, forkBytes), /Conflicting offline writer/);
      assert.deepEqual(writer.listConflicts(ticket), [firstHash]);
      const firstModel = connected(fork.editor);
      const recovered = writer.recoverConflict(ticket, firstHash);
      assert.deepEqual(recovered.model, firstModel);
      assert.equal(recovered.started, lease.revision);
      assert.deepEqual(recovered.wire, forkBytes);
      assert.throws(() => writer.recoverConflict('Grace-1', firstHash), /Unknown offline draft/);
      recovered.wire.fill(0);
      assert.deepEqual(coordinator.recoverConflict(ticket, firstHash).wire, forkBytes);
      // The same fork can claim the entire registered clock range without
      // containing the accepted title. A state vector alone cannot prove it.
      const currentBytes = writer.beginOffline(latest, 'copied-state');
      assert.throws(() => writer.finishOffline('copied-state', forkBytes), /Conflicting offline writer/);
      assert.equal(coordinator.read().revision, latest.revision);
      const accepted = writer.finishOffline('copied-state', currentBytes);
      assert.equal(coordinator.read().model.attrs.title, 'Published');
      assert.deepEqual(save(fork), forkBytes);
      const secondModel = type(fork, 0, 'Z');
      const revised = save(fork);
      assert.throws(() => writer.finishOffline(ticket, revised), /Conflicting offline writer/);
      assert.equal(coordinator.listConflicts(ticket).length, 2);
      assert.throws(() => writer.beginOffline(lease, 'late'), /Stale room writer/);
      writer.close();
      writer = openJournal(file, codec);
      assert.throws(() => writer.finishOffline(ticket, save(open(adapter(format), { content: before }))), /Foreign offline/);
      assert.throws(() => writer.finishOffline(ticket, new Uint8Array([0, 0])), /room identity/);
      assert.throws(() => coordinator.transfer(accepted), /Pending offline edits/);
      // Simulate a failure between writing the merged snapshot and its receipt.
      const fault = new DatabaseSync(file);
      try {
        fault.exec("CREATE TRIGGER fail_receipt BEFORE UPDATE ON trial_offline BEGIN SELECT RAISE(ABORT, 'receipt failed'); END");
        assert.throws(() => writer.finishOffline(ticket, bytes), /receipt failed/);
        assert.equal(coordinator.read().revision, accepted.revision);
        fault.exec('DROP TRIGGER fail_receipt');
      } finally { fault.close(); }
      const saved = writer.finishOffline(ticket, bytes);
      assert.throws(() => coordinator.transfer(saved), /Pending offline edits/);
      const last = coordinator.finishOffline('Grace-1', save(peer));
      const merged = structuredClone(local);
      merged.content[7] = remote.content[7];
      merged.attrs.title = 'Published';
      assert.deepEqual(writer.read().model, merged);
      const unchanged = writer.beginOffline(last, 'Ada-2');
      assert.throws(() => writer.finishOffline('Ada-2', original.wire), /predates/);
      assert.throws(() => coordinator.transfer(last), /Pending offline edits/);
      const returned = writer.finishOffline('Ada-2', unchanged);
      const switched = coordinator.transfer(returned);
      assert.deepEqual(writer.read().model, merged);
      assert.deepEqual(writer.read().positions, expected(merged));
      assert.deepEqual(writer.finishOffline(ticket, bytes), saved);
      assert.throws(() => writer.finishOffline(ticket, save(peer)), /already closed/);
      assert.equal(writer.read().revision, switched.revision);
      // Reopen archived drafts in a fresh process after switching codecs.
      const result = execFileSync(process.execPath, [process.argv[1], process.argv[2], '--sqlite-reader', file, ticket],
        { encoding: 'utf8', windowsHide: true, timeout: 30000 });
      assert.deepEqual(JSON.parse(result), [
        { format, model: firstModel, data: Buffer.from(forkBytes).toString('base64') },
        { format, model: secondModel, data: Buffer.from(revised).toString('base64') },
      ]);
      // A host can copy a reviewed field into the active format with a
      // normal transaction. Never submit the old writer's conflicting wire.
      const selected = writer.recoverConflict(ticket, firstHash).model.attrs.title;
      const active = open(adapter(switched.format), { bytes: coordinator.read().wire });
      active.editor.dispatch(active.editor.createTransaction().setNodeAttrs([], { title: selected }));
      connected(active.editor);
      writer.update(switched, () => save(active));
      const corrected = structuredClone(merged);
      corrected.attrs.title = 'Offline title';
      assert.deepEqual(coordinator.read().model, corrected);
      assert.deepEqual(coordinator.read().positions, expected(corrected));
      assert.deepEqual(writer.read(switched.revision).model, merged);
      const damage = new DatabaseSync(file);
      try {
        damage.prepare('UPDATE trial_conflicts SET wire=? WHERE ticket=? AND digest=?').run(revised, ticket, firstHash);
        assert.throws(() => writer.recoverConflict(ticket, firstHash), /Corrupt offline draft/);
        assert.deepEqual(writer.read().model, corrected);
      } finally { damage.close(); }
    } finally {
      coordinator?.close();
      writer?.close();
      for (const suffix of ['', '-wal', '-shm']) rmSync(file + suffix, { force: true });
    }
  }
  let store, other;
  try {
    store = openJournal(path, codec);
    assert.throws(() => store.initialize(new Uint8Array([0, 0])), /Missing retained room identity/);
    const extra = open(retained, { bytes: snapshot });
    extra.document.getMap('external-comments').set('note', 'Preserve this');
    assert.throws(() => store.initialize(save(extra)), /Unclaimed retained data/);
    const { editor } = open(retained, { bytes: snapshot });
    const binding = core.getCollaborationAdapter(editor);
    function expected(model) {
      const doc = editor.state.schema.nodeFromJSON(model);
      const pos = (path, index) => core.textPointToPosition(doc, path, index);
      const span = (id, from, to) => ({ id, range: { from, to } });
      return [
        span('opening', pos([0, 0], doc.child(0).textContent.indexOf('pening')), pos([0, 0], doc.child(0).textContent.length)),
        span('heading', pos([1, 0], 1), pos([1, 0], 4)),
        span('citation', pos([2, 0, 0], 2), pos([2, 0, 2], 4)),
        span('closing', pos([7, 0], doc.child(7).textContent.indexOf('osing')), pos([7, 0], doc.child(7).textContent.length)),
      ];
    }
    const anchors = expected(before).map(({ id, range }) => ({
      id, token: binding.captureRelativeRange(editor.state.doc, range.from, range.to),
    }));
    assert.throws(() => store.initialize(snapshot, [...anchors, anchors[0]]), /Invalid anchor registration/);
    assert.throws(() => store.initialize(snapshot, [{ id: 'x', token: 'other:[]' }]), /Foreign anchor/);
    const author = review('retained', snapshot, [], 'Ada');
    const opening = await comments.createCommentThread(author, {
      threadId: 'opening', content: 'Keep this phrase?', data: { chapter: 3 },
      selection: core.Selection.range([0, 0], 2, [0, 0], 8),
    });
    assert.equal(opening.anchor.quote, 'pening');
    anchors[0] = { id: opening.id, token: opening.anchor.relativeRange, thread: opening };
    for (const format of ['retained', 'compact']) verifyOffline(anchors, format, expected);
    const initial = store.initialize(snapshot, anchors);
    assert.deepEqual(store.read().positions, expected(before));
    assert.deepEqual(store.read().model, before);
    const compact = store.transfer(initial);
    assert.equal(compact.format, 'compact');
    store.close();
    store = undefined;
    checkRestart(compact, before, expected(before), opening);
    store = openJournal(path, codec);
    other = openJournal(path, codec);
    const untouched = () => assert.fail('Stale writer payload was accessed');
    assert.throws(() => store.update(initial, untouched), /Stale room writer/);
    const basis = store.read();
    assert.deepEqual(basis.model, before);
    assert.notDeepEqual(basis.anchors, anchors);
    // A detached thread must survive for undo without being silently
    // reassigned to the block that replaced the selected heading.
    const isolated = openJournal(':memory:', codec);
    try {
      const lease = isolated.transfer(isolated.initialize(snapshot, anchors));
      const draft = open(sparse, { bytes: isolated.read().wire });
      draft.editor.dispatch(draft.editor.createTransaction().replace(1, 2, []));
      const deleted = isolated.update(lease, () => save(draft));
      const missing = isolated.read();
      assert.equal(missing.positions[1].range, null);
      assert.throws(() => isolated.transfer(deleted), /detached anchor/);
      assert.deepEqual(isolated.read(), missing);
      assert.ok(core.undoCollaboration(draft.editor));
      const recovered = isolated.update(deleted, () => save(draft));
      assert.deepEqual(isolated.read().positions, expected(before));
      isolated.transfer(recovered);
      assert.deepEqual(isolated.read().positions, expected(before));
    } finally { isolated.close(); }
    const a = open(sparse, { bytes: basis.wire }), b = open(sparse, { bytes: basis.wire });
    const vector = Y.encodeStateVector(a.document);
    // Carry a live split through the actual journal and retained rollback.
    const phrase = a.editor.state.doc.content.findIndex(node => node.content[1]?.type.name === 'inline_direction');
    assert.ok(phrase >= 0);
    a.editor.dispatch(a.editor.createTransaction().setSelection(core.Selection.cursor([phrase, 1, 0], 2)));
    assert.ok(core.splitBlock(a.editor));
    assert.ok(core.setInlineDirection(a.editor, 'ltr'));
    const first = type(a, 0, 'A');
    const checkPhrase = editor => {
      const opening = editor.state.doc.child(phrase).child(1);
      const continuation = editor.state.doc.child(phrase + 1).child(0);
      assert.deepEqual([opening.textContent, opening.attrs.dir], ['של', 'rtl']);
      assert.deepEqual([continuation.textContent, continuation.attrs.dir], ['ום 123', 'ltr']);
      assert.equal(continuation.child(0).marks[0]?.type.name, 'strong');
      assert.equal(continuation.child(1).marks.length, 0);
    };
    checkPhrase(a.editor);
    const second = type(b, 7, 'B');
    const delta = room => Y.encodeStateAsUpdate(room.document, vector);
    // Both writers read the same generation. Commit A after B has staged
    // its basis so B must also pass the SQL compare-and-swap at commit.
    let winner;
    assert.throws(() => other.update(compact, () => {
      winner = store.update(compact, () => delta(a));
      return delta(b);
    }), /Stale room writer/);
    assert.deepEqual(other.read().model, first);
    assert.throws(() => other.update(compact, untouched), /Stale room writer/);
    const edited = other.update(winner, () => delta(b));
    const merged = structuredClone(first);
    merged.content[7] = second.content[7];
    assert.deepEqual(store.read().model, merged);
    const bad = open(sparse, { bytes: basis.wire });
    bad.document.getMap('experiment:blocks').set('/root', '{');
    assert.deepEqual(store.read().anchors, basis.anchors);
    const reviewer = readDiscussion(store.read(), 'Grace').editor;
    const reply = await comments.addComment(reviewer, opening.id, { content: 'Yes, keep it.' });
    assert.equal(reply.comments.length, 2);
    assert.equal(reply.comments[1].author.name, 'Grace');
    assert.throws(() => store.saveThread(winner, reply), /Stale room writer/);
    const replied = store.saveThread(edited, reply);
    assert.throws(() => other.saveThread(replied, reply), /Conflicting thread update/);
    const resolved = await comments.setCommentThreadResolved(reviewer, opening.id, true);
    assert.equal(resolved.resolvedBy.name, 'Grace');
    const latest = other.saveThread(replied, resolved);
    const stable = store.read();
    assert.deepEqual(stable.anchors.slice(1), basis.anchors.slice(1));
    assert.deepEqual(stable.positions, expected(merged));
    assert.throws(() => store.update(latest, () => delta(bad)), /JSON/i);
    assert.deepEqual(store.read(), stable);
    const rollback = store.transfer(latest);
    assert.equal(rollback.format, 'retained');
    assert.notEqual(rollback.identity, initial.identity);
    assert.throws(() => other.update(latest, untouched), /Stale room writer/);
    other.close();
    other = undefined;
    store.close();
    store = undefined;
    checkRestart(rollback, merged, expected(merged), resolved);
    store = openJournal(path, codec);
    assert.deepEqual(store.read().model, merged);
    assert.deepEqual(store.read(initial.revision).wire, snapshot);
    assert.deepEqual(store.read(initial.revision).anchors, anchors);
    assert.notDeepEqual(store.read().anchors, basis.anchors);
    assert.deepEqual(store.read(latest.revision), stable);
    const restored = open(retained, { bytes: store.read().wire });
    checkPhrase(restored.editor);
    restored.editor.dispatch(restored.editor.createTransaction().insertText([phrase + 1, 0, 1], 4, '!'));
    assert.equal(restored.editor.state.doc.child(phrase + 1).child(0).textContent, 'ום 123!');
    const post = type(restored, 0, '+');
    const continued = store.update(rollback, () => save(restored));
    assert.deepEqual(store.read().model, post);
    assert.deepEqual(store.read().positions, expected(post));
    const reopened = readDiscussion(store.read(), 'Ada').editor;
    const active = await comments.setCommentThreadResolved(reopened, opening.id, false);
    assert.equal(active.resolved, false);
    assert.deepEqual(active.comments, resolved.comments);
    const resumed = store.saveThread(continued, active);
    checkRestart(resumed, post, expected(post), active);
    const corrupt = new DatabaseSync(path);
    try {
      corrupt.prepare("UPDATE trial_snapshots SET anchors='[]' WHERE revision=?").run(initial.revision);
      assert.throws(() => store.read(initial.revision), /corrupt room snapshot/);
      corrupt.prepare('UPDATE trial_snapshots SET wire=? WHERE revision=?').run(snapshot, resumed.revision);
      assert.throws(() => store.read(), /corrupt room snapshot/);
      assert.throws(() => store.update(rollback, untouched), /corrupt room snapshot/);
      assert.deepEqual(store.read(rollback.revision).model, merged);
    } finally { corrupt.close(); }
    console.log('SQLite offline handoff, conflicting writer rejection, archived draft recovery across formats, atomic recovery, comment replies, resolution, relative anchors, writer fencing, concurrent retry, fresh process reopen, rollback, archived bytes, continued editing and corruption rejection passed.');
  } finally {
    other?.close();
    store?.close();
    for (const suffix of ['', '-wal', '-shm']) rmSync(path + suffix, { force: true });
    rmdirSync(dir);
  }
}
if (process.argv[3] === '--sqlite-reader' && process.argv[4]) {
  await verifyJournal(undefined, undefined, process.argv[4]);
} else try {
  verifyIsolation();
  verifyBreaks();
  await verifyWordEmphasis();
  await verifyManuscript();
  verifyRootEdits();
  verifyCompoundRootEdits();
  verifyCodeSource();
  verifyEquations(sparse);
  verifyEquations(retained);
  verifyIncompleteAdmission();
  verifyRecovery();
  const original = open(retained, { content: source });
  const before = type(original, 0, '!');
  assert.deepEqual(before.attrs, source.attrs);
  assert.equal(before.content[0].attrs.nodeId, 'intro');
  const snapshot = save(original);
  if (process.argv.includes('--sqlite')) await verifyJournal(snapshot, before);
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
        content: [...before.content, { type: 'paragraph', content: [
          { type: 'inline_direction', attrs: { dir: 'rtl' }, content: [{ type: 'hard_break' }] },
        ] }, para('tail', 'Tail')],
      }),
    /Expected a fresh synthetic document/
  );
  assert.deepEqual(save(original), snapshot);
  assert.deepEqual(connected(open(retained, { bytes: snapshot }).editor), before);
  console.log(
    'Room isolation, incomplete admission, offline draft protection, staged retained / sparse / retained model transfer, concurrent edits, undo, redo, root fields, image metadata and caption edits, equation conflicts and replacement, divider, page break, chapter anchor, Word heading and quote emphasis, code, direction scope, inline directional text and hard break transfer, unsupported nested break rejection and original snapshot passed.'
  );
} finally {
  for (const resource of resources.reverse()) resource.destroy();
}
