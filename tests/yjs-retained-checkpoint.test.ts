// @vitest-environment node
import { expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { openTrustedYjsSnapshotV1 } from '../src/yjs';
import { comparisonBytes } from '../src/yjs/checkpoint-encoder';
import { CheckpointDecoder } from '../src/yjs/checkpoint-decoder';
import { CoreExtension, Selection, composeExtensions, createEditor, insertText, redoCollaboration, toggleQuote, undoCollaboration } from '../src';
import { createRetainedYjsCollaborationExtension } from '../src/yjs/retained-adapter';
import { RetainedDocumentStore } from '../src/yjs/retained-document';
import { assertRetainedCheckpointState, captureRetainedCheckpoint, captureRetainedCheckpointWithProjection, checkpointWire, restoreRetainedCheckpoint, verifyRetainedCheckpoint, type RetainedCheckpoint } from '../src/yjs/retained-checkpoint';

const content = { type: 'doc', attrs: { title: 'Checkpoint', nested: { source: true } }, content: [
  { type: 'paragraph', attrs: { nodeId: 'intro' }, content: [{ type: 'text', text: 'Alpha' }] },
  { type: 'image_super', attrs: { nodeId: 'figure', src: '/figure.png', alt: 'Retained figure' } },
] };
function fixture(gc = true) {
  const document = new Y.Doc({ gc }), kit = composeExtensions([CoreExtension, createRetainedYjsCollaborationExtension({ document, captureTimeout: 0, user: { id: 'Ada', name: 'Ada', color: '#7048e8' } })]);
  const editor = createEditor({ schema: kit.schema, plugins: kit.plugins, content });
  return { document, editor, schema: editor.state.schema, destroy() { editor.destroy(); document.destroy(); } };
}
const wire = (document: Y.Doc) => Y.encodeStateAsUpdate(document);
const changed = (checkpoint: RetainedCheckpoint, patch: object): RetainedCheckpoint => ({ update: checkpoint.update, manifest: { ...checkpoint.manifest, ...patch } });

it('preserves canonical checkpoint ordering and escaping beyond the property name cache', () => {
  const encode = checkpointWire.stableJSON;
  const fields = Object.fromEntries(Array.from({ length: 150 }, (_, i) => ['key' + (149 - i), i]));
  const ordered = '{' + Object.keys(fields).sort().map(key => JSON.stringify(key) + ':' + fields[key]).join(',') + '}';
  const entry = { '2': false, '10': null, '': 0, 'a"\n': 'one', '\ud800': 'two' };
  const item = String.raw`{"":0,"10":null,"2":false,"a\"\n":"one","\ud800":"two"}`;
  expect(encode([entry, fields, entry, fields])).toBe('[' + item + ',' + ordered + ',' + item + ',' + ordered + ']');
  entry['a"\n'] = 'changed';
  expect(encode(entry)).toBe(item.replace('one', 'changed'));
  expect(() => encode([entry, { '2': undefined }])).toThrow('not portable JSON');
});

it('hashes only the supplied checkpoint view and snapshots it before awaiting', async () => {
  const expected = await checkpointWire.digest(Uint8Array.of(1, 2, 3));
  for (const buffer of [new ArrayBuffer(5), new SharedArrayBuffer(5)]) {
    const all = new Uint8Array(buffer);
    all.set([90, 1, 2, 3, 91]);
    const digest = checkpointWire.digest(all.subarray(1, 4));
    all.fill(0);
    expect(await digest).toBe(expected);
  }
});

it('compares the complete byte views at their own offsets and lengths', () => {
  const left = Uint8Array.of(90, 1, 2, 3, 91).subarray(1, 4);
  const right = Uint8Array.of(80, 81, 1, 2, 3, 82).subarray(2, 5);
  expect(checkpointWire.sameBytes(left, right)).toBe(true);
  expect(checkpointWire.sameBytes(left, right.subarray(0, 2))).toBe(false);
  expect(checkpointWire.sameBytes(left.subarray(3), right.subarray(3))).toBe(true);
  right[2] = 4;
  expect(checkpointWire.sameBytes(left, right)).toBe(false);
});

it.each([true, false])('reopens an offline edit after a concurrent quote wrap is redone (gc %s)', async gc => {
  const pair = fixture(gc), peer = new Y.Doc({ gc });
  Y.applyUpdate(peer, wire(pair.document));
  const kit = composeExtensions([CoreExtension, createRetainedYjsCollaborationExtension({ document: peer, captureTimeout: 0, user: { id: 'Grace', name: 'Grace', color: '#7048e8' } })]);
  const editor = createEditor({ schema: kit.schema, plugins: kit.plugins, content });
  try {
    pair.editor.dispatch(pair.editor.createTransaction().setSelection(Selection.cursor([0, 0], 1)));
    editor.dispatch(editor.createTransaction().setSelection(Selection.cursor([0, 0], 2)));
    expect(toggleQuote(pair.editor)).toBe(true);
    expect(insertText(editor, 'X')).toBe(true);
    Y.applyUpdate(pair.document, wire(peer));
    expect(undoCollaboration(pair.editor)).toBe(true);
    expect(redoCollaboration(pair.editor)).toBe(true);
    const before = wire(pair.document);
    const anchor = Y.createRelativePositionFromTypeIndex(pair.document.getMap<Y.Text>('fountain-text:texts').values().next().value!, 3);
    const checkpoint = await captureRetainedCheckpoint(pair.document, pair.schema, 'schema-1');
    expect(checkpoint.update).not.toEqual(before);
    expect(() => assertRetainedCheckpointState(pair.document, checkpoint)).not.toThrow();
    const restored = await restoreRetainedCheckpoint(checkpoint, pair.schema, 'schema-1');
    try {
      expect(restored.baseDocument.toJSON()).toEqual(pair.editor.getJSON());
      expect(restored.baseDocument.child(0).type.name).toBe('blockquote');
      expect(restored.baseDocument.child(0).textContent).toBe('AlXpha');
      expect(Y.createAbsolutePositionFromRelativePosition(anchor, restored.document)?.index).toBe(3);
      expect(Y.encodeStateVector(restored.document)).toEqual(Y.encodeStateVector(pair.document));
      expect((await captureRetainedCheckpoint(restored.document, pair.schema, 'schema-1')).manifest).toEqual(checkpoint.manifest);
      expect(wire(pair.document)).toEqual(before);
      expect(undoCollaboration(pair.editor)).toBe(true);
      expect(() => assertRetainedCheckpointState(pair.document, checkpoint)).toThrow('changed shared state');
      Y.applyUpdate(restored.document, wire(pair.document));
      const updated = await captureRetainedCheckpoint(restored.document, pair.schema, 'schema-1');
      expect(updated.manifest.documentSha256).not.toBe(checkpoint.manifest.documentSha256);
    } finally { restored.document.destroy(); }
  } finally { editor.destroy(); peer.destroy(); pair.destroy(); }
});

it('captures and restores a pure-Node retained room without mutating the source', async () => {
  const pair = fixture();
  try {
    const before = wire(pair.document), checkpoint = await captureRetainedCheckpoint(pair.document, pair.schema, 'schema-1');
    const result = await restoreRetainedCheckpoint(checkpoint, pair.schema, 'schema-1');
    try {
      expect(typeof globalThis.document).toBe('undefined');
      expect(result.baseDocument.toJSON()).toEqual(pair.editor.getJSON());
      expect(result.document.guid).toBe(pair.document.guid); expect(result.document.gc).toBe(pair.document.gc);
      expect(wire(result.document)).toEqual(before); expect(wire(pair.document)).toEqual(before);
      expect(result.document).not.toBe(pair.document);
    } finally { result.document.destroy(); }
  } finally { pair.destroy(); }
});

it('preserves nested auxiliary state, binary values and empty shared-root declarations', async () => {
  const pair = fixture();
  try {
    const extra = pair.document.getMap('opaque extension/state'), nested = new Y.Map(); extra.set('comments', nested);
    nested.set('author', 'Grace'); nested.set('bytes', new Uint8Array([0, 128, 255]));
    pair.document.getArray('empty list'); pair.document.getText('empty text'); pair.document.get('unresolved root'); pair.document.getMap().set('default', 'Default unnamed root');
    const checkpoint = await captureRetainedCheckpoint(pair.document, pair.schema, 'schema-1');
    const result = await restoreRetainedCheckpoint(checkpoint, pair.schema, 'schema-1');
    try {
      const value = result.document.getMap('opaque extension/state').get('comments') as Y.Map<unknown>;
      expect(value.get('author')).toBe('Grace'); expect(value.get('bytes')).toEqual(new Uint8Array([0, 128, 255]));
      expect(result.document.share.get('empty list')).toBeInstanceOf(Y.Array);
      expect(result.document.share.get('empty text')).toBeInstanceOf(Y.Text);
      expect(result.document.share.has('unresolved root')).toBe(true);
      expect(result.document.getMap().get('default')).toBe('Default unnamed root');
    } finally { result.document.destroy(); }
  } finally { pair.destroy(); }
});

it('preserves shared identities and relative anchors and can receive subsequent same-room peer updates', async () => {
  const pair = fixture(), reader = new RetainedDocumentStore(pair.document, 'fountain', pair.schema, () => { throw new Error('No allocation'); });
  try {
    reader.read(); const anchor = reader.textAnchor([0, 0], 2, 1), identity = reader.identity([0]);
    const checkpoint = await captureRetainedCheckpoint(pair.document, pair.schema, 'schema-1');
    const restored = await restoreRetainedCheckpoint(checkpoint, pair.schema, 'schema-1');
    const control = new RetainedDocumentStore(restored.document, 'fountain', pair.schema, () => { throw new Error('No allocation'); });
    try {
      control.read(); expect(control.identity([0])).toBe(identity); expect(control.resolveTextAnchor(anchor)).toEqual({ path: [0, 0], offset: 2 });
      pair.editor.dispatch(pair.editor.createTransaction().setSelection(Selection.cursor([0, 0], 2))); expect(insertText(pair.editor, 'X')).toBe(true);
      Y.applyUpdate(restored.document, wire(pair.document));
      expect(control.read().toJSON()).toEqual(pair.editor.getJSON()); expect(control.resolveTextAnchor(anchor)).toEqual({ path: [0, 0], offset: 3 });
    } finally { control.destroy(); restored.document.destroy(); }
  } finally { reader.destroy(); pair.destroy(); }
});

it('isolates nested binary values from verified retained recovery bytes', async () => {
  const pair = fixture();
  try {
    pair.document.getMap('assets').set('file', { chunks: [Uint8Array.of(1, 2, 3)] });
    const source = await captureRetainedCheckpoint(pair.document, pair.schema, 'schema-1');
    const restored = await verifyRetainedCheckpoint(source, pair.schema, 'schema-1');
    try {
      const file = restored.document.getMap<{ chunks: Uint8Array[] }>('assets').get('file')!;
      file.chunks[0].fill(9);
      expect(() => assertRetainedCheckpointState(restored.document, restored.checkpoint)).toThrow('changed shared state');
      expect(restored.checkpoint.update).toEqual(source.update);
      const retry = await restoreRetainedCheckpoint(restored.checkpoint, pair.schema, 'schema-1');
      try { expect(retry.document.getMap('assets').get('file')).toEqual({ chunks: [Uint8Array.of(1, 2, 3)] }); }
      finally { retry.document.destroy(); }
    } finally { restored.document.destroy(); }
  } finally { pair.destroy(); }
});

it('owns checkpoint bytes and snapshots restore input before asynchronous validation', async () => {
  const pair = fixture();
  try {
    const checkpoint = await captureRetainedCheckpoint(pair.document, pair.schema, 'schema-1'), original = checkpoint.update;
    checkpoint.update.fill(0); expect(checkpoint.update).toEqual(original);
    expect(Object.isFrozen(checkpoint)).toBe(true); expect(Object.isFrozen(checkpoint.manifest)).toBe(true);
    expect(Object.isFrozen(checkpoint.manifest.roots)).toBe(true);
    const input = { manifest: checkpoint.manifest, update: checkpoint.update }, pending = restoreRetainedCheckpoint(input, pair.schema, 'schema-1'); input.update.fill(0);
    const result = await pending; try { expect(result.baseDocument.toJSON()).toEqual(pair.editor.getJSON()); } finally { result.document.destroy(); }
  } finally { pair.destroy(); }
});

it.each(['insert', 'delete', 'empty-root'] as const)('refuses a source %s during asynchronous capture, including deletion-only changes', async kind => {
  const pair = fixture();
  try {
    const state = Y.encodeStateVector(pair.document), before = wire(pair.document), pending = captureRetainedCheckpoint(pair.document, pair.schema, 'schema-1');
    if (kind === 'empty-root') { pair.document.getMap('new empty root'); expect(wire(pair.document)).toEqual(before); }
    else {
      const text = [...pair.document.getMap('fountain-text:texts').values()][0] as Y.Text;
      if (kind === 'delete') { text.delete(1, 1); expect(Y.encodeStateVector(pair.document)).toEqual(state); }
      else text.insert(1, 'X', text.toDelta()[1].attributes);
    }
    await expect(pending).rejects.toThrow('changed shared state');
  } finally { pair.destroy(); }
});

it('refuses capture from a caller-owned open transaction', async () => {
  const pair = fixture(); let pending: Promise<unknown>;
  try {
    pair.document.transact(() => { pending = captureRetainedCheckpoint(pair.document, pair.schema, 'schema-1'); });
    await expect(pending!).rejects.toThrow('outside a shared transaction');
  } finally { pair.destroy(); }
});

it.each([false, true])('refuses nested subdocuments, including deleted uncollected items (%s)', async deleted => {
  const pair = fixture(!deleted), child = new Y.Doc();
  try {
    child.getText('data').insert(0, 'Not part of parent wire state');
    const host = pair.document.getMap('host');
    host.set('child', child);
    if (deleted) {
      host.delete('child');
      expect(pair.document.getSubdocs().size).toBe(0);
    }
    await expect(captureRetainedCheckpoint(pair.document, pair.schema, 'schema-1')).rejects.toThrow('subdocument');
  } finally { pair.destroy(); child.destroy(); }
});

it.each(['version', 'checksum', 'room', 'projection', 'extra'] as const)('rejects incompatible or tampered %s without touching the source', async kind => {
  const pair = fixture();
  try {
    const checkpoint = await captureRetainedCheckpoint(pair.document, pair.schema, 'schema-1'), before = wire(pair.document);
    const invalid = changed(checkpoint, kind === 'version' ? { schemaVersion: 'other' } : kind === 'checksum' ? { updateSha256: '0'.repeat(64) }
      : kind === 'room' ? { roomId: 'r-00000000-0000-4000-8000-000000000000' } : kind === 'projection' ? { documentSha256: '0'.repeat(64) } : { ignored: true });
    await expect(restoreRetainedCheckpoint(invalid, pair.schema, 'schema-1')).rejects.toThrow(); expect(wire(pair.document)).toEqual(before);
  } finally { pair.destroy(); }
});

it('refuses an altered byte payload before interpreting it as Yjs data', async () => {
  const pair = fixture();
  try {
    const checkpoint = await captureRetainedCheckpoint(pair.document, pair.schema, 'schema-1'), update = checkpoint.update; update.fill(0);
    await expect(restoreRetainedCheckpoint({ manifest: checkpoint.manifest, update }, pair.schema, 'schema-1')).rejects.toThrow('checksum mismatch');
  } finally { pair.destroy(); }
});

it.each(['manifest', 'root'] as const)('rejects %s accessors without invoking them', async kind => {
  const pair = fixture(); let called = false;
  try {
    const checkpoint = await captureRetainedCheckpoint(pair.document, pair.schema, 'schema-1');
    const manifest = { ...checkpoint.manifest, roots: [...checkpoint.manifest.roots] };
    if (kind === 'manifest') Object.defineProperty(manifest, 'room', { enumerable: true, get() { called = true; return 'fountain'; } });
    else Object.defineProperty(manifest.roots, '0', { enumerable: true, get() { called = true; return checkpoint.manifest.roots[0]; } });
    await expect(restoreRetainedCheckpoint({ manifest, update: checkpoint.update }, pair.schema, 'schema-1')).rejects.toThrow(); expect(called).toBe(false);
  } finally { pair.destroy(); }
});

it('rejects a sparse shared-root inventory', async () => {
  const pair = fixture();
  try {
    const checkpoint = await captureRetainedCheckpoint(pair.document, pair.schema, 'schema-1'), inventory = [...checkpoint.manifest.roots]; delete inventory[0];
    await expect(restoreRetainedCheckpoint(changed(checkpoint, { roots: inventory }), pair.schema, 'schema-1')).rejects.toThrow('manifest');
  } finally { pair.destroy(); }
});

it('reruns schema factory rules when restoring a valid wire snapshot', async () => {
  const pair = fixture(), spec = pair.schema.nodes.paragraph.spec, validate = spec.validate;
  try {
    const checkpoint = await captureRetainedCheckpoint(pair.document, pair.schema, 'schema-1'), before = wire(pair.document);
    spec.validate = () => false;
    await expect(restoreRetainedCheckpoint(checkpoint, pair.schema, 'schema-1')).rejects.toThrow('Invalid node invariant'); expect(wire(pair.document)).toEqual(before);
  } finally { spec.validate = validate; pair.destroy(); }
});

it('rejects capture when source GC options change during hashing', async () => {
  const pair = fixture();
  try {
    const pending = captureRetainedCheckpoint(pair.document, pair.schema, 'schema-1'); pair.document.gc = !pair.document.gc;
    await expect(pending).rejects.toThrow('source options changed');
  } finally { pair.destroy(); }
});

it('captures a wire-loaded room before an editor has materialized its root types', async () => {
  const pair = fixture(), raw = new Y.Doc();
  try {
    Y.applyUpdate(raw, wire(pair.document)); const before = wire(raw);
    const checkpoint = await captureRetainedCheckpoint(raw, pair.schema, 'schema-1');
    expect(wire(raw)).toEqual(before);
    const restored = await restoreRetainedCheckpoint(checkpoint, pair.schema, 'schema-1');
    try { expect(restored.baseDocument.toJSON()).toEqual(pair.editor.getJSON()); } finally { restored.document.destroy(); }
  } finally { raw.destroy(); pair.destroy(); }
});

it('checks otherwise wire-invisible manifest metadata', async () => {
  const pair = fixture();
  try {
    const checkpoint = await captureRetainedCheckpoint(pair.document, pair.schema, 'schema-1');
    await expect(restoreRetainedCheckpoint(changed(checkpoint, { guid: 'altered-guid' }), pair.schema, 'schema-1')).rejects.toThrow('manifest checksum');
  } finally { pair.destroy(); }
});

it('rejects capture when the source is destroyed during hashing', async () => {
  const pair = fixture();
  try {
    const pending = captureRetainedCheckpoint(pair.document, pair.schema, 'schema-1'); pair.destroy();
    await expect(pending).rejects.toThrow('live document');
  } finally { pair.destroy(); }
});

it('declines custom top-level shared types instead of silently losing their behavior', async () => {
  const pair = fixture(); class CustomMap extends Y.Map<unknown> {}
  try {
    pair.document.get('custom', CustomMap).set('value', 'kept'); const before = wire(pair.document);
    await expect(captureRetainedCheckpoint(pair.document, pair.schema, 'schema-1')).rejects.toThrow('custom top-level'); expect(wire(pair.document)).toEqual(before);
  } finally { pair.destroy(); }
});

it('runs one full schema check per checkpoint projection and rejects an invalid restore', async () => {
  const pair = fixture(), validate = vi.spyOn(pair.schema, 'validate');
  try {
    const checkpoint = await captureRetainedCheckpoint(pair.document, pair.schema, 'schema-1');
    expect(validate).toHaveBeenCalledTimes(1);
    validate.mockClear();
    const restored = await restoreRetainedCheckpoint(checkpoint, pair.schema, 'schema-1');
    try {
      expect(validate).toHaveBeenCalledTimes(1);
      expect(validate.mock.calls[0][0]).toBe(restored.baseDocument);
    } finally { restored.document.destroy(); }
    validate.mockImplementationOnce(() => { throw new Error('Schema rejected replay'); });
    await expect(restoreRetainedCheckpoint(checkpoint, pair.schema, 'schema-1')).rejects.toThrow('Schema rejected replay');
  } finally { validate.mockRestore(); pair.destroy(); }
});

it('detects source writes made by a host schema callback during clone validation', async () => {
  const pair = fixture(), spec = pair.schema.nodes.paragraph.spec, validate = spec.validate;
  try {
    spec.validate = () => { pair.document.getMap('host-callback').set('touched', true); return true; };
    await expect(captureRetainedCheckpoint(pair.document, pair.schema, 'schema-1')).rejects.toThrow('changed shared state');
    expect(pair.document.getMap('host-callback').get('touched')).toBe(true);
  } finally { spec.validate = validate; pair.destroy(); }
});

it.each(['synchronous', 'microtask'] as const)('rejects a %s host write to the isolated checkpoint replay', async timing => {
  const pair = fixture();
  try {
    const before = wire(pair.document);
    const capture = captureRetainedCheckpointWithProjection(pair.document, pair.schema, 'schema-1', 'fountain', replay => {
      const write = () => { replay.getMap('host-callback').set('touched', true); };
      if (timing === 'microtask') queueMicrotask(write);
      else write();
    });
    await expect(capture).rejects.toThrow('changed shared state');
    expect(wire(pair.document)).toEqual(before);
    expect(pair.document.share.has('host-callback')).toBe(false);
  } finally { pair.destroy(); }
});

it.each(['\uD800', '\uDC00'] as const)('refuses raw shared text containing unpaired %j instead of replacing it on reopen', async value => {
  const pair = fixture();
  try {
    const text = [...pair.document.getMap('fountain-text:texts').values()][0] as Y.Text;
    text.insert(2, value, text.toDelta()[1].attributes); const original = text.toString();
    await expect(captureRetainedCheckpoint(pair.document, pair.schema, 'schema-1')).rejects.toThrow('unpaired UTF-16'); expect(text.toString()).toBe(original);
  } finally { pair.destroy(); }
});

it.each(['value', 'key'] as const)('rejects an unrepresentable opaque Any %s without rewriting it', async kind => {
  const pair = fixture();
  try {
    const value = kind === 'value' ? { raw: '\uD800' } : { ['raw\uDC00']: 'kept' };
    pair.document.getMap('opaque').set('data', value);
    await expect(captureRetainedCheckpoint(pair.document, pair.schema, 'schema-1')).rejects.toThrow('unpaired UTF-16'); expect(pair.document.getMap('opaque').get('data')).toBe(value);
  } finally { pair.destroy(); }
});

it('retains representable escaped UTF-16 metadata without a blanket Unicode cleanup', async () => {
  const pair = fixture();
  try {
    const transaction = pair.editor.createTransaction().replaceDocument(pair.editor.state.doc.withAttrs({ ['raw\uD800']: 'value\uDC00' })); pair.editor.dispatch(transaction);
    const checkpoint = await captureRetainedCheckpoint(pair.document, pair.schema, 'schema-1'), restored = await restoreRetainedCheckpoint(checkpoint, pair.schema, 'schema-1');
    try { expect(restored.baseDocument.attrs['raw\uD800']).toBe('value\uDC00'); } finally { restored.document.destroy(); }
  } finally { pair.destroy(); }
});

it.each(['\uD800', '\uDC00'] as const)('rejects native insertion of unpaired %j before changing shared storage', value => {
  const pair = fixture(), reader = new RetainedDocumentStore(pair.document, 'fountain', pair.schema, () => { throw new Error('No allocation'); });
  try {
    reader.read(); const before = wire(pair.document), transaction = pair.editor.createTransaction().insertText([0, 0], 2, value);
    expect(() => reader.apply(transaction)).toThrow('unpaired UTF-16'); expect(wire(pair.document)).toEqual(before);
  } finally { reader.destroy(); pair.destroy(); }
});

it('rejects opaque Any bigints that Yjs cannot represent without truncation', async () => {
  const pair = fixture();
  try {
    const value = 1n << 80n; pair.document.getMap('opaque').set('large', value);
    await expect(captureRetainedCheckpoint(pair.document, pair.schema, 'schema-1')).rejects.toThrow('signed 64-bit'); expect(pair.document.getMap('opaque').get('large')).toBe(value);
  } finally { pair.destroy(); }
});

it('retains supported opaque scalar and binary data without JSON-normalizing it', async () => {
  const pair = fixture();
  try {
    const value = { optional: undefined, nan: NaN, infinity: Infinity, negativeZero: -0, min: -(1n << 63n), max: (1n << 63n) - 1n, bytes: new Uint8Array([0, 255]), list: [null, true, 'literal', undefined] };
    pair.document.getMap('opaque').set('data', value);
    const captured = await captureRetainedCheckpoint(pair.document, pair.schema, 'schema-1'), restored = await restoreRetainedCheckpoint(captured, pair.schema, 'schema-1');
    try { expect(restored.document.getMap('opaque').get('data')).toEqual(value); } finally { restored.document.destroy(); }
  } finally { pair.destroy(); }
});

it('refuses opaque accessors without invoking them', async () => {
  const pair = fixture();
  let reads = 0;
  try {
    const value = { get unexpected() { reads++; return 'unstable'; } };
    pair.document.getMap('opaque').set('data', value);
    await expect(captureRetainedCheckpoint(pair.document, pair.schema, 'schema-1')).rejects.toThrow('enumerable data fields');
    expect(reads).toBe(0);
    expect(pair.document.getMap('opaque').get('data')).toBe(value);
  } finally { pair.destroy(); }
});

it.each([
  ['symbol fields', { [Symbol('private')]: true }, 'plain data'],
  ['hidden fields', Object.defineProperty({}, 'private', { value: true }), 'enumerable data fields'],
  ['sparse arrays', new Array(1), 'dense array'],
  ['extended arrays', Object.assign([true], { extra: false }), 'dense array'],
] as const)('refuses opaque %s before shared data is serialized', async (_label, value, error) => {
  const pair = fixture();
  try {
    pair.document.getMap('opaque').set('data', value);
    await expect(captureRetainedCheckpoint(pair.document, pair.schema, 'schema-1')).rejects.toThrow(error);
    expect(pair.document.getMap('opaque').get('data')).toBe(value);
  } finally { pair.destroy(); }
});

it('preserves stored relative-position JSON containing standard Y.ID records', async () => {
  const pair = fixture(), reader = new RetainedDocumentStore(pair.document, 'fountain', pair.schema, () => { throw new Error('No allocation'); });
  try {
    reader.read(); pair.document.getMap('anchors').set('cursor', reader.textAnchor([0, 0], 2, 1));
    const checkpoint = await captureRetainedCheckpoint(pair.document, pair.schema, 'schema-1'), restored = await restoreRetainedCheckpoint(checkpoint, pair.schema, 'schema-1');
    const control = new RetainedDocumentStore(restored.document, 'fountain', pair.schema, () => { throw new Error('No allocation'); });
    try { control.read(); expect(control.resolveTextAnchor(restored.document.getMap('anchors').get('cursor'))).toEqual({ path: [0, 0], offset: 2 }); }
    finally { control.destroy(); restored.document.destroy(); }
  } finally { reader.destroy(); pair.destroy(); }
});

it.each([8, 70_000])('opens %i-byte trusted V1 payloads without aliasing nested binary data', size => {
  const writer = new Y.Doc();
  try {
    writer.getMap('assets').set('cover', { data: new Uint8Array(size).fill(42) });
    const input = Buffer.from(Y.encodeStateAsUpdate(writer));
    const reader = openTrustedYjsSnapshotV1(input.subarray());
    try {
      expect(Buffer.from(Y.encodeStateAsUpdate(reader)).equals(input)).toBe(true);
      const cover = reader.getMap<{ data: Uint8Array }>('assets').get('cover')!;
      input.fill(0);
      expect(cover.data.every(byte => byte === 42)).toBe(true);
      writer.getText('title').insert(0, 'A new edition');
      Y.applyUpdate(reader, Y.encodeStateAsUpdate(writer, Y.encodeStateVector(reader)));
      expect(reader.getText('title').toString()).toBe('A new edition');
    } finally { reader.destroy(); }
  } finally { writer.destroy(); }
});

it.each([8, 70_000])('keeps undo-retained tombstones in a disposable %i-byte comparison reader', size => {
  const writer = new Y.Doc();
  const text = writer.getText('body');
  const history = new Y.UndoManager(text);
  try {
    text.insert(0, 'x'.repeat(size) + '!');
    history.stopCapturing();
    text.delete(size, 1);
    const bytes = Y.encodeStateAsUpdate(writer);
    const reader = openTrustedYjsSnapshotV1(bytes, { gc: false });
    const ordinary = openTrustedYjsSnapshotV1(bytes);
    try {
      expect(ordinary.gc).toBe(true);
      expect(reader.gc).toBe(false);
      expect(reader.getText('body').toString()).toBe(text.toString());
      expect(Buffer.from(Y.encodeStateAsUpdate(reader)).equals(bytes)).toBe(true);
      history.undo();
      expect(text.toString().endsWith('!')).toBe(true);
    } finally { reader.destroy(); ordinary.destroy(); }
  } finally { history.destroy(); writer.destroy(); }
});

it('refuses empty snapshots and unresolved V1 inserts and deletes', () => {
  const writer = new Y.Doc();
  try {
    expect(() => openTrustedYjsSnapshotV1(new Uint8Array())).toThrow();
    expect(() => openTrustedYjsSnapshotV1(Y.encodeStateAsUpdate(writer))).toThrow();
    const text = writer.getText('body');
    text.insert(0, 'A');
    const first = Y.encodeStateVector(writer);
    text.insert(1, 'B');
    expect(() => openTrustedYjsSnapshotV1(Y.encodeStateAsUpdate(writer, first))).toThrow(/dependencies/);
    const second = Y.encodeStateVector(writer);
    text.delete(0, 1);
    expect(() => openTrustedYjsSnapshotV1(Y.encodeStateAsUpdate(writer, second))).toThrow(/dependencies/);
    expect(() => openTrustedYjsSnapshotV1(Y.encodeStateAsUpdate(writer).slice(0, -1))).toThrow();
  } finally { writer.destroy(); }
});

it('replays colliding short strings, Unicode and multibyte lengths exactly as stock V1', () => {
  // Each pair deliberately shares a slot. Swapping first and middle
  // bytes preserves their XOR, and the long IDs differ only near the end.
  const strings = ['abcde', 'axcde', 'axcde', 'abcde', '日本語', '日本語', '🌊', 'e\u0301',
    'a000b0000', 'b000a0000', 'b000a0000', 'a000b0000',
    'fountain-partition-100', 'fountain-partition-200', 'fountain-partition-100',
    'a'.repeat(127), 'a'.repeat(128), 'a'.repeat(256),
    'a'.repeat(14) + 'é', 'a'.repeat(12) + '🌊', 'a'.repeat(15) + '\0', 'a'.repeat(17),
    'a'.repeat(24), 'a'.repeat(25), 'a'.repeat(20) + '🌊',
    'a'.repeat(63), 'a'.repeat(64), 'a'.repeat(65), 'a'.repeat(60) + '🌊',
    'a'.repeat(62) + 'é', 'a'.repeat(63) + 'é', 'a'.repeat(63) + '\0',
    ...Array.from({ length: 63 }, (_, i) => 'x'.repeat(i) + 'é' + 'y'.repeat(62 - i)),
    ...Array.from({ length: 23 }, (_, i) => 'x'.repeat(i) + 'é' + 'y'.repeat(22 - i)),
    ...Array.from({ length: 16 }, (_, i) => String.fromCharCode(...Array.from({ length: 8 }, (_, j) => i * 8 + j)))];
  const writer = new Y.Doc(), restored = new Y.Doc();
  try {
    writer.getArray('adjacent').insert(0, strings);
    strings.forEach((value, index) => writer.getText('text-' + index).insert(0, value));
    const update = wire(writer);
    Y.applyUpdateV2(restored, update, null, CheckpointDecoder);
    expect(restored.getArray('adjacent').toArray()).toEqual(strings);
    expect(strings.map((_, i) => restored.getText('text-' + i).toString())).toEqual(strings);
    expect(wire(restored)).toEqual(update);
    const broken = update.slice(0, -10);
    for (const decoder of [Y.UpdateDecoderV1, CheckpointDecoder]) {
      const invalid = new Y.Doc();
      try { expect(() => Y.applyUpdateV2(invalid, broken, null, decoder)).toThrow(); }
      finally { invalid.destroy(); }
    }
  } finally { writer.destroy(); restored.destroy(); }
});

it('preserves alternating owner and style maps and distinguishes literal null text from format resets', () => {
  const writer = new Y.Doc(), restored = new Y.Doc();
  try {
    const owners = writer.getMap('fountain-text:owners'), styles = writer.getMap('fountain-text:styles');
    const body = writer.getText('body');
    for (let i = 0; i < 300; i++) {
      owners.set(String(i), 'abcde');
      styles.set(String(i), 'axcde');
      body.insert(body.length, 'a', { label: 'null' });
      body.insert(body.length, 'b', {});
    }
    const update = wire(writer);
    Y.applyUpdateV2(restored, update, null, CheckpointDecoder);
    expect(restored.getMap('fountain-text:owners').toJSON()).toEqual(owners.toJSON());
    expect(restored.getMap('fountain-text:styles').toJSON()).toEqual(styles.toJSON());
    expect(restored.getText('body').toDelta()).toEqual(body.toDelta());
    expect(wire(restored)).toEqual(update);
  } finally { writer.destroy(); restored.destroy(); }
});

it('matches stock seed placements, adjacent records, nonstandard tokens and truncated fields', () => {
  const string = (s: string) => {
    const bytes = new TextEncoder().encode(s);
    return [...(bytes.length < 128 ? [bytes.length] : [128 | (bytes.length & 127), bytes.length >> 7]), ...bytes];
  };
  const decode = (arr: Uint8Array, Decoder: typeof Y.UpdateDecoderV1) => {
    const input = { arr, pos: 1 };
    const reader = new Decoder(input);
    try {
      const value = reader.readAny();
      return [value, input.pos, reader.readAny(), input.pos];
    } catch (error) { return [(error as Error).name, input.pos]; }
  };
  for (const key of ['parent', 'id', 'Parent', 'ix']) {
    for (const value of ['', 'x', '\u65e5\u672c', 'a'.repeat(127), 'b'.repeat(128)]) {
      for (const [name, token] of [['token', 's'], ['token', 't'], ['tokens', 's'], ['taken', 's']]) {
        const arr = Uint8Array.of(0, 118, 2, ...string(key), 119, ...string(value), ...string(name), 119, ...string(token), 119, ...string('after'));
        expect(decode(arr, CheckpointDecoder)).toEqual(decode(arr, Y.UpdateDecoderV1));
        if (value === 'x' && token === 's' && name === 'token') {
          for (let i = 1; i < arr.length; i++) {
            const prefix = arr.subarray(0, i);
            expect(decode(prefix, CheckpointDecoder)).toEqual(decode(prefix, Y.UpdateDecoderV1));
          }
        }
      }
    }
  }
});

it('matches stock V1 references and cursor positions at width boundaries and on truncation', () => {
  const encode = (value: number) => {
    const bytes: number[] = [];
    while (value >= 128) {
      bytes.push(128 + value % 128);
      value = Math.floor(value / 128);
    }
    return [...bytes, value];
  };
  const check = (bytes: number[]) => {
    const decode = (Decoder: typeof Y.UpdateDecoderV1) => {
      const input = { arr: Uint8Array.of(17, ...bytes), pos: 1 };
      const reader = new Decoder(input);
      try {
        const id = reader.readLeftID();
        return [id, input.pos];
      } catch (error) { return [(error as Error).message, input.pos]; }
    };
    expect(decode(CheckpointDecoder)).toEqual(decode(Y.UpdateDecoderV1));
  };
  const edges = [0, 1, 127, 128, 16383, 16384, 2 ** 21, 2 ** 28 - 1, 2 ** 28, 2 ** 31,
    2 ** 32 - 1, 2 ** 32, Number.MAX_SAFE_INTEGER];
  for (const client of edges) for (const clock of edges) {
    const bytes = [...encode(client), ...encode(clock)];
    check([...bytes, 42]);
    for (let length = 0; length < bytes.length; length++) check(bytes.slice(0, length));
  }
  check([128, 0, 128, 0]);
  check(Array(12).fill(255));
});

it('matches stock V1 JSON values, failures and cursor positions for partition markers, style triples and near misses', () => {
  for (const json of [
    '{"$fountain:partition":"AHW80V101"}', '{"$fountain:partition":"a_b-C"}',
    '{"$fountain:partition":""}', '{"$fountain:partition":"a\\u0062"}', '{"$fountain:partition":123}',
    '{"$fountain:partition":"id","extra":0}', '{"$fountain:partition":"id","$fountain:partition":"other"}',
    '{"$fountain:partition":"id"}x', '{"$fountain:partition":"a"}\n', '{"$fountain:partition":"a"',
    '[]', '[0]', '[1,2,]', '[0,0,0]', '[123456789,60009,60008]', '[4294967295,9999999999,9999999999]',
    '[10000000000,0,1]', '[1,2,3,4]', '[1,2]', '[0,-0,2]', '[1, 2,3]', '[1.2,2,3]',
    '[1e3,2,3]', '["1",2,3]', '[1,2,[]]', '[01,2,3]', '[1,00,3]', '[1,2,03]', '[1,,33]', '[1,2,3,]',
  ]) {
    const arr = Uint8Array.of(json.length, ...new TextEncoder().encode(json), 4, 110, 117, 108, 108);
    const decode = (Decoder: typeof Y.UpdateDecoderV1) => {
      const input = { arr, pos: 0 };
      const reader = new Decoder(input);
      let value: unknown;
      try { value = reader.readJSON(); }
      catch (error) { value = (error as Error).name; }
      return [value, input.pos, reader.readJSON()];
    };
    expect(decode(CheckpointDecoder), json).toEqual(decode(Y.UpdateDecoderV1));
  }
});

it.each([123456789, 4294967295])('keeps separate mutable style triples for client %i and preserves the original update', client => {
  const writer = new Y.Doc(), restored = new Y.Doc();
  try {
    const body = writer.getText('body');
    body.insert(0, 'a', { style: [client, 60009, 60008] });
    body.insert(1, '-', {});
    body.insert(2, 'b', { style: [client, 60009, 60008] });
    const update = wire(writer);
    Y.applyUpdateV2(restored, update, null, CheckpointDecoder);
    const [first, , last] = restored.getText('body').toDelta();
    expect(first.attributes.style).toEqual([client, 60009, 60008]);
    expect(last.attributes.style).toEqual(first.attributes.style);
    expect(last.attributes.style).not.toBe(first.attributes.style);
    expect(wire(restored)).toEqual(update);
  } finally { writer.destroy(); restored.destroy(); }
});

it('decodes identical V1 embeds into independent objects', () => {
  const writer = new Y.Doc(), restored = new Y.Doc();
  try {
    const source = writer.getText('body');
    source.insertEmbed(0, { name: '東京', values: [1, 2] });
    source.insertEmbed(1, { name: '東京', values: [1, 2] });
    const update = wire(writer);
    Y.applyUpdateV2(restored, update, null, CheckpointDecoder);
    const [first, second] = restored.getText('body').toDelta();
    expect(first.insert).toEqual({ name: '東京', values: [1, 2] });
    expect(second.insert).toEqual(first.insert);
    expect(second.insert).not.toBe(first.insert);
    expect(second.insert.values).not.toBe(first.insert.values);
    expect(wire(restored)).toEqual(update);
  } finally { writer.destroy(); restored.destroy(); }
});

it('replays V1 primitive strings, rich-text keys and mixed values without changing update bytes', () => {
  const writer = new Y.Doc(), restored = new Y.Doc();
  try {
    const strings = ['abcde', 'axcde', 'abcde', '日本語', '日本語', '', 'x'.repeat(127), 'x'.repeat(128)];
    const values = [...strings, null, true, false, 119, -12.25, { label: 'abcde' },
      { id: 'abcde', token: 's' }, { parent: 'axcde', token: 's' }, { id: '日本語', token: 'x'.repeat(128) },
      { field: 'x', empty: false }, { field: 'x', empty: true }, { field: '行', empty: null },
      { field: 'x', token: 'other' }, { id: 'x', empty: false }, { field: 'x', empty: 0 },
      { empty: true, field: 'x' }, { field: 'x', empty: 'false' },
      { id: '', token: '' }, { token: 's', id: 'abcde' }, { parent: 0, token: true },
      { id: 'abcde', token: { id: 'nested', token: 's' } }, { parent: 'root', other: 's' },
      { id: 'abcde', token: 's', extra: true }, { different: 'value', token: 's' },
      ['日本語', 119], new Uint8Array([119, 3, 97, 98, 99])];
    writer.getArray('data').push(values);
    const text = writer.getText('marks');
    strings.forEach((key, index) => text.insert(text.length, String(index), { [key]: index + 1 }));
    const update = wire(writer);
    Y.applyUpdateV2(restored, update, null, CheckpointDecoder);
    expect(restored.getArray('data').toArray()).toEqual(values);
    expect(restored.getText('marks').toDelta()).toEqual(text.toDelta());
    expect(wire(restored)).toEqual(update);
  } finally { writer.destroy(); restored.destroy(); }
});

it('preserves pending records and deletion ranges even when the reference archive is large', () => {
  const writer = new Y.Doc(), missingInsert = new Y.Doc(), missingDelete = new Y.Doc();
  try {
    const text = writer.getText('body');
    text.insert(0, 'A');
    const first = Y.encodeStateAsUpdate(writer);
    const vector = Y.encodeStateVector(writer);
    text.insert(1, 'B');
    const both = Y.encodeStateAsUpdate(writer);
    Y.applyUpdate(missingInsert, Y.encodeStateAsUpdate(writer, vector));
    expect(missingInsert.store.pendingStructs).not.toBeNull();
    const inserted = Y.encodeStateVector(writer);
    text.delete(0, 1);
    Y.applyUpdate(missingDelete, Y.encodeStateAsUpdate(writer, inserted));
    expect(missingDelete.store.pendingDs).not.toBeNull();
    const reference = new Uint8Array(65536);
    for (const [pending, base, expected] of [[missingInsert, first, 'AB'], [missingDelete, both, 'B']] as const) {
      const bytes = comparisonBytes(pending, reference);
      expect(bytes).toEqual(Y.encodeStateAsUpdate(pending));
      const restored = new Y.Doc();
      try {
        Y.applyUpdate(restored, bytes);
        Y.applyUpdate(restored, base);
        expect(restored.getText('body').toString()).toBe(expected);
      } finally { restored.destroy(); }
    }
  } finally { writer.destroy(); missingInsert.destroy(); missingDelete.destroy(); }
});

it('compares large rooms against stock V1 across chunk boundaries and non-ASCII fallbacks', () => {
  const doc = new Y.Doc();
  try {
    const map = doc.getMap('metadata');
    doc.transact(() => {
      for (let i = 0; i < 2000; i++) map.set(i + '-'.repeat(i % 130), i);
      const values = ['', '\x00\x7f', 'abcé', '日本語', 'a'.repeat(126) + 'é', '😀', 'e\u0301',
        'a'.repeat(127), 'b'.repeat(128), 'c'.repeat(256), 'd'.repeat(65536)];
      const text = doc.getText('marks');
      values.forEach((key, i) => {
        map.set(key, i);
        text.insert(text.length, 'x' + key, { [key]: i + 1 });
      });
      map.delete('0');
    });
    const expected = wire(doc);
    expect(expected.length).toBeGreaterThan(65536);
    expect(Buffer.compare(comparisonBytes(doc, expected), expected)).toBe(0);
    map.set('0', 'changed');
    expect(Buffer.compare(comparisonBytes(doc, expected), expected)).not.toBe(0);
  } finally { doc.destroy(); }
});

it('keeps V1 Any and JSON encoding byte-exact across nested mixed data and length boundaries', () => {
  const doc = new Y.Doc({ gc: false });
  try {
    const data = doc.getArray('data');
    const values = ['', '\0\x7f', '日本語', 'שָׁלוֹם', '🐸', 'abé', 'a'.repeat(127), 'b'.repeat(128)];
    data.push(['x'.repeat(65536), ...values, ...values.map((value, index) => ({
      [value]: { '10': value, '2': 'second', token: 's', index },
      buffer: Uint8Array.of(0, 128, 255), nested: [null, false, true, value, 0.5, undefined, 5n],
    }))]);
    for (const count of [0, 1, 127, 128, 256]) {
      data.push([Object.fromEntries(Array.from({ length: count }, (_, i) => ['k' + i, 'v' + i]))]);
    }
    const text = doc.getText('notes');
    values.forEach((value, index) => text.insertEmbed(index, { value }, { style: [index, value] }));
    const reference = wire(doc);
    expect(reference.byteLength).toBeGreaterThan(65536);
    expect(Buffer.compare(comparisonBytes(doc, reference), reference)).toBe(0);
    data.delete(1, 2);
    expect(Buffer.compare(comparisonBytes(doc, reference), wire(doc))).toBe(0);
  } finally { doc.destroy(); }
});

it('checks large V1 archives against the stock wire and keeps their input isolated', async () => {
  const pair = fixture();
  try {
    const outside = pair.document.getText('notes');
    outside.insert(0, 'Z'.repeat(65536));
    const saved = await captureRetainedCheckpoint(pair.document, pair.schema, 'schema-1');
    expect(saved.update.length).toBeGreaterThan(65536);
    const copy = await verifyRetainedCheckpoint(saved, pair.schema, 'schema-1');
    try {
      const original = saved.update.slice();
      saved.update.fill(0);
      expect(checkpointWire.sameBytes(wire(copy.document), original)).toBe(true);
      expect(copy.baseDocument.toJSON()).toEqual(pair.editor.getJSON());
      expect(copy.document.getText('notes').toString()).toBe(outside.toString());
    } finally { copy.document.destroy(); }
  } finally { pair.destroy(); }
});
