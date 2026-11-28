import assert from 'node:assert/strict';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as Y from 'yjs';

const [build, label, output] = process.argv.slice(2);
assert.ok(build && label && output, 'Supply a built package directory, build ID and result JSON path.');
const fixture = dirname(resolve(output));
const load = file => import(pathToFileURL(resolve(build, file)).href);
const lib = await load('index.js'), yjs = await load('yjs.js'), room = await load('yjs-room.js');
const fingerprint = async () => {
  const entries = ['index.js', 'yjs.js', 'yjs-room.js'];
  const chunks = (await readdir(build)).filter(name => name.endsWith('.js') && name.includes('-'));
  const hash = createHash('sha256');
  for (const name of [...new Set([...entries, ...chunks])].sort()) hash.update(name).update(await readFile(resolve(build, name)));
  return hash.digest('hex');
};
const data = size => ({ type: 'doc', content: Array.from({ length: size }, (_, i) => ({
  type: 'paragraph', content: [{ type: 'text', text: 'Paragraph ' + i }],
})) });
const version = 'admission-benchmark-1';
const make = (document, extra, content) => {
  const kit = lib.composeExtensions([...lib.StarterKit.extensions.filter(e => e.name !== 'history'),
    yjs.createYjsCollaborationExtension({ document, user: { id: 'author', name: 'Author', color: '#5566aa' }, ...extra })]);
  return lib.createEditor({ schema: kit.schema, plugins: kit.plugins, ...(content ? { content } : {}) });
};
const save = async (size) => {
  const doc = new Y.Doc(), editor = make(doc, {}, data(size));
  try {
    const capture = await room.captureRetainedCheckpoint(doc, editor.state.schema, version);
    await writeFile(resolve(fixture, 'snapshot-' + size + '.bin'), capture.update);
    await writeFile(resolve(fixture, 'snapshot-' + size + '.json'), JSON.stringify(capture.manifest));
  } finally { editor.destroy(); doc.destroy(); }
};
const loadInput = async size => {
  const stem = resolve(fixture, 'snapshot-' + size);
  const manifest = JSON.parse(await readFile(stem + '.json', 'utf8'));
  const update = await readFile(stem + '.bin');
  return { manifest, update };
};
const run = async (size, snapshot, extraRoot = false) => {
  globalThis.gc?.();
  const doc = new Y.Doc(), start = performance.now();
  if (extraRoot) doc.getMap('local-extra');
  let reached = 0;
  const editor = make(doc, { provider: { connect() { reached = performance.now(); } },
    admission: { schemaVersion: version, load: () => snapshot } });
  try {
    const deadline = Date.now() + 60000;
    for (;;) {
      const state = lib.getCollaborationState(editor);
      if (state?.status === 'error') throw state.error;
      if (state?.status === 'connected') break;
      if (Date.now() > deadline) throw new Error('Did not connect');
      await new Promise(done => setImmediate(done));
    }
    const ready = performance.now();
    assert.ok(reached);
    assert.equal(editor.state.doc.childCount, size);
    for (let i = 0; i < size; i++) assert.equal(editor.state.doc.child(i).textContent, 'Paragraph ' + i);
    assert.deepEqual(Y.encodeStateVectorFromUpdate(snapshot.update), Y.encodeStateVector(doc));
    assert.equal(doc.share.has('local-extra'), extraRoot);
    assert.equal(editor.dispatch(editor.createTransaction().insertText([0, 0], 0, 'X')), true);
    assert.equal(editor.state.doc.child(0).textContent, 'XParagraph 0');
    return { extraRoot, providerMs: reached - start, readyMs: ready - start };
  } finally { editor.destroy(); doc.destroy(); }
};
if (process.env.FOUNTAIN_SAVE_ADMISSION_FIXTURE) {
  await mkdir(fixture, { recursive: true });
  await save(200);
  await save(5000);
}
await run(200, await loadInput(200));
const full = await loadInput(5000), runs = [];
for (const extra of [false, true, false, false]) {
  const result = await run(5000, full, extra);
  runs.push(result);
  console.log(label, result);
}
await writeFile(output, JSON.stringify({ label, bundleSha256: await fingerprint(), node: process.version, bytes: full.update.byteLength,
  sourceCheckpointSha256: full.manifest.checkpointSha256, runs }, null, 2) + '\n');
