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
  // Shared chunks use bare hashes. Include those in the build identity too.
  const chunks = (await readdir(build)).filter(name => name.endsWith('.js'));
  const hash = createHash('sha256');
  for (const name of chunks.sort()) hash.update(name).update(await readFile(resolve(build, name)));
  return hash.digest('hex');
};
const data = size => ({ type: 'doc', content: Array.from({ length: size }, (_, i) => ({
  type: 'paragraph', content: [{ type: 'text', text: 'Paragraph ' + i }],
})) });
const version = 'admission-benchmark-1';
const offline = process.env.FOUNTAIN_ADMISSION_OFFLINE === '1';
const reconnect = offline || process.env.FOUNTAIN_ADMISSION_RECONNECT === '1';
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
const run = async (size, snapshot, scenario = 'fresh', local = snapshot) => {
  globalThis.gc?.();
  const doc = new Y.Doc(), extraRoot = scenario === 'empty application root';
  const localEdit = scenario.startsWith('offline');
  if (scenario === 'acknowledged' || scenario === 'behind' || localEdit) {
    Y.applyUpdate(doc, local.update);
  }
  if (localEdit) {
    const editor = make(doc, {});
    try { assert.equal(editor.dispatch(editor.createTransaction().insertText([0, 0], 0, 'LOCAL ')), true); }
    finally { editor.destroy(); }
  }
  const map = extraRoot ? doc.getMap('local-extra') : undefined;
  const start = performance.now();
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
    const first = localEdit ? 'LOCAL Paragraph 0' : 'Paragraph 0';
    const last = scenario === 'behind' || scenario === 'offline combined' ? 'Paragraph ' + (size - 1) + ' REMOTE' : 'Paragraph ' + (size - 1);
    for (let i = 0; i < size; i++) assert.equal(editor.state.doc.child(i).textContent,
      i === 0 ? first : i === size - 1 ? last : 'Paragraph ' + i);
    if (!localEdit) assert.deepEqual(Y.encodeStateVectorFromUpdate(snapshot.update), Y.encodeStateVector(doc));
    assert.equal(doc.share.has('local-extra'), extraRoot);
    if (map) assert.equal(doc.share.get('local-extra'), map);
    assert.equal(editor.dispatch(editor.createTransaction().insertText([0, 0], 0, 'X')), true);
    assert.equal(editor.state.doc.child(0).textContent, 'X' + first);
    return { ...(reconnect ? { scenario } : { extraRoot }), providerMs: reached - start, readyMs: ready - start };
  } finally { editor.destroy(); doc.destroy(); }
};
if (process.env.FOUNTAIN_SAVE_ADMISSION_FIXTURE) {
  await mkdir(fixture, { recursive: true });
  await save(200);
  await save(5000);
}
await run(200, await loadInput(200));
const full = await loadInput(5000), runs = [];
let advanced;
if (reconnect) {
  const stem = resolve(fixture, 'snapshot-advanced');
  if (process.env.FOUNTAIN_SAVE_ADMISSION_FIXTURE) {
    const doc = new Y.Doc();
    Y.applyUpdate(doc, full.update);
    const editor = make(doc, {});
    try {
      const last = editor.state.doc.child(4999).textContent;
      assert.equal(editor.dispatch(editor.createTransaction().insertText([4999, 0], last.length, ' REMOTE')), true);
      const checkpoint = await room.captureRetainedCheckpoint(doc, editor.state.schema, version);
      await writeFile(stem + '.bin', checkpoint.update);
      await writeFile(stem + '.json', JSON.stringify(checkpoint.manifest));
    } finally { editor.destroy(); doc.destroy(); }
  }
  advanced = { manifest: JSON.parse(await readFile(stem + '.json', 'utf8')), update: await readFile(stem + '.bin') };
}
const scenarios = offline ? ['offline draft', 'offline combined', 'offline combined', 'offline draft', 'offline draft', 'offline combined'] : reconnect
  ? ['empty application root', 'acknowledged', 'behind', 'offline draft', 'behind', 'acknowledged', 'empty application root', 'behind', 'acknowledged', 'empty application root']
  : ['fresh', 'empty application root', 'fresh', 'fresh'];
for (const scenario of scenarios) {
  const result = await run(5000, scenario === 'behind' || scenario === 'offline combined' ? advanced : full, scenario, full);
  runs.push(result);
  console.log(label, result);
}
await writeFile(output, JSON.stringify({ label, bundleSha256: await fingerprint(), fingerprintScope: 'all top-level JS files',
  harnessSha256: createHash('sha256').update(await readFile(new URL(import.meta.url))).digest('hex'),
  node: process.version, bytes: full.update.byteLength,
  sourceCheckpointSha256: full.manifest.checkpointSha256,
  ...(advanced && { advancedCheckpointSha256: advanced.manifest.checkpointSha256 }), runs }, null, 2) + '\n');
